import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(specifier,context,next){if(specifier==='@netlify/blobs')return{url:'data:text/javascript,'+encodeURIComponent('export const getStore=()=>globalThis.__cycleBlob();export const getDeployStore=getStore;'),shortCircuit:true};return next(specifier,context);}});
const {cycleFinancials}=await import('../netlify/functions/_cycle-financials.mjs');
import {listEvents,CYCLE_ID} from '../netlify/functions/_events.mjs';
import {compareBills,splitScenario,BUDGET_FIELDS,readRealmBudget,readSharedBudget,realmResult,cycleResult,validFinanceSnapshot} from '../site/assets/js/cycle-finance.mjs';
const ids=listEvents({includeHidden:true}).map(e=>e.eventId);
const [a,h,s,n]=ids,now=Date.parse('2026-12-08T22:00:00Z');
const p=(eventId,key,amount,extra={})=>({eventId,paymentId:'cs_live_'+key,stripePaymentIntentId:'pi_'+key,status:'paid',currency:'usd',purchaseType:'admission',admissionPriceCents:amount,amountTotal:amount,...extra});
const add=(eventId,key,amount,extra={})=>p(eventId,key,amount,{purchaseType:'addon',...extra});
const vip=[{addonType:'drink_package',priceCents:7500,credits:6},{addonType:'late_stay',priceCents:2500,departureTime:'10:00 AM'}];
const records={
[a]:[p(a,'vip',15500,{admissionPriceCents:5500,selectedAddons:vip}),add(a,'upgrade',10000,{addonType:'vip_upgrade',selectedAddons:vip,partialRefunds:[{refundId:'re_a',status:'succeeded',amount:7500},{refundId:'re_a',status:'succeeded',amount:7500}],settledRefundCents:7500}),p(a,'test',5500,{paymentId:'cs_test_fake'}),p(a,'pending',5500,{status:'checkout_created'}),p(a,'disputed',5500,{status:'disputed'}),p(a,'legacy_invalid',5500,{currency:'eur'}),p(a,'inactive',5500,{status:'refunded'}),p(a,'duplicate_refunded',5500,{status:'duplicate_refunded'})],
[h]:[p(h,'h1',6500),add(h,'h2',2500)],
[s]:[p(s,'s1',7500,{partialRefund:true,settledRefundCents:2000})],
[n]:[]
};
let d=cycleFinancials(records,now);
assert.equal(d.cycleId,CYCLE_ID);assert.equal(d.realms.length,4);assert.equal(d.realms[0].recordedNetCents,18000);assert.equal(d.realms[0].vipNetCents,18000);assert.equal(d.realms[0].vipUpgradeNetCents,2500);assert.equal(d.realms[0].refundedBundleAddonsCents,7500);assert.equal(d.realms[0].reviewExcluded,2);assert.equal(d.realms[0].sandboxExcluded,1);assert.equal(d.realms[0].pendingExcluded,1);assert.equal(d.realms[0].settledInactive,1);assert.equal(d.realms[0].duplicateRefunded,1);assert.equal(d.realms[3].recognizedPayments,0);assert.equal(d.totals.admissionRevenueCents,17500);assert.equal(d.totals.addonRevenueCents,15000);assert.equal(d.totals.recordedNetCents,32500);assert.equal(d.totals.vipNetCents,18000);assert.equal(validFinanceSnapshot(d),true);
assert.equal(validFinanceSnapshot({...d,totals:{...d.totals,recordedNetCents:1}}),false);
assert.throws(()=>cycleFinancials({...records,[n]:[p(n,'h1',6500)]}),/session identity/);
assert.throws(()=>cycleFinancials({...records,[n]:[p(n,'n1',6500,{stripePaymentIntentId:'pi_h1'})]}),/payment intent/);
assert.throws(()=>cycleFinancials({...records,[n]:[p(n,'n2',6500,{partialRefunds:[{refundId:'re_a',status:'succeeded',amount:1000}]})]}),/Refund identity/);
assert.throws(()=>cycleFinancials({...records,[n]:[p(h,'wrong',6500)]}),/cross-realm/);
assert.throws(()=>cycleFinancials({...records,[n]:null}),/Missing realm/);
const invalid=cycleFinancials({...records,[n]:[p(n,'bad',6500,{settledRefundCents:7000}),p(n,'bad2',6500,{partialRefunds:'bad'})]});assert.equal(invalid.realms[3].reviewExcluded,2);assert.equal(invalid.realms[3].recordedNetCents,0);
const inputs=Object.fromEntries(BUDGET_FIELDS.map(([k])=>[k,'0']));
const budget=readRealmBudget({...inputs,confirmed:true,target:'200',incurred:'50',incurredFees:'5',production:'60',staff:'40',variable:'20',other:'10',futureReceipts:'250',futureFees:'10'});
assert.ok(budget);assert.equal(readRealmBudget({...inputs,confirmed:false}),null);assert.equal(readRealmBudget({...inputs,confirmed:true,incurred:''}),null);assert.equal(readRealmBudget({...inputs,confirmed:true,futureFees:'-1'}),null);
const shared=readSharedBudget({confirmed:true,target:'30',incurred:'15',remaining:'25'});assert.deepEqual(shared,{target:3000,incurred:1500,remaining:2500});assert.equal(readSharedBudget({confirmed:true,incurred:'0',remaining:''}),null);
const result=realmResult(d.realms[0],budget);assert.equal(result.incurredCosts,5500);assert.equal(result.remainingCosts,14000);assert.equal(result.totalCosts,19500);assert.equal(result.projectedReceipts,43000);assert.equal(result.currentContribution,12500);assert.equal(result.projectedProfit,23500);assert.equal(result.additionalReceiptsToCoverBudget,1500);
assert.equal(cycleResult(d.realms,{[a]:budget},shared),null);
const budgets=Object.fromEntries(ids.map(id=>[id,budget]));assert.equal(cycleResult(d.realms,budgets,null),null);
const c=cycleResult(d.realms,budgets,shared);assert.equal(c.sharedOverhead,4000);assert.equal(c.currentCosts,23500);assert.equal(c.remainingCosts,58500);assert.equal(c.totalCosts,82000);assert.equal(c.projectedReceipts,132500);assert.equal(c.currentContribution,9000);assert.equal(c.projectedProfit,50500);
assert.equal(realmResult(d.realms[3],readRealmBudget({...inputs,confirmed:true})).margin,null);
assert.equal(realmResult(d.realms[3],budget).currentContribution,-5500);

// Shares are a local scenario. Missing values, unresolved payments and mismatches
// must never yield a per-realm profit after shared expenses.
const cleared=d.realms.map(r=>({...r,reviewExcluded:0,unknownRefunds:0}));
const shares={[a]:'10.01',[h]:'0',[s]:'19.99',[n]:'10'};
assert.equal(splitScenario(d.realms,budgets,shared,shares),null);
assert.equal(splitScenario(cleared,budgets,null,shares),null);
assert.equal(splitScenario(cleared,{[a]:budget},shared,shares),null);
for(const value of [undefined,'','10.011','-1','10.02','10.00','NaN']){
  assert.equal(splitScenario(cleared,budgets,shared,{...shares,[a]:value}).byRealm,undefined);
}
const split=splitScenario(cleared,budgets,shared,shares);
assert.equal(split.byRealm[a].profit,22499);
assert.equal(split.byRealm[h].share,0);
assert.equal(Object.values(split.byRealm).reduce((sum,r)=>sum+r.profit,0),c.projectedProfit);
assert.deepEqual(cycleResult(cleared,budgets,shared),c);
const oneBill={incurredCents:10000,paidCents:2500,outstandingCents:7500,feeCents:500,billCount:1};
assert.deepEqual(compareBills(result,oneBill),{remaining:10000,difference:-4500});
assert.deepEqual(compareBills(result,{...oneBill,paidCents:10000,outstandingCents:0}),compareBills(result,oneBill));
assert.equal(compareBills(null,oneBill),null);
for(const row of [null,{...oneBill,paidCents:10001},{...oneBill,billCount:0},{...oneBill,feeCents:10001}])assert.equal(compareBills(result,row),null);

// Exercise the actual endpoint with read-only, paginated synthetic stores.
const map=new Map(),calls=[];let missing=null;
for(const id of ids)for(const record of records[id])map.set(id+'/'+record.paymentId,{...record,email:'private@example.invalid',token:'private-token'});
map.set(a+'/addon-latest/t1/vip_upgrade',records[a][1]);map.set('nocturne-2026/cs_live_old',p('nocturne-2026','old',999999));
globalThis.__cycleBlob=()=>({
  list({prefix,paginate}){calls.push(['list',prefix]);assert.equal(paginate,true);const keys=[...map.keys()].filter(k=>k.startsWith(prefix));return(async function*(){for(let i=0;i<keys.length;i+=2)yield{blobs:keys.slice(i,i+2).map(key=>({key}))};})();},
  async get(key){calls.push(['get',key]);return key===missing?null:map.get(key)??null;}
});
globalThis.Netlify={context:{deploy:{context:'production'}}};process.env.WILDONES_ADMIN_SESSION_SECRET='local-financials-rehearsal-not-a-production-secret';
globalThis.fetch=async()=>{throw Error('No provider calls allowed');};
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');const handler=(await import('../netlify/functions/admin-financials.mjs')).default;
const url='https://enterwildones.com/api/admin/financials',cookie='wildones_admin='+createAdminSession(),get=()=>handler(new Request(url,{headers:{cookie}}));
assert.equal((await handler(new Request(url))).status,401);assert.equal(calls.length,0);
assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie}}))).status,405);assert.equal(calls.length,0);
const download=(args,auth=cookie)=>handler(new Request(url+'?export=receipts&'+args,{headers:{cookie:auth,'X-Requested-With':'CycleFinancials'}}));
assert.equal((await download('realm=all','invalid')).status,401);
assert.equal((await handler(new Request(url+'?export=receipts',{headers:{cookie}}))).status,403);
assert.equal((await handler(new Request('https://example.invalid/api/admin/financials',{headers:{cookie}}))).status,403);
assert.equal((await download('realm=all&realm=other')).status,400);
assert.equal((await download('cycle=wrong')).status,400);
assert.equal((await download('realm=nocturne-2026')).status,400);
assert.equal(calls.length,0);
let response=await get();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store, private/);
d=await response.json();assert.equal(validFinanceSnapshot(d),true);assert.equal(d.totals.recordedNetCents,32500);assert.equal(calls.filter(x=>x[0]==='list').length,4);
assert.ok(!JSON.stringify(d).includes('private@example.invalid'));assert.ok(!JSON.stringify(d).includes('private-token'));assert.ok(!JSON.stringify(d).includes('cs_live_'));assert.ok(!calls.some(x=>x[1].includes('addon-latest')||x[1].startsWith('nocturne-2026/')));
assert.equal(d.totals.grossCents,47500);
assert.equal(d.totals.unknownRefunds,1);assert.equal(d.totals.settledRefundCents,null);
assert.equal(d.realms[2].settledRefundCents,2000);
assert.equal(d.realms[3].grossCents,0);
assert.equal(c.actualVarianceCents,59500);assert.equal(c.forecastVarianceCents,1000);
assert.equal(result.actualVarianceCents,14500);assert.equal(result.forecastVarianceCents,500);
assert.equal(readSharedBudget({confirmed:true,incurred:'0',remaining:'0'}),null);
assert.equal(cycleResult(d.realms,budgets,{...shared,target:0}).forecastVarianceCents,-2000);
assert.equal(validFinanceSnapshot({...d,totals:{...d.totals,settledRefundCents:0}}),false);
assert.equal(cycleFinancials(Object.fromEntries(ids.map(id=>[id,[]]))).totals.recordedNetCents,0);
assert.equal(cycleFinancials({...records,[n]:[p(n,'bad3',500,{purchaseType:'unknown'})]}).realms[3].reviewExcluded,1);
const exportResponse=await download('realm='+s);
assert.equal(exportResponse.status,200);assert.match(exportResponse.headers.get('cache-control'),/no-store/);
const csv=await exportResponse.text();
assert.equal(csv.trim().split('\r\n').length,2);
assert.ok(csv.includes(s)&&!csv.includes(a)&&!csv.includes('cs_live_')&&!csv.includes('private-token')&&!csv.includes('private@example.invalid'));
assert.equal((await (await download('realm=all')).text()).trim().split('\r\n').length,5);
missing=a+'/cs_live_vip';assert.equal((await get()).status,503);missing=null;
map.set(n+'/cs_live_duplicate',p(n,'duplicate',5500,{stripePaymentIntentId:'pi_h1'}));assert.equal((await get()).status,503);
console.log('PASS: four-realm canonical receipts, refund and payment identity checks, historical exclusion, aggregate privacy, authorization, paginated read-only endpoint, explicit budgets, shared overhead and withheld incomplete profits.');
