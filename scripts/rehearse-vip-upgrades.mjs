import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createHmac } from 'node:crypto';
const blobMock='export const getStore=name=>globalThis.__vipStore(name);export const getDeployStore=getStore;';
const sqlMock='export class Pool{async connect(){return {async query(sql){globalThis.__vipLocks.push(sql);return {rows:[]}},release(){}}}async end(){}};export const neon=()=>async (strings,...values)=>globalThis.__vipSql(strings,values);';
registerHooks({resolve(specifier,context,next){
  if(specifier==='@netlify/blobs'||specifier==='@neondatabase/serverless')return{url:'data:text/javascript,'+encodeURIComponent(specifier==='@netlify/blobs'?blobMock:sqlMock),shortCircuit:true};
  return next(specifier,context);
}});
const maps=new Map(),ledgers=new Map();
globalThis.__vipLocks=[];
globalThis.__vipStore=name=>{
  if(!maps.has(name))maps.set(name,new Map());
  const map=maps.get(name);
  return {async get(key){return map.has(key)?structuredClone(map.get(key)):null},async setJSON(key,value){map.set(key,structuredClone(value));return {modified:true}},list({prefix='',paginate=false}={}){const page={blobs:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};return paginate?(async function*(){yield page})():Promise.resolve(page)}};
};
globalThis.__vipSql=(parts,values)=>{
  const sql=parts.join('?'),[event_id,ticket_id,user_id,credits_purchased]=values,k=event_id+'/'+ticket_id;
  if(sql.includes('INSERT INTO wildones_drink_ledgers')){
    if(!ledgers.has(k))ledgers.set(k,{event_id,ticket_id,user_id,credits_purchased,credits_redeemed:0,credits_remaining:credits_purchased,wristband_activated_at:null,wristband_code:null,updated_at:new Date()});
    return [];
  }
  if(sql.includes('SELECT * FROM wildones_drink_ledgers'))return ledgers.has(k)?[structuredClone(ledgers.get(k))]:[];
  throw new Error('Unexpected mock SQL: '+sql);
};
globalThis.Netlify={context:{deploy:{context:'production',published:true}}};
const originalNow=Date.now;Date.now=()=>Date.parse('2026-12-08T12:00:00-10:00');
// Request objects use the production origin; every provider fetch is intercepted below.
const origin='https://enterwildones.com',eventId='aureva-2026',secret='whsec_mock_vip_test_only';
Object.assign(process.env,{DATABASE_URL:'postgresql://qa.invalid/vip',STRIPE_SECRET_KEY:'sk_test_mock_vip_only',STRIPE_WEBHOOK_SECRET:secret,WILDONES_SITE_URL:origin,WILDONES_TICKET_ACCESS_SECRET:'qa-only-vip-ticket-secret-32-characters',WILDONES_AUREVA_2026_DRINK_PACKAGE_PRICE_CENTS:'7500',WILDONES_AUREVA_2026_DRINK_PACKAGE_CREDITS:'6',WILDONES_AUREVA_2026_LATE_STAY_PRICE_CENTS:'2500',WILDONES_AUREVA_2026_LATE_STAY_DEPARTURE_TIME:'10:00 AM'});
const {STORES,eventKey}=await import('../netlify/functions/_stores.mjs');
const {getEvent}=await import('../netlify/functions/_events.mjs');
const {makeTicketId,makeTicketToken}=await import('../netlify/functions/_ticket-token.mjs');
const {disclosureInfo}=await import('../netlify/functions/_waiver-evidence.mjs');
const {refundBundledAddon,reconcileBundledRefund}=await import('../netlify/functions/_bundle-refunds.mjs');
const {finalizeAddonSession,markAddonPaymentInactiveByIntent}=await import('../netlify/functions/_addon-payments.mjs');
const {vipSummary,paymentRevenueSummary}=await import('../netlify/functions/_vip-reporting.mjs');
const checkout=(await import('../netlify/functions/create-addon-checkout.mjs')).default;
const quoteApi=(await import('../netlify/functions/ticket-addons.mjs')).default;
const webhook=(await import('../netlify/functions/stripe-webhook.mjs')).default;
const store=name=>globalThis.__vipStore(name),tickets=store(STORES.tickets),payments=store(STORES.payments),ents=store(STORES.entitlements);
const sessions=new Map(),refunds=[],requests=[];
let loseResponse=false;
globalThis.fetch=async(input,options={})=>{
  const url=new URL(String(input?.url||input)),method=options.method||'GET',params=new URLSearchParams(options.body||'');
  assert.equal(url.origin,'https://api.stripe.com','All provider traffic is intercepted');
  if(url.pathname==='/v1/checkout/sessions'&&method==='POST'){
    const meta=Object.fromEntries([...params].filter(([k])=>/^metadata\[.+\]$/.test(k)).map(([k,v])=>[k.slice(9,-1),v]));
    const pending=await payments.get(eventKey(eventId,'addon-latest/'+meta.ticket_id+'/'+meta.addon_type));
    assert.equal(pending.status,'checkout_preparing','Persist snapshot before requesting payment');
    const items=[...params].filter(([k])=>k.endsWith('[unit_amount]')).map(([,v])=>Number(v));
    const i=sessions.size+1,id='cs_live_mock_upgrade_'+i,pi='pi_mock_upgrade_'+i;
    const session={id,payment_intent:pi,payment_status:'unpaid',status:'open',currency:'usd',amount_total:items.reduce((a,b)=>a+b,0),metadata:meta,url:'https://checkout.stripe.com/c/pay/'+id};
    assert.equal(meta.purchase_type,'addon');assert.equal(params.get('managed_payments[enabled]'),'false');
    assert.ok(options.headers['Idempotency-Key']);requests.push({id,items,meta});sessions.set(id,session);
    if(loseResponse){loseResponse=false;throw new Error('Mock lost Stripe response');}
    return Response.json(session);
  }
  if(url.pathname.startsWith('/v1/checkout/sessions/')&&method==='GET'){
    const id=url.pathname.split('/').pop();assert.ok(sessions.has(id));return Response.json(sessions.get(id));
  }
  if(url.pathname.startsWith('/v1/payment_intents/')&&method==='GET'){
    const id=url.pathname.split('/').pop(),s=[...sessions.values()].find(s=>s.payment_intent===id);
    assert.ok(s);return Response.json({id,status:'succeeded',currency:'usd',amount_received:s.amount_total,latest_charge:{id:'ch_'+id,disputed:false,amount_refunded:0}});
  }
  if(url.pathname==='/v1/refunds'&&method==='GET')return Response.json({data:refunds.filter(r=>r.payment_intent===url.searchParams.get('payment_intent')||r.charge===url.searchParams.get('charge')),has_more:false});
  if(url.pathname==='/v1/refunds'&&method==='POST'){
    const pi=params.get('payment_intent'),amount=Number(params.get('amount')),metadata=Object.fromEntries([...params].filter(([k])=>/^metadata\[.+\]$/.test(k)).map(([k,v])=>[k.slice(9,-1),v]));
    assert.equal(metadata.admin_action,'bundle_addon_partial_refund');assert.match(options.headers['Idempotency-Key'],/^wildones-bundle-addon-refund-/);
    const refund={id:'re_mock_'+(refunds.length+1),payment_intent:pi,charge:'ch_'+pi,amount,status:'succeeded',metadata};refunds.push(refund);return Response.json(refund);
  }
  if(url.pathname.startsWith('/v1/charges/')&&method==='GET'){
    const charge=url.pathname.split('/').pop(),pi=charge.slice(3),s=[...sessions.values()].find(x=>x.payment_intent===pi),amount_refunded=refunds.filter(r=>r.charge===charge).reduce((a,r)=>a+r.amount,0);
    assert.ok(s);return Response.json({id:charge,payment_intent:pi,amount:s.amount_total,amount_refunded,refunded:amount_refunded===s.amount_total});
  }
  throw new Error('Unexpected Stripe route: '+url.pathname);
};
const makeGuest=async(n)=>{
  const ticketId=makeTicketId(getEvent(eventId),'qa-invite-'+n),userId='qa-user-'+n,paymentId='cs_live_mock_admission_'+n;
  const t={eventId,ticketId,userId,paymentId,ticketSource:'stripe',ticketPriceCents:5500,status:'paid',checkedInAt:null};
  await tickets.setJSON(eventKey(eventId,ticketId),t);
  await payments.setJSON(eventKey(eventId,paymentId),{eventId,ticketId,userId,paymentId,purchaseType:'admission',currency:'usd',status:'paid',stripePaymentIntentId:'pi_mock_admission_'+n,amountTotal:5500,admissionPriceCents:5500,paidAt:new Date().toISOString()});
  return {...t,token:makeTicketToken(t)};
};
const ack={...disclosureInfo(eventId).late_stay,acknowledged:true};
const call=(g,body)=>checkout(new Request(origin+'/api/ticket/addon-checkout',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({token:g.token,...body})}));
const quote=async g=>(await quoteApi(new Request(origin+'/api/ticket/addons?token='+encodeURIComponent(g.token)))).json();
const upgrade={addonType:'vip_upgrade',expectedAmountCents:10000,expectedAddonTypes:'drink_package,late_stay',waiverDisclosure:ack};
const signed=async(type,obj,n)=>{
  const raw=JSON.stringify({id:'evt_mock_'+n,type,data:{object:obj}}),t=Math.floor(Date.now()/1000),sig=createHmac('sha256',secret).update(t+'.'+raw).digest('hex');
  return webhook(new Request(origin+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':'t='+t+',v1='+sig},body:raw}));
};
const g=await makeGuest(1),key=eventKey(eventId,g.ticketId);
const overview=(await import('../netlify/functions/admin-overview.mjs')).default;
assert.equal((await overview(new Request(origin+'/api/admin/overview'))).status,401);
// Candidate isolation is an independent prerequisite. A valid synthetic ticket
// and signed webhook cannot bypass the unpublished or noncanonical boundary.
globalThis.Netlify.context.deploy.published=false;
assert.equal((await call(g,upgrade)).status,403);
assert.equal((await signed('checkout.session.completed',{payment_status:'paid'},'candidate')).status,403);
globalThis.Netlify.context.deploy.published=true;
const noncanonical='https://vip-qa.example.invalid';
assert.equal((await checkout(new Request(noncanonical+'/api/ticket/addon-checkout',{method:'POST',headers:{origin:noncanonical,'content-type':'application/json'},body:JSON.stringify({token:g.token,...upgrade})}))).status,403);
assert.equal(requests.length,0,'Unpublished or noncanonical checkout cannot contact Stripe');

assert.equal((await call({...g,token:'not-a-ticket'},upgrade)).status,400);
const foreign=await makeGuest('mismatch');
await ents.setJSON(eventKey(eventId,foreign.ticketId+'/drink_package'),{
  eventId,ticketId:foreign.ticketId,userId:g.userId,addonType:'drink_package',status:'active'
});
assert.equal((await call(foreign,upgrade)).status,409);
assert.equal(requests.length,0,'No provider call on failed identity checks');
assert.equal((await quote(g)).vipUpgrade.priceCents,10000);
assert.equal((await call(g,{...upgrade,waiverDisclosure:null})).status,409);
assert.equal((await call(g,{...upgrade,expectedAmountCents:1})).status,409);
assert.equal(requests.length,0);
let result=await call(g,upgrade);assert.equal(result.status,200);
const first=requests[0];assert.deepEqual(first.items,[7500,2500]);assert.equal(first.meta.addon_type,'vip_upgrade');
assert.equal((await call(g,upgrade)).status,200);assert.equal(requests.length,1,'Repeat checkout must reuse the same session');
assert.equal((await call(g,{addonType:'drink_package'})).status,409,'An overlapping individual checkout must be blocked');
const session=sessions.get(first.id);session.payment_status='paid';session.status='complete';
await assert.rejects(finalizeAddonSession({...session,payment_status:'unpaid'}),/not paid/);
await assert.rejects(finalizeAddonSession({...session,amount_total:1}),/amount mismatch/);
const protectedKey=eventKey(eventId,first.id),snapshot=await payments.get(protectedKey);
await payments.setJSON(protectedKey,{...snapshot,status:'void',sandboxReconciliationId:'fixture'});
await assert.rejects(finalizeAddonSession(session),/void/);
assert.equal(await ents.get(eventKey(eventId,g.ticketId+'/drink_package')),null);
await payments.setJSON(protectedKey,snapshot);
assert.equal((await signed('checkout.session.completed',session,1)).status,200);
assert.equal((await signed('checkout.session.completed',session,1)).status,200);
await finalizeAddonSession(session,{source:'checkout_return'});
assert.equal((await quote(g)).vipUpgrade.state,'complete');
assert.equal((await tickets.get(key)).paymentId,g.paymentId);
assert.equal((await tickets.get(key)).status,'paid');
const drink=await ents.get(eventKey(eventId,g.ticketId+'/drink_package')),late=await ents.get(eventKey(eventId,g.ticketId+'/late_stay'));
assert.equal(drink.creditsPurchased,6);assert.equal(late.departureTime,'10:00 AM');assert.equal(drink.purchaseSource,'vip_upgrade');assert.equal(drink.paymentId,first.id);assert.equal(late.paymentId,first.id);
assert.equal(ledgers.size,1,'Repeated fulfillment cannot grant another drink ledger');
let paid=await payments.get(eventKey(eventId,first.id));assert.equal(paid.amountTotal,10000);
let metrics=vipSummary(eventId,[g],[(await payments.get(eventKey(eventId,g.paymentId))),paid],[drink,late]);
assert.equal(metrics.activeVipGuests,1);assert.equal(metrics.vipUpgradeOrders,1);assert.equal(metrics.vipUpgradeNetRevenueCents,10000);
const refund=await refundBundledAddon({eventId,ticketId:g.ticketId,addonType:'drink_package',ticket:g,payment:paid,entitlement:drink});
assert.equal(refund.amountCents,7500);assert.equal((await tickets.get(key)).status,'paid');
assert.equal((await ents.get(eventKey(eventId,g.ticketId+'/drink_package'))).status,'refunded');
assert.equal((await ents.get(eventKey(eventId,g.ticketId+'/late_stay'))).status,'active');
await reconcileBundledRefund(refunds[0]);await assert.rejects(refundBundledAddon({eventId,ticketId:g.ticketId,addonType:'drink_package',ticket:g,payment:paid,entitlement:drink}));
assert.equal(refunds.length,1);
await finalizeAddonSession(session,{source:'checkout_return'});assert.equal((await ents.get(eventKey(eventId,g.ticketId+'/drink_package'))).status,'refunded');
paid=await payments.get(eventKey(eventId,first.id));
assert.equal(paymentRevenueSummary([await payments.get(eventKey(eventId,g.paymentId)),paid]).addonRevenueCents,2500);
const second=await refundBundledAddon({eventId,ticketId:g.ticketId,addonType:'late_stay',ticket:g,payment:paid,entitlement:late});
assert.equal(second.amountCents,2500);
await markAddonPaymentInactiveByIntent(session.payment_intent,'refunded',{settledRefundCents:10000});
assert.equal((await tickets.get(key)).status,'paid');assert.equal((await payments.get(eventKey(eventId,g.paymentId))).status,'paid');
assert.equal((await payments.get(eventKey(eventId,first.id))).status,'refunded');
const g2=await makeGuest(2);
await ents.setJSON(eventKey(eventId,g2.ticketId+'/drink_package'),{eventId,ticketId:g2.ticketId,userId:g2.userId,addonType:'drink_package',status:'active',paymentId:'cs_live_preexisting_drink',priceCents:7500,creditsPurchased:6});
assert.equal((await quote(g2)).vipUpgrade.priceCents,2500);
assert.equal((await call(g2,{...upgrade,expectedAmountCents:2500,expectedAddonTypes:'late_stay'})).status,200);
assert.deepEqual(requests[1].items,[2500]);
const s2=sessions.get(requests[1].id);s2.payment_status='paid';s2.status='complete';await finalizeAddonSession(s2);
assert.equal((await ents.get(eventKey(eventId,g2.ticketId+'/drink_package'))).paymentId,'cs_live_preexisting_drink');
const g3=await makeGuest(3);loseResponse=true;
assert.equal((await call(g3,upgrade)).status,503);
assert.equal((await call(g3,upgrade)).status,503);assert.equal(requests.length,3,'Ambiguous provider response must not create a second charge');
const s3=sessions.get(requests[2].id);s3.payment_status='paid';s3.status='complete';
assert.equal((await signed('checkout.session.completed',s3,3)).status,200,'Signed webhook recovers persisted pre-Stripe cart');
assert.equal((await quote(g3)).vipUpgrade.state,'complete');
assert.ok(globalThis.__vipLocks.some(sql=>sql.includes('pg_advisory_xact_lock')));
Date.now=originalNow;
console.log('Mock VIP checkout: stale quote, both/single items, late waiver, overlapping checkout, exact payment, duplicate callback, protected $75/$25 partial refunds and lost-response recovery passed.');

