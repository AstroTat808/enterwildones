import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {listEvents,getEvent} from '../netlify/functions/_events.mjs';
import {STORES,eventKey} from '../netlify/functions/_stores.mjs';
import {receiptModel,vipCredential,receiptUrl,vipDocumentUrl} from '../netlify/functions/_purchase-documents.mjs';
import {purchaseState} from '../netlify/functions/_purchase-records.mjs';
import {renderPurchaseConfirmation,renderDigitalReceipt} from '../netlify/functions/_purchase-email-templates.mjs';
import {emailPalette} from '../netlify/functions/_mail-templates.mjs';
import {receiptPdf,vipTicketPdf} from '../netlify/functions/_purchase-pdf.mjs';
import {PURCHASE_ARTWORK} from '../netlify/functions/_purchase-artwork.mjs';
import {createPurchaseDocumentHandler} from '../netlify/functions/_purchase-document-handler.mjs';
import {createPurchaseOutbox} from '../netlify/functions/_purchase-email-outbox.mjs';

const root='https://enterwildones.com';
const approvedDigests={
 aureva:'bae8db8270c7e59f423d22259e20ba7c0652b151135ff40a16164470d475f272',
 halora:'1d7a0e566b14bdd7b22196f65171fe9e8e9a19ef6aaa16410a3375fcc04007e2',
 sunveil:'65df49b32732401d0f3224605ed8803618d357d83a53b093108328f43b4f69c4',
 nocturne:'fd5962ba6a7c57aae0eddfcc4a1f83f4f534b697944ef47acc65d1a161a7c297'
};
const sampleTime='2026-12-20T12:00:00Z';
const make=(e,{testMode=false}={})=>{
  const eventId=e.eventId,userId='synthetic-user',ticketId='WLD-'+e.invitationPrefix+'-TKT-0000000000000001',paymentId='cs_'+(testMode?'test':'live')+'_synthetic_'+e.slug;
  const selectedAddons=[{addonType:'drink_package',name:'Drink Package',priceCents:7500,credits:6},{addonType:'late_stay',name:'Late Checkout',priceCents:2500,departureTime:'10:00 AM'}];
  const ticket={eventId,ticketId,userId,paymentId,applicationId:'synthetic-app',status:'paid',ticketSource:'stripe',ticketPriceCents:5500,ticketTierName:'First Light',passType:'vip'};
  const payment={eventId,ticketId,userId,paymentId,applicationId:ticket.applicationId,purchaseType:'admission',status:'paid',stripePaymentIntentId:'pi_synthetic_'+e.slug,paidAt:sampleTime,currency:'usd',amountTotal:15500,admissionPriceCents:5500,selectedAddons,passType:'vip',purchaseDocumentVersion:1};
  const entitlements=selectedAddons.map(x=>({eventId,ticketId,userId,paymentId,addonType:x.addonType,priceCents:x.priceCents,status:'active',creditsPurchased:x.credits,departureTime:x.departureTime}));
  const user={userId,status:'active',email:'synthetic@example.invalid',preferredName:'Chris'};
  return {e,eventId,userId,ticketId,paymentId,ticket,payment,entitlements,user};
};
const f=make(getEvent('aureva-2026'));
function memoryStore(f){
 const data=new Map();
 const set=(store,key,value)=>data.set(store+'|'+key,structuredClone(value));
 const get=(store,key)=>data.has(store+'|'+key)?structuredClone(data.get(store+'|'+key)):null;
 set(STORES.users,f.userId,f.user);
 set(STORES.tickets,eventKey(f.eventId,f.ticketId),f.ticket);
 set(STORES.payments,eventKey(f.eventId,f.paymentId),f.payment);
 for(const ent of f.entitlements)set(STORES.entitlements,eventKey(f.eventId,f.ticketId+'/'+ent.addonType),ent);
 const blobStore=store=>({
   get:async(key)=>get(store,key),
   setJSON:async(key,v,options={})=>{if(!options.onlyIfNew||!data.has(store+'|'+key))set(store,key,v);},
   list:async({prefix=''})=>({blobs:[...data.keys()].filter(k=>k.startsWith(store+'|'+prefix)).map(k=>({key:k.slice(store.length+1)}))})
 });
 return {set,get,read:async(...args)=>get(...args),blobStore};
}
test('all four realms produce corresponding confirmation and receipt, using exact checkout totals and safe artwork URLs',()=>{
 for(const e of listEvents()){
  const f=make(e),receipt=receiptModel(e,f.ticket,f.payment),vip=vipCredential(e,f.ticket,f.entitlements,f.payment);
  assert.ok(receipt);assert.ok(vip);
  assert.equal(receipt.total,15500);assert.deepEqual(receipt.lines.map(l=>l.amount),[5500,7500,2500]);
  assert.equal(receipt.net,15500);assert.equal(receipt.state,'Paid');
  const name='Guest <script>alert(1)</script>';
  const confirmation=renderPurchaseConfirmation({event:e,name,ticket:f.ticket,receipt,vip,support:'help@enterwildones.com'});
  const mail=renderDigitalReceipt({event:e,name,receipt,support:'help@enterwildones.com'});
  for(const [kind,m] of [['confirmation',confirmation],['receipt',mail]]){
    assert.ok(m.subject.startsWith(e.name));
    assert.ok(m.html.includes(emailPalette(e).surface));
    assert.match(m.html,new RegExp(e.slug+'-email\\.png'));
    assert.match(m.html,/width="126" height="126"/);
    assert.doesNotMatch(m.html,/<script>|token=|data:image|cs_live_synthetic/);
    assert.ok(m.html.includes('Guest &lt;script&gt;'));
    assert.ok(m.html.includes(root+'/passport')&&m.text.includes(root+'/passport'));
    assert.ok(Buffer.byteLength(m.html)<102400);
    assert.equal((m.html.match(/<h1\b/g)||[]).length,1);
    if(process.env.WILDONES_PURCHASE_PREVIEW_DIR){mkdirSync(process.env.WILDONES_PURCHASE_PREVIEW_DIR,{recursive:true});writeFileSync(process.env.WILDONES_PURCHASE_PREVIEW_DIR+'/'+e.slug+'-'+kind+'.html',m.html);}
  }
  assert.match(confirmation.html,/#efd19a/);assert.match(confirmation.text,/unlock the admission QR code/);
  assert.match(mail.text,/\$155\.00/);
  const png=Buffer.from(PURCHASE_ARTWORK[e.slug].png,'base64'),jpeg=Buffer.from(PURCHASE_ARTWORK[e.slug].jpeg,'base64');
  assert.equal(createHash('sha256').update(png).digest('hex'),approvedDigests[e.slug]);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),320);assert.equal(png.readUInt32BE(20),320);
  assert.equal(jpeg.subarray(0,2).toString('hex'),'ffd8');
  for(const [kind,bytes] of [['receipt',receiptPdf(e,'Sample Guest',receipt)],['vip',vipTicketPdf(e,'Sample Guest',f.ticket,vip)]]){
   assert.ok(bytes.subarray(0,8).toString().startsWith('%PDF-1.4'));
   assert.ok(bytes.toString('ascii').includes('/DCTDecode'));
   assert.ok(!bytes.toString('ascii').includes('cs_live_synthetic'));
   if(process.env.WILDONES_PURCHASE_PREVIEW_DIR)writeFileSync(process.env.WILDONES_PURCHASE_PREVIEW_DIR+'/'+e.slug+'-'+kind+'.pdf',bytes);
  }
 }
});
test('only verified payment snapshots are accepted; refunds never produce false current totals',()=>{
 const {e,ticket,payment}=f;
 for(const bad of [{...payment,userId:'another'},{...payment,eventId:'halora-2027'},{...payment,ticketId:'other'},{...payment,status:'checkout_created'},{...payment,amountTotal:123},{...payment,currency:'eur'},{...payment,paidAt:null},{...payment,stripePaymentIntentId:null},{...payment,sandboxReconciliationId:'void'}])assert.equal(receiptModel(e,ticket,bad),null);
 const sandbox=make(e,{testMode:true});assert.ok(receiptModel(e,sandbox.ticket,sandbox.payment));assert.equal(receiptModel(e,sandbox.ticket,sandbox.payment,{liveOnly:true}),null);
 const discounted={...payment,admissionPriceCents:3500,admissionGrossCents:5500,rewardCreditCents:2000,amountTotal:13500};
 assert.deepEqual(receiptModel(e,ticket,discounted).lines.map(x=>x.amount),[5500,-2000,7500,2500]);
 const partial=receiptModel(e,ticket,{...payment,partialRefund:true,settledRefundCents:7500});
 assert.equal(partial.refund,7500);assert.equal(partial.net,8000);assert.equal(partial.state,'Partially refunded');
 const unsettled=receiptModel(e,ticket,{...payment,partialRefund:true,unallocatedRefund:true,settledRefundCents:7500});
 assert.equal(unsettled.net,null);assert.equal(unsettled.state,'Refund under review');
 const refunded=receiptModel(e,ticket,{...payment,status:'refunded'});
 assert.equal(refunded.net,0);assert.equal(vipCredential(e,ticket,f.entitlements,{...payment,status:'refunded'}),null);
 assert.equal(vipCredential(e,ticket,f.entitlements.map(x=>x.addonType==='drink_package'?{...x,status:'refunded'}:x),payment),null);
 assert.equal(vipCredential(e,{...ticket,status:'void'},f.entitlements,payment),null);
});
test('Passport document route rejects anonymous, revoked and cross-user requests without leaking documents',async()=>{
 const db=memoryStore(f),receipt=receiptModel(f.e,f.ticket,f.payment);
 let session={userId:f.userId,email:f.user.email};
 const handler=createPurchaseDocumentHandler({sessionFor:async()=>session,read:db.read});
 const req=path=>new Request(root+path);
 const receiptPath=receiptUrl(f.eventId,f.ticketId,receipt.ref),vipPath=vipDocumentUrl(f.eventId,f.ticketId);
 let r=await handler(req(receiptPath));assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/pdf');assert.match(r.headers.get('cache-control'),/no-store/);assert.match(r.headers.get('content-disposition'),/attachment/);
 r=await handler(req(vipPath));assert.equal(r.status,200);
 session=null;assert.equal((await handler(req(receiptPath))).status,401);
 session={userId:'other',email:'other@example.invalid'};db.set(STORES.users,'other',{userId:'other',status:'active',email:session.email});assert.equal((await handler(req(receiptPath))).status,404);assert.equal((await handler(req(vipPath))).status,404);
 session={userId:f.userId,email:f.user.email};
 db.set(STORES.entitlements,eventKey(f.eventId,f.ticketId+'/drink_package'),{...f.entitlements[0],status:'refunded'});
 assert.equal((await handler(req(vipPath))).status,404);assert.equal((await handler(req(receiptPath))).status,200);
 db.set(STORES.users,f.userId,{...f.user,status:'suspended'});
 assert.equal((await handler(req(receiptPath))).status,401);
});
test('purchase history includes a separate VIP-upgrade payment, not a second admission',async()=>{
 const ordinary={...f,ticket:{...f.ticket,passType:'standard'},payment:{...f.payment,passType:'standard',amountTotal:5500,selectedAddons:[]}};
 const upgradeId='cs_live_synthetic_upgrade';
 ordinary.entitlements=f.entitlements.map(x=>({...x,paymentId:upgradeId}));
 const db=memoryStore(ordinary);
 db.set(STORES.payments,eventKey(f.eventId,upgradeId),{...f.payment,paymentId:upgradeId,purchaseType:'addon',addonType:'vip_upgrade',amountTotal:10000,admissionPriceCents:0});
 let state=await purchaseState(f.e,ordinary.ticket,null,{read:db.read});
 assert.equal(state.receipts.length,2);assert.ok(state.vip);
 assert.deepEqual(state.receipts.map(r=>r.total).sort((a,b)=>a-b),[5500,10000]);
 const upgrade=state.payments.find(x=>x.id===upgradeId).payment;
 db.set(STORES.payments,eventKey(f.eventId,upgradeId),{...upgrade,status:'refund_review'});
 state=await purchaseState(f.e,ordinary.ticket,null,{read:db.read});assert.equal(state.vip,null);assert.equal(state.receipts.length,2);
});
test('outbox retries missing receipt without duplicate confirmation; historic/sandbox purchases are not mailed',async()=>{
 const db=memoryStore(f),accepted=new Set(),calls=[];
 let failReceipt=true,now=Date.parse(sampleTime);
 const trackedEmail=async r=>{
   calls.push(r);if(accepted.has(r.key))return {sent:true,alreadyAccepted:true};
   if(r.kind==='payment_receipt'&&failReceipt)return {sent:false,reason:'transport_error'};
   accepted.add(r.key);return {sent:true};
 };
 const out=createPurchaseOutbox({blobStore:db.blobStore,trackedEmail,nowMs:()=>now,liveOnly:true});
 let result=await out.queuePurchaseEmails(f.eventId,f.ticketId,f.paymentId);
 assert.equal(result.sent,false);assert.equal(accepted.size,1);
 failReceipt=false;now+=15*60*1000;
 assert.equal((await out.retryPurchaseOutbox(f.eventId)).sent,1);assert.equal(accepted.size,2);
 const callCount=calls.length;result=await out.queuePurchaseEmails(f.eventId,f.ticketId,f.paymentId);assert.equal(result.alreadyAccepted,true);assert.equal(calls.length,callCount);
 const old=make(getEvent('halora-2027'));const db2=memoryStore({...old,payment:{...old.payment,purchaseDocumentVersion:undefined}});
 const out2=createPurchaseOutbox({blobStore:db2.blobStore,trackedEmail,liveOnly:true});assert.equal((await out2.queuePurchaseEmails(old.eventId,old.ticketId,old.paymentId)).sent,false);
 const sandbox=make(getEvent('sunveil-2027'),{testMode:true});const db3=memoryStore(sandbox);
 const out3=createPurchaseOutbox({blobStore:db3.blobStore,trackedEmail});assert.equal((await out3.queuePurchaseEmails(sandbox.eventId,sandbox.ticketId,sandbox.paymentId)).sent,false);assert.equal(calls.length,callCount);
});
test('outbox does not retry ambiguous sends past idempotency window or to a changed login address',async()=>{
 for(const reason of ['time','recipient']){
  const db=memoryStore(f);let calls=0,now=Date.parse(sampleTime);
  const out=createPurchaseOutbox({blobStore:db.blobStore,trackedEmail:async()=>{calls++;return {sent:false,reason:'transport_error'};},nowMs:()=>now,liveOnly:true});
  await out.queuePurchaseEmails(f.eventId,f.ticketId,f.paymentId);const count=calls;
  if(reason==='time')now+=24*60*60*1000;
  else db.set('wildones-login-address',f.userId,{email:'new@example.invalid'});
  await out.retryPurchaseOutbox(f.eventId);assert.equal(calls,count);
 }
});
test('release wiring declares the new test and scheduler; purchase paths preserve payment and QR gates',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('netlify/functions/_payments.mjs'),/status:'paid',purchaseDocumentVersion:1/);
 assert.match(read('netlify/functions/_vip-upgrade-payments.mjs'),/status:'paid',purchaseDocumentVersion:1/);
 assert.match(read('netlify/functions/_addon-payments.mjs'),/queuePurchaseEmails/);
 assert.match(read('netlify/functions/passport-purchase-document.mjs'),/readVerifiedPassportSession/);
 assert.match(read('netlify/functions/purchase-email-scheduler.mjs'),/WILDONES_EMAIL_AUTOMATION_ENABLED/);
 assert.match(read('site/assets/js/passport.js'),/Download gold VIP ticket/);
 assert.match(read('package.json'),/test-purchase-documents/);
});
