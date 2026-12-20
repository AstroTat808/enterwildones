import { isAurevaVipBundle } from './_addons.mjs';
import { isVipUpgradePayment } from './_bundled-addons.mjs';

const confirmedStates=new Set(['paid','refunded','disputed','refund_pending','refund_review']);
function integer(v){
  if(!Number.isSafeInteger(v)||v<0)throw new Error('Invalid or missing payment amount in cents.');
  return v;
}
export function isLivePayment(p){
  return /^cs_live_[A-Za-z0-9_]+$/.test(String(p?.paymentId||''))&&p.currency==='usd'&&
    /^pi_[A-Za-z0-9_]+$/.test(String(p.stripePaymentIntentId||''))&&confirmedStates.has(p.status);
}
export function canonicalPayments(payments){
  const byId=new Map(),byIntent=new Map();
  for(const p of payments||[]){
    if(!isLivePayment(p))continue;
    if(byIntent.has(p.stripePaymentIntentId)&&byIntent.get(p.stripePaymentIntentId)!==p.paymentId)
      throw new Error('Conflicting payment sessions for one payment intent.');
    byIntent.set(p.stripePaymentIntentId,p.paymentId);
    // Canonical reads exclude checkout-latest aliases; retain defensive deduplication.
    if(byId.has(p.paymentId)&&JSON.stringify(byId.get(p.paymentId))!==JSON.stringify(p))throw new Error('Conflicting live payment snapshots.');
    byId.set(p.paymentId,p);
  }
  return [...byId.values()];
}
export function settledItemRefundCents(payment){
  const unique=new Map();
  for(const r of payment.partialRefunds||[]){
    if(r?.status!=='succeeded')continue;
    if(!r.refundId || (unique.has(r.refundId)&&unique.get(r.refundId)!==r.amount))
      throw new Error('Missing or conflicting refund identity.');
    unique.set(r.refundId,integer(r.amount));
  }
  return [...unique.values()].reduce((sum,n)=>sum+n,0);
}
export function reviewRequired(p){
  return ['disputed','refund_pending','refund_review'].includes(p.status)||
    Boolean(p.unallocatedRefund&&p.status!=='refunded')||
    Boolean(p.status==='paid'&&p.partialRefund&&!Number.isSafeInteger(p.settledRefundCents)&&!(p.partialRefunds||[]).length);
}
export function netPaidCents(p){
  if(!isLivePayment(p)||p.status!=='paid'||reviewRequired(p))return 0;
  const amount=integer(p.amountTotal),refunded=Math.max(settledItemRefundCents(p),integer(p.settledRefundCents??0));
  if(refunded>amount)throw new Error('Settled refunds exceed the payment.');
  return amount-refunded;
}
export function paymentRevenueSummary(payments){
  const result={admissionRevenueCents:0,addonRevenueCents:0,refundedBundleAddonsCents:0};
  for(const p of canonicalPayments(payments)){
    const net=netPaidCents(p);
    const admission=p.purchaseType==='addon'?0:Math.min(net,integer(p.admissionPriceCents??p.amountTotal));
    result.admissionRevenueCents+=admission;
    result.addonRevenueCents+=net-admission;
    result.refundedBundleAddonsCents+=settledItemRefundCents(p);
  }
  return result;
}

export function vipSummary(eventId,tickets=[],payments=[],entitlements=[]){
  const out={vipTicketSales:0,vipUpgradeOrders:0,activeVipGuests:0,activeUpgradedVipGuests:0,vipTicketNetRevenueCents:0,vipUpgradeNetRevenueCents:0,vipNetRevenueCents:0,vipReviewPayments:0,vipGuestReconciliationCount:0};
  if(eventId!=='aureva-2026')return out;
  const live=canonicalPayments(payments.filter(x=>x.eventId===eventId));
  const byId=new Map(live.map(p=>[p.paymentId,p]));
  const originalVip=new Set();
  for(const p of live){
    const direct=p.purchaseType==='admission'&&isAurevaVipBundle(eventId,p.selectedAddons);
    const upgrade=isVipUpgradePayment(p);
    if(!direct&&!upgrade)continue;
    if(direct){out.vipTicketSales++;out.vipTicketNetRevenueCents+=netPaidCents(p);originalVip.add(p.paymentId);}
    if(upgrade){out.vipUpgradeOrders++;out.vipUpgradeNetRevenueCents+=netPaidCents(p);}
    if(reviewRequired(p))out.vipReviewPayments++;
  }
  const activeUsers=new Set(),upgradedUsers=new Set(),reviewUsers=new Set();
  for(const t of tickets){
    if(t.eventId!==eventId||!t.userId||!['paid','checked_in'].includes(t.status))continue;
    const matching=entitlements.filter(x=>x.eventId===eventId&&x.ticketId===t.ticketId&&x.userId===t.userId&&x.status==='active');
    if(!isAurevaVipBundle(eventId,matching))continue;
    const admission=byId.get(t.paymentId),comp=t.ticketSource==='comp'&&!t.paymentId;
    const validAdmission=comp||(admission?.purchaseType==='admission'&&admission.status==='paid'&&admission.ticketId===t.ticketId&&admission.userId===t.userId&&!reviewRequired(admission));
    const validAddons=['drink_package','late_stay'].every(type=>{
      const rows=matching.filter(x=>x.addonType===type);
      if(rows.length!==1)return false;
      const x=rows[0],p=byId.get(x.paymentId);
      return p?.status==='paid'&&p.ticketId===t.ticketId&&p.userId===t.userId&&!reviewRequired(p);
    });
    if(!validAdmission||!validAddons){
      // Known sandbox activity is not a production reconciliation issue.
      if(!/^cs_test_/.test(t.paymentId||'')&&!matching.some(x=>/^cs_test_/.test(x.paymentId||'')))reviewUsers.add(t.userId);
      continue;
    }
    activeUsers.add(t.userId);
    if(!originalVip.has(t.paymentId))upgradedUsers.add(t.userId);
  }
  out.activeVipGuests=activeUsers.size;
  out.activeUpgradedVipGuests=upgradedUsers.size;
  out.vipGuestReconciliationCount=reviewUsers.size;
  out.vipNetRevenueCents=out.vipTicketNetRevenueCents+out.vipUpgradeNetRevenueCents;
  return out;
}
