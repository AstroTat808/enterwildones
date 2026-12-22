import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
const maps=new Map(),queries=[];let dbAvailable=true,missingBlob=null,ledgerAvailable=true;
const E='aureva-2026';
const blobMock='export const getStore=name=>globalThis.__insightStore(name);export const getDeployStore=getStore;';
const sqlMock='export class Pool{async query(sql,args){return globalThis.__insightInventory(sql,args)}async end(){}async connect(){throw Error("Read-only API must not initialize or lock the inventory")}};export const neon=()=>async (strings,...args)=>globalThis.__insightLedger(strings,args);';
registerHooks({resolve(specifier,context,next){if(specifier==='@netlify/blobs'||specifier==='@neondatabase/serverless')return{url:'data:text/javascript,'+encodeURIComponent(specifier==='@netlify/blobs'?blobMock:sqlMock),shortCircuit:true};return next(specifier,context);}});
globalThis.__insightStore=name=>{
  if(!maps.has(name))maps.set(name,new Map());
  const m=maps.get(name);return {async get(key){return key===missingBlob?null:m.has(key)?structuredClone(m.get(key)):null},list({prefix='',paginate=false}={}){
    assert.equal(paginate,true);const keys=[...m.keys()].filter(k=>k.startsWith(prefix));
    return (async function*(){for(let i=0;i<keys.length;i+=2)yield{blobs:keys.slice(i,i+2).map(key=>({key}))};})();
  }};
};
globalThis.__insightInventory=(sql,args)=>{assert.match(sql,/^SELECT /);assert.deepEqual(args,[E]);queries.push(sql);if(!dbAvailable)throw Error('DB unavailable');return{rows:[{capacity:200,commissioned:true,held:2,issued:5}]}};
const ledgers=[];
globalThis.__insightLedger=(parts,args)=>{assert.match(parts.join('?'),/^SELECT /);assert.deepEqual(args,[E]);if(!ledgerAvailable)throw Error('Ledger unavailable');return ledgers;};
globalThis.Netlify={context:{deploy:{context:'production'}}};
Object.assign(process.env,{DATABASE_URL:'postgresql://qa.invalid/read-only',WILDONES_ADMIN_SESSION_SECRET:'local-insights-test-fixture',WILDONES_AUREVA_2026_TICKET_CAPACITY:'200',WILDONES_AUREVA_2026_TICKET_PHASE1_NAME:'FIRST LIGHT RELEASE',WILDONES_AUREVA_2026_TICKET_PHASE1_PRICE_CENTS:'5500',WILDONES_AUREVA_2026_TICKET_PHASE1_ENDS_AT:'2027-01-10T00:00:00-10:00',WILDONES_AUREVA_2026_TICKET_PHASE2_NAME:'FULL RADIANCE',WILDONES_AUREVA_2026_TICKET_PHASE2_PRICE_CENTS:'6500',WILDONES_AUREVA_2026_TICKET_PHASE2_ENDS_AT:'2027-01-17T00:00:00-10:00',WILDONES_AUREVA_2026_TICKET_PHASE3_NAME:'ZENITH',WILDONES_AUREVA_2026_TICKET_PHASE3_PRICE_CENTS:'7500'});
Object.assign(process.env,{WILDONES_AUREVA_2026_DRINK_PACKAGE_PRICE_CENTS:'7500',WILDONES_AUREVA_2026_DRINK_PACKAGE_CREDITS:'6',WILDONES_AUREVA_2026_LATE_STAY_PRICE_CENTS:'2500',WILDONES_AUREVA_2026_LATE_STAY_DEPARTURE_TIME:'10:00 AM'});
const {csvCell,financeCsv,financeRows,forecastView,commandView}=await import('../netlify/functions/_aureva-command.mjs');
const {projectSellout}=await import('../site/assets/js/aureva-forecast.mjs');
globalThis.fetch=async()=>{throw Error('No live provider requests permitted in reporting rehearsal');};
const {buildAurevaInsights,capacityView,salesVelocityView}=await import('../netlify/functions/_aureva-insights.mjs');
const {STORES,eventKey}=await import('../netlify/functions/_stores.mjs');
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
const handler=(await import('../netlify/functions/admin-aureva-insights.mjs')).default;
const cookie='wildones_admin='+createAdminSession(),url='https://enterwildones.com/api/admin/aureva-insights';
const put=(name,id,value)=>{globalThis.__insightStore(name);maps.get(name).set(eventKey(E,id),value)};
const tickets=[],payments=[],entitlements=[],applications=[];
function guest(n,status='paid',tier=1,ticketSource='stripe'){
  const paymentId=ticketSource==='comp'?null:n===5?'cs_test_sandbox':'cs_live_admission_'+n;
  const ticket={eventId:E,ticketId:'t'+n,userId:'u'+n,applicationId:'a'+n,status,ticketSource,paymentId,ticketTier:tier,ticketTierName:['','FIRST LIGHT RELEASE','FULL RADIANCE','ZENITH'][tier]};
  tickets.push(ticket);const app={eventId:E,applicationId:ticket.applicationId,userId:ticket.userId,fullName:'QA guest '+n,email:'guest'+n+'@example.invalid'};applications.push(app);return ticket;
}
const types=[{addonType:'drink_package',priceCents:7500,credits:6},{addonType:'late_stay',priceCents:2500,departureTime:'10:00 AM'}];
function pay(ticket,extra={}){
  const p={eventId:E,ticketId:ticket.ticketId,userId:ticket.userId,paymentId:ticket.paymentId,currency:'usd',stripePaymentIntentId:'pi_'+ticket.ticketId,status:'paid',purchaseType:'admission',ticketTier:ticket.ticketTier,ticketTierName:ticket.ticketTierName,admissionPriceCents:[0,5500,6500,7500][ticket.ticketTier],amountTotal:[0,5500,6500,7500][ticket.ticketTier],...extra};payments.push(p);return p;
}
function benefits(ticket,payment,drinkStatus='active',lateStatus='active'){
  entitlements.push({eventId:E,ticketId:ticket.ticketId,userId:ticket.userId,paymentId:payment.paymentId,addonType:'drink_package',status:drinkStatus,priceCents:7500,creditsPurchased:6},{eventId:E,ticketId:ticket.ticketId,userId:ticket.userId,paymentId:payment.paymentId,addonType:'late_stay',status:lateStatus,priceCents:2500,departureTime:'10:00 AM'});
  ledgers.push({event_id:E,ticket_id:ticket.ticketId,user_id:ticket.userId,credits_purchased:6,credits_redeemed:2,credits_remaining:4,wristband_activated_at:'2027-01-23T19:00:00-10:00',updated_at:'2027-01-23T19:00:00-10:00'});
}
const g1=guest(1),p1=pay(g1,{amountTotal:15500,selectedAddons:types});benefits(g1,p1);
const g2=guest(2,'checked_in',2);g2.checkedInAt='2027-01-23T19:05:00-10:00';pay(g2);const up=pay(g2,{paymentId:'cs_live_upgrade_2',stripePaymentIntentId:'pi_upgrade_2',purchaseType:'addon',addonType:'vip_upgrade',admissionPriceCents:0,amountTotal:10000,selectedAddons:types});benefits(g2,up);
const g3=guest(3,'paid',3),p3=pay(g3,{amountTotal:17500,selectedAddons:types,partialRefund:true,partialRefunds:[{refundId:'re_3',addonType:'drink_package',amount:7500,status:'succeeded'},{refundId:'re_3',addonType:'drink_package',amount:7500,status:'succeeded'}],settledRefundCents:7500});benefits(g3,p3,'refunded');
const g4=guest(4,'paid',1,'comp'),g5=guest(5);const p5=pay(g5,{amountTotal:15500,selectedAddons:types});benefits(g5,p5);
for(const t of tickets)put(STORES.tickets,t.ticketId,t);for(const p of payments)put(STORES.payments,p.paymentId,p);
for(const a of applications)put(STORES.applications,a.applicationId,a);
for(const e of entitlements)put(STORES.entitlements,e.ticketId+'/'+e.addonType,e);
put(STORES.payments,'addon-latest/t2/vip_upgrade',up); // never count a checkout alias
assert.equal((await handler(new Request(url))).status,401);assert.equal(queries.length,0);
assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie}}))).status,405);
const get=()=>handler(new Request(url,{headers:{cookie}}));
let response=await get();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
let d=await response.json();assert.equal(d.capacity.remaining,193);assert.equal(d.capacity.sandboxOccupied,1);assert.equal(d.capacity.complimentaryOccupied,1);assert.equal(d.capacity.held,2);assert.equal(d.velocity.available,false);assert.equal(d.eventTiming.timezone,'Pacific/Honolulu');
assert.equal(d.roster.length,3);assert.equal(d.rosterSummary.active,2);assert.equal(d.rosterSummary.inactive,1);
assert.equal(d.roster.find(x=>x.ticketId==='t1').drink.creditsRemaining,4);assert.equal(d.roster.find(x=>x.ticketId==='t1').lateStay.departureTime,'10:00 AM');
const refunded=d.roster.find(x=>x.ticketId==='t3').payments[0];assert.equal(refunded.refundItems.length,1);assert.equal(refunded.settledRefundCents,7500);
assert.deepEqual(d.tiers.rows.map(x=>x.orders),[1,1,1,0]);assert.equal(d.tiers.rows[1].activeAdmissions,1);
assert.equal(d.revenue.admissionRevenueCents,19500);assert.equal(d.revenue.addonRevenueCents,22500);assert.equal(d.revenue.totalNetRevenueCents,42000);assert.equal(d.vip.vipUpgradeOrders,1);assert.equal(d.revenue.excludedSandboxPayments,1);
assert.ok(!JSON.stringify(d).includes('guest5@example.invalid'));
assert.equal(d.revenue.currency,'usd');
assert.equal(d.revenue.grossCents,49500);
assert.equal(d.revenue.settledRefundCents,7500);
assert.equal(d.revenue.unknownRefunds,0);
const summarize=rows=>buildAurevaInsights({payments:rows}).revenue;
assert.equal(summarize([]).totalNetRevenueCents,0);
assert.equal(summarize([p1,p1,p3]).totalNetRevenueCents,25500);
assert.equal(summarize([{...p1,status:'checkout_created'}]).grossCents,0);
for(const status of ['refund_pending','refund_review','disputed']){
  const review=summarize([{...p1,status}]);
  assert.equal(review.reviewPayments,1);
  assert.equal(review.grossCents,0);
  assert.equal(review.totalNetRevenueCents,0);
}
const unknown=summarize([{...p1,status:'refunded'}]);
assert.equal(unknown.totalNetRevenueCents,0);
assert.equal(unknown.settledRefundCents,null);
assert.equal(unknown.unknownRefunds,1);
assert.equal(summarize([{...p1,status:'refunded',settledRefundCents:15500}]).settledRefundCents,15500);
for(const bad of [{amountTotal:null},{currency:'eur'},{settledRefundCents:16000},{stripePaymentIntentId:null},{amountTotal:9.99},{eventId:'sunveil-2027'}]){
  assert.throws(()=>summarize([{...p1,...bad}]));
}
assert.throws(()=>summarize([p1,{...p1,paymentId:'cs_live_new'}]));
assert.throws(()=>summarize([p3,{...p1,partialRefunds:p3.partialRefunds}]));
assert.throws(()=>summarize([{...p3,settledRefundCents:1000}]));
assert.throws(()=>summarize([{...p1,amountTotal:Number.MAX_SAFE_INTEGER},p3]));
const discounted=buildAurevaInsights({payments:[{...p1,admissionGrossCents:5500,admissionPriceCents:4500,amountTotal:14500}]});
assert.equal(discounted.tiers.rows[0].admissionNetCents,4500);
assert.equal(discounted.revenue.totalNetRevenueCents,14500);
const isolated=buildAurevaInsights({tickets:[g1],payments:[p1],applications:[{...applications[0],userId:'other'}]});
assert.equal(isolated.roster[0].email,null);
const count=queries.length;
assert.equal((await handler(new Request(url,{headers:{cookie:'wildones_admin=invalid'}}))).status,401);
assert.equal((await handler(new Request('https://example.invalid/api/admin/aureva-insights',{headers:{cookie}}))).status,403);
assert.equal(queries.length,count);
const legacy=buildAurevaInsights({tickets,payments:payments.map(x=>x===p1?{...x,ticketTierName:'LEGACY $55'}:x),entitlements,applications,ledgers:[],inventory:null});
assert.equal(legacy.tiers.rows[3].orders,1);assert.equal(legacy.capacity.remaining,null);
assert.equal(capacityView({ready:true,commissioned:true,capacity:200,initialized:true,held:0,issued:4},tickets).remaining,null);
assert.equal(capacityView({ready:true,commissioned:true,capacity:200,initialized:true,held:0,issued:5},[...tickets,{eventId:E,ticketId:'bad',userId:'bad',status:'unknown'}]).remaining,null);
assert.equal(d.command.eligibleAdmissions,4);assert.equal(d.command.checkedIn,1);assert.equal(d.command.activeVip,2);assert.equal(d.command.vipCheckedIn,1);
assert.equal(d.command.lateStayActive,3);assert.equal(d.command.lateStayCheckedIn,1);assert.equal(d.command.drinkCreditsPurchased,12);assert.equal(d.command.drinkCreditsRedeemed,4);assert.equal(d.command.drinkCreditsRemaining,8);
assert.equal(d.command.recentCheckins[0].ticketId,'t2');assert.equal(d.command.lateStayGuests.length,3);
const authExport=kind=>handler(new Request(url+'?export='+kind,{headers:{cookie,'X-Requested-With':'AurevaInsights'}}));
assert.equal((await handler(new Request(url+'?export=vip-roster'))).status,401);
assert.equal((await authExport('unknown')).status,400);
let rosterExport=await authExport('vip-roster');assert.equal(rosterExport.status,200);
assert.match(rosterExport.headers.get('content-type'),/^text\/csv/);assert.match(rosterExport.headers.get('content-disposition'),/attachment; filename="aureva-vip-roster-/);
assert.match(rosterExport.headers.get('cache-control'),/private/);
let csv=await rosterExport.text();assert.ok(csv.includes('guest1@example.invalid'));assert.ok(!csv.includes('guest5@example.invalid'));assert.ok(csv.includes('credits_remaining'));
let finExport=await authExport('financial-reconciliation');assert.equal(finExport.status,200);
csv=await finExport.text();assert.ok(!csv.includes('example.invalid'));assert.ok(!csv.includes('cs_test_sandbox'));assert.ok(!csv.includes('addon-latest'));
const rows=financeRows(payments,tickets);
assert.equal(rows.reduce((n,r)=>n+r.netCents,0),d.revenue.totalNetRevenueCents);
assert.throws(()=>financeCsv(d,rows.slice(1)),/reconcile/);
// A new download has its own snapshot time. Response.text strips the UTF-8 BOM.
const exportedAt=csv.split('\r\n')[1].split(',')[0].slice(1,-1);
assert.equal(new Date(exportedAt).toISOString(),exportedAt);
assert.equal(financeCsv({...d,generatedAt:exportedAt},rows),'\uFEFF'+csv);
assert.ok(csv.includes('75.00'));
assert.equal((await handler(new Request(url+'?export=financial-reconciliation',{headers:{'X-Requested-With':'AurevaInsights'}}))).status,401);
assert.equal((await handler(new Request(url+'?export=vip-roster',{headers:{cookie:'wildones_admin=invalid','X-Requested-With':'AurevaInsights'}}))).status,401);
assert.equal(rows.reduce((n,r)=>n+r.admissionNetCents,0),d.revenue.admissionRevenueCents);
assert.equal(rows.reduce((n,r)=>n+r.addonNetCents,0),d.revenue.addonRevenueCents);
assert.equal(rows.find(r=>r.paymentId===p3.paymentId).settledRefundCents,7500);
assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell('  +cmd'),'"\'  +cmd"');assert.equal(csvCell('\u200b@SUM(1)'),'"\'\u200b@SUM(1)"');assert.equal(csvCell('A "quoted", guest'),'"A ""quoted"", guest"');
assert.equal(csvCell('＝1+1'),'"\'＝1+1"');assert.equal(csvCell(null),'""');
const {ticketPricingSchedule,currentTicketOffer}=await import('../netlify/functions/_payments.mjs');
const {addonCatalog}=await import('../netlify/functions/_addons.mjs');
const {getEvent}=await import('../netlify/functions/_events.mjs');
const fixed=Date.parse('2026-12-08T12:00:00-10:00');
const inputs={capacity:{ready:true,remaining:100,held:2},offer:currentTicketOffer(E,fixed),schedule:ticketPricingSchedule(E),catalog:addonCatalog(E),revenue:{totalNetRevenueCents:42000},endsAt:getEvent(E).endsAt,now:fixed};
const forecast=forecastView(inputs);
assert.deepEqual(forecast.phases.map(x=>x.vipPriceCents),[15500,16500,17500]);
assert.deepEqual(projectSellout(forecast,0).map(x=>x.additionalCents),[550000,650000,750000]);
assert.deepEqual(projectSellout(forecast,50).map(x=>x.additionalCents),[1050000,1150000,1250000]);
assert.deepEqual(projectSellout(forecast,100).map(x=>x.additionalCents),[1550000,1650000,1750000]);
assert.equal(projectSellout(forecast,50)[0].totalReceiptsCents,1092000);
assert.equal(projectSellout({...forecast,remaining:3},50)[0].vip,2);
assert.deepEqual(projectSellout(forecast,101),[]);
assert.equal(forecastView({...inputs,capacity:{ready:false,remaining:100}}).available,false);
const phase2=forecastView({...inputs,offer:currentTicketOffer(E,Date.parse('2027-01-11T00:00:00-10:00')),now:Date.parse('2027-01-11T00:00:00-10:00')});
assert.deepEqual(phase2.phases.map(x=>x.phase),[2,3]);
assert.equal(forecastView({...inputs,now:Date.parse('2027-01-24T03:00:00-10:00')}).available,false);
const noVip=forecastView({...inputs,catalog:[]});
assert.equal(projectSellout(noVip,0)[0].additionalCents,550000);assert.equal(projectSellout(noVip,50)[0].additionalCents,null);
const unconfirmed=financeRows([{...p1,paymentId:'cs_live_unconfirmed',currency:'eur',status:'checkout_created'}],tickets)[0];
assert.equal(unconfirmed.originalCents,null);assert.equal(unconfirmed.originalMinorUnits,15500);assert.equal(unconfirmed.netCents,0);

assert.equal((await handler(new Request(url+'?export=vip-roster',{headers:{cookie}}))).status,403);
assert.equal((await authExport('vip-roster&export=financial-reconciliation')).status,400);
assert.equal((await handler(new Request(url+'?export=financial-reconciliation',{headers:{cookie,'X-Requested-With':'AurevaInsights','Sec-Fetch-Site':'cross-site'}}))).status,403);
assert.throws(()=>financeRows([p1,p1],tickets),/Noncanonical/);
assert.throws(()=>financeRows([p1,{...p1,paymentId:'cs_live_alias'}],tickets),/Conflicting/);
assert.throws(()=>financeRows([{...p1,eventId:'halora'}],tickets),/Cross-realm/);
assert.equal(financeRows([{...p1,status:'refunded',settledRefundCents:1}],tickets)[0].settledRefundCents,null);
assert.equal(financeRows([{...p1,status:'refund_pending'}],tickets)[0].netCents,0);
assert.equal(financeRows([{...p1,status:'disputed'}],tickets)[0].disposition,'payment_review');
assert.equal(commandView({}).drinkCreditsRemaining,null);
assert.equal(commandView({ledgerAvailable:true}).drinkCreditsRemaining,0);
assert.equal(commandView({tickets,payments,entitlements:entitlements.map(e=>e.ticketId==='t3'?{...e,status:'active'}:e),ledgerAvailable:true}).drinkTotalsReady,false);
assert.equal(projectSellout({...forecast,remaining:0},100)[0].additionalCents,0);
assert.equal(projectSellout({...forecast,remaining:Number.MAX_SAFE_INTEGER},100)[0].additionalCents,null);
assert.equal(forecastView({...inputs,schedule:{...inputs.schedule,approvedAureva:false}}).available,false);
assert.equal(forecastView({...inputs,revenue:{totalNetRevenueCents:null}}).available,false);
dbAvailable=false;ledgerAvailable=false;response=await get();assert.equal(response.status,200);d=await response.json();assert.equal(d.capacity.remaining,null);assert.equal(d.ledgerAvailable,false);assert.equal(d.roster.find(x=>x.ticketId==='t1').drink.creditsRemaining,null);
assert.equal(d.command.drinkCreditsRemaining,null);assert.equal(d.forecast.available,false);
missingBlob=eventKey(E,'t1');assert.equal((await get()).status,503);assert.equal((await authExport('vip-roster')).status,503);assert.equal((await authExport('financial-reconciliation')).status,503);
assert.ok(queries.length>0);assert.ok(queries.every(q=>q.startsWith('SELECT ')));
const html=await readFile(new URL('../site/admin-aureva-insights.html',import.meta.url),'utf8');const ui=await readFile(new URL('../site/assets/js/admin-aureva-insights.js',import.meta.url),'utf8');
for(const id of ['vip-search','vip-filter','capacity-metrics','refresh-insights','roster-list','auto-refresh','export-vip','export-finance','forecast-vip-share','command-metrics']){assert.ok(html.includes('id="'+id+'"'));assert.ok(ui.includes("'"+id+"'"));}
assert.ok(ui.includes('30000'));assert.ok(!ui.includes('.innerHTML'));
console.log('PASS: AUREVA insights admin auth, paginated read-only source records, exact tier snapshots, live-only net revenue, Neon ledger, refund history, capacity reconciliation and safe unavailable-state reporting.');

const velocityNow=Date.parse('2026-12-20T19:00:00-10:00'),dayMs=86400000;
const velocityTickets=[],velocityPayments=[];
for(const [i,age] of [0.1,0.5,0.9,1.2,2,4,6,7,8].entries()){
  const ticket={eventId:E,ticketId:'velocity'+i,userId:'velocityUser'+i,status:'paid',ticketSource:'stripe',paymentId:'cs_live_velocity'+i};
  velocityTickets.push(ticket);
  velocityPayments.push({eventId:E,ticketId:ticket.ticketId,userId:ticket.userId,paymentId:ticket.paymentId,stripePaymentIntentId:'pi_velocity'+i,currency:'usd',purchaseType:'admission',status:'paid',amountTotal:5500,admissionPriceCents:5500,paidAt:new Date(velocityNow-age*dayMs).toISOString()});
}
const velocityArgs={tickets:velocityTickets,payments:velocityPayments,tiers:{unmatchedAdmissionOrders:0,rows:[{activeAdmissions:9}]},capacity:{ready:true,issued:9,complimentaryOccupied:0,sandboxOccupied:0},now:velocityNow};
assert.deepEqual(salesVelocityView(velocityArgs),{available:true,reason:null,total:9,last24h:3,last7d:7,observed24h:true,observed7d:true});
assert.equal(salesVelocityView({...velocityArgs,payments:[{...velocityPayments[0],paidAt:null},...velocityPayments.slice(1)]}).available,false);
assert.equal(salesVelocityView({...velocityArgs,payments:[{...velocityPayments[0],paidAt:new Date(velocityNow+1000).toISOString()},...velocityPayments.slice(1)]}).available,false);
assert.equal(salesVelocityView({...velocityArgs,payments:[{...velocityPayments[0],status:'refunded'},...velocityPayments.slice(1)]}).available,false);
assert.equal(salesVelocityView({...velocityArgs,tiers:{...velocityArgs.tiers,unmatchedAdmissionOrders:1}}).available,false);
assert.equal(salesVelocityView({...velocityArgs,capacity:{...velocityArgs.capacity,ready:false}}).available,false);
assert.equal(salesVelocityView({...velocityArgs,payments:[...velocityPayments,{...velocityPayments[0],paymentId:'cs_live_velocity_addon',stripePaymentIntentId:'pi_velocity_addon',purchaseType:'addon'}]}).total,9);
assert.equal(salesVelocityView({...velocityArgs,payments:[...velocityPayments,{...velocityPayments[0],paymentId:'cs_test_velocity',stripePaymentIntentId:'pi_velocity_test'}]}).total,9);
assert.deepEqual(salesVelocityView({tickets:[],payments:[],capacity:{ready:true,issued:0,complimentaryOccupied:0,sandboxOccupied:0},tiers:{rows:[{activeAdmissions:0}],unmatchedAdmissionOrders:0},now:velocityNow}),{available:true,reason:null,total:0,last24h:0,last7d:0,observed24h:false,observed7d:false});
console.log('PASS: read-only canonical active paid velocity, exact rolling windows, timestamp gaps, unmatched and excluded records.');
