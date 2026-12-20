import { recordedReceipts } from './_aureva-insights.mjs';
import { listEvents,CYCLE_ID } from './_events.mjs';
import { isLivePayment,reviewRequired,settledItemRefundCents,paymentRevenueSummary,netPaidCents } from './_vip-reporting.mjs';
import { isAurevaVipBundle } from './_addons.mjs';
import { isVipUpgradePayment } from './_bundled-addons.mjs';

const cents=v=>Number.isSafeInteger(v)&&v>=0;
const knownPending=new Set(['checkout_created','checkout_preparing','checkout_rejected','expired','cancelled','canceled']);
const activeReceipt=p=>isLivePayment(p)&&p.status==='paid'&&!reviewRequired(p);
function validAmounts(p){
  if(!['admission','addon'].includes(p.purchaseType)||!cents(p.amountTotal)||p.amountTotal===0)return false;
  if(p.purchaseType!=='addon'&&p.admissionPriceCents!=null&&(!cents(p.admissionPriceCents)||p.admissionPriceCents>p.amountTotal))return false;
  if(p.settledRefundCents!=null&&(!cents(p.settledRefundCents)||p.settledRefundCents>p.amountTotal))return false;
  if(p.partialRefunds!=null&&!Array.isArray(p.partialRefunds))return false;
  if((p.partialRefunds||[]).some(r=>r?.status==='succeeded'&&(!r.refundId||!cents(r.amount))))return false;
  const items=settledItemRefundCents(p);
  return items<=p.amountTotal&&items<=(p.settledRefundCents??p.amountTotal);
}
const directVip=p=>p.purchaseType!=='addon'&&isAurevaVipBundle(p.eventId,p.selectedAddons);
const sum=(rows,key)=>{const n=rows.reduce((a,b)=>a+b[key],0);if(!cents(n))throw Error('Invalid aggregate amount');return n;};
export function cycleFinancials(byEvent,now=Date.now()){
  const events=listEvents({includeHidden:true}).filter(e=>e.cycleId===CYCLE_ID);
  if(events.length!==4)throw Error('Incomplete cycle configuration');
  const sessions=new Set(),intents=new Set(),refundOwners=new Map();
  const realms=events.map(event=>{
    const records=byEvent[event.eventId];
    if(!Array.isArray(records))throw Error('Missing realm payment snapshot');
    let sandboxExcluded=0,pendingExcluded=0,reviewExcluded=0,settledInactive=0,duplicateRefunded=0;
    const accepted=[],eligible=[];
    for(const p of records){
      if(p?.eventId!==event.eventId||!p.paymentId||sessions.has(p.paymentId))throw Error('Duplicate or cross-realm session identity');
      sessions.add(p.paymentId);
      if(/^cs_test_/.test(p.paymentId)){sandboxExcluded++;continue;}
      // No payment intent may be counted in two realms or two sessions.
      if(/^pi_[A-Za-z0-9_]+$/.test(String(p.stripePaymentIntentId||''))){
        if(intents.has(p.stripePaymentIntentId))throw Error('Duplicate payment intent across canonical sessions');
        intents.add(p.stripePaymentIntentId);
      }
      if(/^cs_live_/.test(p.paymentId)&&knownPending.has(p.status)&&!p.paidAt){pendingExcluded++;continue;}
      if(/^cs_live_/.test(p.paymentId)&&p.status==='duplicate_refunded'){duplicateRefunded++;continue;}
      if(!isLivePayment(p)||!validAmounts(p)){reviewExcluded++;continue;}
      if(p.refundId){
        if(refundOwners.has(p.refundId)&&refundOwners.get(p.refundId)!==p.paymentId)throw Error('Refund identity used by multiple payments');
        refundOwners.set(p.refundId,p.paymentId);
      }
      for(const r of p.partialRefunds||[]){
        if(r?.status!=='succeeded')continue;
        if(refundOwners.has(r.refundId)&&refundOwners.get(r.refundId)!==p.paymentId)throw Error('Refund identity used by multiple payments');
        refundOwners.set(r.refundId,p.paymentId);
      }
      if(reviewRequired(p)){reviewExcluded++;continue;}
      accepted.push(p);
      if(activeReceipt(p))eligible.push(p);else settledInactive++;
    }
    const receipts=recordedReceipts(accepted);
    const totals=paymentRevenueSummary(accepted);
    const recordedNetCents=totals.admissionRevenueCents+totals.addonRevenueCents;
    if(!cents(recordedNetCents)||(receipts.settledRefundCents!==null&&receipts.grossCents-receipts.settledRefundCents!==recordedNetCents))throw Error('Invalid realm total');
    const vipNetCents=sum(eligible.filter(p=>directVip(p)||isVipUpgradePayment(p)).map(p=>({net:netPaidCents(p)})),'net');
    const vipUpgradeNetCents=sum(eligible.filter(isVipUpgradePayment).map(p=>({net:netPaidCents(p)})),'net');
    return {eventId:event.eventId,name:event.name,realm:event.realm,cycleOrder:event.cycleOrder,startsAt:event.startsAt,status:event.status,
      ...totals,...receipts,recordedNetCents,vipNetCents,vipUpgradeNetCents,
      paymentRecords:records.length,recognizedPayments:eligible.length,paidAdmissionOrders:eligible.filter(p=>p.purchaseType!=='addon').length,
      sandboxExcluded,pendingExcluded,reviewExcluded,settledInactive,duplicateRefunded};
  });
  const keys=['grossCents','unknownRefunds','admissionRevenueCents','addonRevenueCents','recordedNetCents','vipNetCents','vipUpgradeNetCents','refundedBundleAddonsCents','paymentRecords','recognizedPayments','paidAdmissionOrders','sandboxExcluded','pendingExcluded','reviewExcluded','settledInactive','duplicateRefunded'];
  const totals=Object.fromEntries(keys.map(k=>[k,sum(realms,k)]));
  totals.settledRefundCents=totals.unknownRefunds?null:sum(realms,'settledRefundCents');
  return {cycleId:CYCLE_ID,generatedAt:new Date(now).toISOString(),currency:'usd',source:'enterwildones-recorded-live-usd-payments',realms,totals};
}
