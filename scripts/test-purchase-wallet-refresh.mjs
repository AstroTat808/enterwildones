import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {STORES} from '../netlify/functions/_stores.mjs';
import {getEvent} from '../netlify/functions/_events.mjs';
import {receiptModel} from '../netlify/functions/_purchase-documents.mjs';
import {buildApplePurchasePass,buildGooglePurchaseObject,purchaseWalletModel,patchGooglePurchasePass} from '../netlify/functions/_purchase-wallet.mjs';
import {createWalletRefresh} from '../netlify/functions/_purchase-wallet-refresh.mjs';
const event=getEvent('aureva-2026'),ticket={eventId:event.eventId,ticketId:'WLD-AUR-TKT-0000000000000001',userId:'owner',applicationId:'qa',paymentId:'cs_live_synthetic',status:'paid',ticketSource:'stripe',ticketPriceCents:5500};
const payment={eventId:event.eventId,ticketId:ticket.ticketId,userId:ticket.userId,applicationId:ticket.applicationId,paymentId:ticket.paymentId,status:'paid',stripePaymentIntentId:'pi_synthetic',paidAt:'2026-12-21T12:00:00Z',currency:'usd',amountTotal:5500};
const receipt=receiptModel(event,ticket,payment,{liveOnly:true});
const vip={ticketId:ticket.ticketId,test:false,benefits:['Drink Package (6 credits)','Late Checkout (until 10:00 AM HST)']};
const state={receipts:[receipt],vip};
const passType='pass.test.wildones',device='test-device-identifier-0000001',push='a'.repeat(64);
const prefix='https://enterwildones.com/api/wallet/purchase-updates/v1/';
const identity=(kind)=>({eventId:event.eventId,ticketId:ticket.ticketId,userId:ticket.userId,kind,reference:kind==='vip'?null:receipt.ref});
function testStore(){
 const map=new Map();let count=0;
 const getWithMetadata=async key=>map.has(key)?structuredClone(map.get(key)):null;
 return {getWithMetadata,get:async key=>(await getWithMetadata(key))?.data??null,
  setJSON:async(key,data,opts={})=>{
   const old=map.get(key);
   if(opts.onlyIfNew&&old||opts.onlyIfMatch&&old?.etag!==opts.onlyIfMatch)return {modified:false};
   const etag=String(++count);map.set(key,{data:structuredClone(data),etag});return {modified:true,etag};
  },list:async({prefix=''})=>({blobs:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),
  delete:async key=>map.delete(key)};
}
function setup(){
 let active=structuredClone(state),user={userId:'owner',status:'active'},currentTicket={...ticket},time=100000,pushResult='accepted',readError=false,patchError=false;
 const store=testStore(),pushes=[],patches=[];
 const runtime=createWalletRefresh({store,passType,googleIdentity:'123|123.docs',now:()=>++time,read:async type=>{
   if(readError)throw Error('Unavailable');return type===STORES.users?user:currentTicket;
 },stateFor:async(e,t,entitlement,options)=>{assert.equal(options.liveOnly,true);return structuredClone(active);},
 sendApple:async token=>{pushes.push(token);return pushResult;},patchGoogle:async model=>{patches.push(model);if(patchError)throw Error('Unavailable');},
 signApple:async(model,token)=>Buffer.from(JSON.stringify(buildApplePurchasePass(model,token)))});
 return {store,runtime,pushes,patches,setState:s=>active=s,setUser:u=>user=u,setTicket:t=>currentTicket=t,
  invalidPush:()=>pushResult='invalid',failReads:()=>readError=true,failPatch:v=>patchError=v};
}
const path=(serial='')=>'devices/'+device+'/registrations/'+passType+(serial?'/'+serial:'');
function req(route,{method='GET',token,body}={}){
 return new Request(prefix+route,{method,headers:{...(token?{Authorization:'ApplePass '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
const run=(s,provider)=>s.runtime.sweep({limit:2,appleEnabled:provider==='apple',googleEnabled:provider==='google'});
test('Apple registers only authenticated issued reference passes and serves the same serial and token after VIP revocation',async()=>{
 const s=setup(),doc=purchaseWalletModel(event,ticket,state,'vip',null);
 const tracked=await s.runtime.track('apple',identity('vip'),doc),url=path(doc.id);
 assert.match(tracked.token,/^[a-f0-9]{64}$/);
 assert.equal((await s.runtime.track('apple',identity('vip'),doc)).token,tracked.token);
 assert.equal((await s.runtime.appleHandler(req(url,{method:'POST',body:{pushToken:push}}))).status,401);
 assert.equal((await s.runtime.appleHandler(req(url,{method:'POST',token:'wrong',body:{pushToken:push}}))).status,401);
 assert.equal((await s.runtime.appleHandler(req(url,{method:'POST',token:tracked.token,body:{pushToken:'bad'}}))).status,400);
 assert.equal((await s.runtime.appleHandler(req(url,{method:'POST',token:tracked.token,body:{pushToken:push}}))).status,201);
 const list=await (await s.runtime.appleHandler(req(path()))).json();assert.deepEqual(list.serialNumbers,[doc.id]);
 assert.equal((await s.runtime.appleHandler(req(path()+'?passesUpdatedSince='+list.lastUpdated))).status,204);
 await run(s,'apple');assert.equal(s.pushes.length,1);await run(s,'apple');assert.equal(s.pushes.length,1);
 s.setState({...state,vip:null});
 assert.equal((await run(s,'apple')).changed,1);assert.equal(s.pushes.length,2);
 const updated=await (await s.runtime.appleHandler(req(path()+'?passesUpdatedSince='+list.lastUpdated))).json();
 assert.deepEqual(updated.serialNumbers,[doc.id]);
 assert.ok(Number(updated.lastUpdated)>Number(list.lastUpdated));
 const pass=await (await s.runtime.appleHandler(req('passes/'+passType+'/'+doc.id,{token:tracked.token}))).json();
 assert.equal(pass.serialNumber,doc.id);assert.equal(pass.authenticationToken,tracked.token);assert.equal(pass.voided,true);
 assert.match(JSON.stringify(pass),/VIP no longer verified/);assert.doesNotMatch(JSON.stringify(pass),/6 credits|barcode|cs_live|pi_synthetic/);
 assert.equal((await s.runtime.appleHandler(req(url,{method:'DELETE',token:tracked.token}))).status,200);
 assert.equal((await s.runtime.appleHandler(req(path()))).status,204);
});
test('Google patches only an explicitly requested object, reflects partial/full refunds and retries failures',async()=>{
 const s=setup(),doc=purchaseWalletModel(event,ticket,state,'receipt',receipt.ref);
 assert.equal((await run(s,'google')).checked,0);
 await s.runtime.track('google',identity('receipt'),doc);
 await run(s,'google');assert.equal(s.patches.length,1);
 await run(s,'google');assert.equal(s.patches.length,1);
 const partial=receiptModel(event,ticket,{...payment,partialRefund:true,settledRefundCents:2500},{liveOnly:true});
 s.setState({receipts:[partial],vip});s.failPatch(true);
 assert.equal((await run(s,'google')).failed,1);s.failPatch(false);
 assert.equal((await run(s,'google')).changed,1);
 const object=buildGooglePurchaseObject({issuer:'123',classId:'123.docs'},s.patches.at(-1));
 assert.equal(object.id,'123.'+doc.id);
 assert.match(JSON.stringify(object),/Partially refunded/);assert.match(JSON.stringify(object),/Net payment: \$30.00/);
 assert.doesNotMatch(JSON.stringify(object),/barcode|pi_synthetic|cs_live/);
 const refunded=receiptModel(event,ticket,{...payment,status:'refunded'},{liveOnly:true});
 s.setState({receipts:[refunded],vip:null});await run(s,'google');
 assert.equal(s.patches.at(-1).status,'Refunded');assert.equal(s.patches.at(-1).netAmount,'$0.00');
 // Refunds retain receipt reference status rather than reviving entry.
 assert.equal(buildGooglePurchaseObject({issuer:'123',classId:'123.docs'},s.patches.at(-1)).state,'ACTIVE');
 s.setUser({userId:'owner',status:'revoked'});await run(s,'google');
 assert.equal(s.patches.at(-1).inactive,true);assert.equal(s.patches.at(-1).originalAmount,null);
 assert.equal(buildGooglePurchaseObject({issuer:'123',classId:'123.docs'},s.patches.at(-1)).state,'INACTIVE');
 await assert.rejects(s.runtime.track('google',{...identity('receipt'),userId:'intruder'},doc));
});
test('provider refresh is fail-closed on source failures, and invalid Apple tokens stop receiving pushes',async()=>{
 const s=setup(),doc=purchaseWalletModel(event,ticket,state,'vip',null);
 const tracked=await s.runtime.track('apple',identity('vip'),doc);
 await s.runtime.appleHandler(req(path(doc.id),{method:'POST',token:tracked.token,body:{pushToken:push}}));
 s.failReads();assert.equal((await run(s,'apple')).failed,1);assert.equal(s.pushes.length,0);
 assert.equal((await s.runtime.appleHandler(req('passes/'+passType+'/'+doc.id,{token:tracked.token}))).status,503);
 const t=setup(),saved=await t.runtime.track('apple',identity('vip'),doc);
 await t.runtime.appleHandler(req(path(doc.id),{method:'POST',token:saved.token,body:{pushToken:push}}));
 t.invalidPush();await run(t,'apple');await run(t,'apple');assert.equal(t.pushes.length,1);
 assert.equal((await t.runtime.appleHandler(req(path()))).status,204);
});
test('Google refresh has no POST/create fallback for a missing generic object',async()=>{
 const {privateKey:key}=generateKeyPairSync('rsa',{modulusLength:2048}),config={issuer:'123',classId:'123.docs',email:'sample@example.invalid.gserviceaccount.com',key};
 const calls=[],doc=purchaseWalletModel(event,ticket,state,'receipt',receipt.ref);
 const fetcher=async(url,init)=>{calls.push({url,method:init.method});return calls.length===1?Response.json({access_token:'mock'}):new Response(null,{status:404});};
 await assert.rejects(patchGooglePurchasePass(config,doc,{fetcher}));
 assert.deepEqual(calls.map(c=>c.method),['POST','PATCH']);assert.match(calls[1].url,/genericObject\/123\.document-/);
});
test('changed active VIP benefits and subsequent restoration keep the same Google object, and review never claims a net amount',async()=>{
 const s=setup(),doc=purchaseWalletModel(event,ticket,state,'vip',null);
 await s.runtime.track('google',identity('vip'),doc);await run(s,'google');
 s.setState({...state,vip:{...vip,benefits:['Drink Package (4 credits)','Late Checkout (until 9:00 AM HST)']}});
 await run(s,'google');assert.equal(s.patches.at(-1).id,doc.id);assert.match(s.patches.at(-1).benefits.join(' '),/4 credits/);
 s.setState({...state,vip:null});await run(s,'google');assert.equal(s.patches.at(-1).inactive,true);
 s.setState(state);await run(s,'google');assert.equal(s.patches.at(-1).inactive,undefined);assert.equal(s.patches.at(-1).status,'VIP benefits active');
 const review=receiptModel(event,ticket,{...payment,partialRefund:true,unallocatedRefund:true},{liveOnly:true});
 const reviewDoc=purchaseWalletModel(event,ticket,{receipts:[review],vip},'receipt',receipt.ref);
 assert.equal(reviewDoc.status,'Refund under review');assert.equal(reviewDoc.netAmount,null);
});
