import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {getEvent,listEvents} from '../netlify/functions/_events.mjs';
import {purchaseWalletModel,buildApplePurchasePass,buildGooglePurchaseObject,issueGooglePurchasePass} from '../netlify/functions/_purchase-wallet.mjs';
import {createPurchaseWalletHandler} from '../netlify/functions/_purchase-wallet-handler.mjs';
import {transactionalPreview,createPreviewHandler,previewHstDay} from '../netlify/functions/_transactional-preview.mjs';
import {STORES,eventKey} from '../netlify/functions/_stores.mjs';
import {receiptModel} from '../netlify/functions/_purchase-documents.mjs';
const origin='https://enterwildones.com',e=getEvent('aureva-2026');
const t={eventId:e.eventId,ticketId:'WLD-AUR-TKT-0000000000000001',userId:'owner',applicationId:'sample',paymentId:'cs_live_synthetic',status:'paid',ticketSource:'stripe',ticketPriceCents:5500};
const payment={eventId:t.eventId,ticketId:t.ticketId,userId:t.userId,applicationId:t.applicationId,paymentId:t.paymentId,status:'paid',stripePaymentIntentId:'pi_synthetic',paidAt:'2026-12-21T20:00:00Z',currency:'usd',amountTotal:5500};
const receipt=receiptModel(e,t,payment,{liveOnly:true}),state={receipts:[receipt],vip:{ticketId:t.ticketId,test:false}};
test('generic receipt and VIP models are distinct, stable, non-scannable references with no guest identity or private tokens',()=>{
 for(const kind of ['receipt','vip']){
  const doc=purchaseWalletModel(e,t,state,kind,receipt.ref);
  assert.ok(doc);assert.equal(doc.id,purchaseWalletModel(e,t,state,kind,receipt.ref).id);
  assert.match(doc.note,/not valid for admission/i);
  assert.match(doc.link,/\/api\/passport\/purchase-document\?/);
  assert.doesNotMatch(JSON.stringify(doc),/cs_live|pi_synthetic|userId|token=/);
  const apple=buildApplePurchasePass(doc);assert.ok(apple.generic);assert.equal(apple.barcode,undefined);assert.equal(apple.barcodes,undefined);
  const google=buildGooglePurchaseObject({issuer:'123',classId:'123.document'},doc);assert.ok(google.linksModuleData.uris);assert.equal(google.barcode,undefined);
  assert.match(JSON.stringify(google),/NOT FOR ADMISSION/);
 }
 assert.notEqual(purchaseWalletModel(e,t,state,'receipt',receipt.ref).id,purchaseWalletModel(e,t,state,'vip').id);
 assert.equal(purchaseWalletModel(e,t,{...state,vip:null},'vip'),null);
 assert.equal(purchaseWalletModel(e,t,{...state,receipts:[{...receipt,test:true}]},'receipt',receipt.ref),null);
});
test('Google object upsert and save JWT reference use generic pass type, stable ID and no private payment identity',async()=>{
 const config={issuer:'123',classId:'123.document',email:'fixture@example.invalid',key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey};
 const calls=[],doc=purchaseWalletModel(e,t,state,'receipt',receipt.ref);
 const url=await issueGooglePurchasePass(config,doc,{fetcher:async(url,options)=>{calls.push({url,method:options.method,body:options.body});return calls.length===1?Response.json({access_token:'synthetic'}):new Response(null,{status:calls.length===2?409:200});}});
 assert.match(url,/^https:\/\/pay.google.com\/gp\/v\/save\//);
 assert.equal(calls.length,3);assert.match(calls[1].url,/genericObject$/);assert.equal(calls[2].method,'PATCH');
 const payload=JSON.parse(Buffer.from(url.split('/').at(-1).split('.')[1],'base64url'));assert.deepEqual(payload.payload,{genericObjects:[{id:'123.'+doc.id}]});
});
test('document issuance requires an active owning Passport, verified receipt/benefits and POST origin for Google',async()=>{
 let session={userId:'owner',email:'owner@example.invalid'},status='active',caps={apple:true,google:true},current=state,issues=0;
 const handler=createPurchaseWalletHandler({sessionFor:async()=>session,read:async(store,key)=>store===STORES.users?{userId:session.userId,email:session.email,status}:store===STORES.tickets&&key===eventKey(e.eventId,t.ticketId)?t:null,capabilities:()=>caps,stateFor:async()=>current,apple:async()=>{issues++;return new Uint8Array([1,2]);},google:async()=>{issues++;return 'https://pay.google.com/gp/v/save/synthetic';}});
 const input={eventId:e.eventId,ticketId:t.ticketId,kind:'receipt',receipt:receipt.ref},route=origin+'/api/passport/purchase-wallet';
 const get=(q=input)=>new Request(route+'?'+new URLSearchParams(q)),post=(body=input,site=origin)=>new Request(route,{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const response=await handler(get());assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/pkpass/);
 assert.equal((await handler(post())).status,200);assert.equal(issues,2);
 assert.equal((await handler(post(input,'https://elsewhere.invalid'))).status,403);
 session=null;assert.equal((await handler(get())).status,401);session={userId:'other',email:'other@example.invalid'};assert.equal((await handler(get())).status,404);
 session={userId:'owner',email:'owner@example.invalid'};status='suspended';assert.equal((await handler(get())).status,401);status='active';
 caps={apple:false,google:false};assert.equal((await handler(get())).status,503);caps={apple:true,google:true};
 current={receipts:[],vip:null};assert.equal((await handler(get())).status,404);assert.equal((await handler(get({eventId:e.eventId,ticketId:t.ticketId,kind:'vip'}))).status,404);assert.equal(issues,2);
});
test('exact synthetic template renderer supports four realms and all permitted preview types; invitation previews are never test-sendable',()=>{
 for(const event of listEvents()){
  for(const type of ['vip_confirmation','receipt','activation','sign_in','invitation','first_light']){
   const m=transactionalPreview(event.eventId,type);
   if(type==='first_light'&&event.slug!=='aureva'){assert.equal(m,null);continue;}
   assert.match(m.subject,/^\[PREVIEW ONLY\]/);assert.equal(m.sender,'Wild Ones <access@enterwildones.com>');assert.match(m.text,/SYNTHETIC PREVIEW/);
   assert.ok(m.html.includes('https://example.invalid/preview-only'));
   assert.equal(m.digest,transactionalPreview(event.eventId,type).digest);
   assert.equal(m.testAllowed,!['invitation','first_light'].includes(type));
   assert.doesNotMatch(m.html,/href=["'][^"']*token=/i);
  }
 }
 assert.equal(transactionalPreview('__proto__','receipt'),null);assert.equal(transactionalPreview(e.eventId,'bad'),null);
});
test('preview test is fail-closed, owner-configured, fresh admin, exact digest, headroom, daily CAS, tracked acceptance distinct from delivery',async()=>{
 const recipient='owner@example.invalid',mail=transactionalPreview(e.eventId,'receipt'),claims=new Set(),calls=[],audits=[];let auth=true,reauth=true,same=true,enabled=false;
 const handler=createPreviewHandler({admin:()=>auth,reauth:()=>reauth,origin:()=>same,settings:()=>({enabled,recipient}),now:()=>Date.parse('2026-12-21T20:00:00Z'),claim:async k=>{if(claims.has(k))return false;claims.add(k);return true;},audit:async detail=>audits.push(detail),send:async detail=>{calls.push(detail);return {sent:true,tracked:true};}});
 const route=origin+'/api/admin/transactional-preview',get=()=>new Request(route+'?eventId='+e.eventId+'&type=receipt'),body={eventId:e.eventId,type:'receipt',digest:mail.digest,confirmation:'SEND OWNER PREVIEW',headroomConfirmed:true};
 const post=(patch={})=>new Request(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,...patch})});
 auth=false;assert.equal((await handler(get())).status,401);auth=true;assert.equal((await handler(get())).status,200);assert.equal((await handler(post())).status,409);
 enabled=true;reauth=false;assert.equal((await handler(post())).status,403);reauth=true;same=false;assert.equal((await handler(post())).status,403);same=true;
 assert.equal((await handler(post({digest:'wrong'}))).status,409);assert.equal((await handler(post({headroomConfirmed:false}))).status,409);
 const invitation=transactionalPreview(e.eventId,'first_light');assert.equal((await handler(post({type:'first_light',digest:invitation.digest}))).status,409);
 const r=await handler(post({to:'attacker@example.invalid',html:'evil'}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{accepted:true,tracked:true,status:'accepted'});
 assert.equal(calls.length,1);assert.equal(calls[0].to,recipient);assert.equal(calls[0].html,mail.html);assert.equal(calls[0].retryable,false);assert.equal(audits.length,1);
 assert.equal((await handler(post())).status,429);assert.equal(calls.length,1);
 assert.equal(previewHstDay(Date.parse('2026-12-22T09:59:59Z')),'2026-12-21');assert.equal(previewHstDay(Date.parse('2026-12-22T10:00:00Z')),'2026-12-22');
});
