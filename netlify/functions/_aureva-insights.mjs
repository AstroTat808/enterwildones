import { isLivePayment,canonicalPayments,netPaidCents,reviewRequired,paymentRevenueSummary,vipSummary,settledItemRefundCents } from './_vip-reporting.mjs';
import { isAurevaVipBundle } from './_addons.mjs';
import { isVipUpgradePayment } from './_bundled-addons.mjs';

export const AUREVA='aureva-2026';
const ACTIVE=new Set(['paid','checked_in']);
const OCCUPIED=new Set([...ACTIVE,'disputed','refund_pending']);
const TYPE=['drink_package','late_stay'];
const PHASES=[
  {phase:1,name:'First Light',snapshotName:'FIRST LIGHT RELEASE',priceCents:5500},
  {phase:2,name:'Full Radiance',snapshotName:'FULL RADIANCE',priceCents:6500},
  {phase:3,name:'Zenith',snapshotName:'ZENITH',priceCents:7500}
];
const validCents=v=>Number.isSafeInteger(v)&&v>=0;
const text=(v,n=160)=>typeof v==='string'?v.slice(0,n):null;
const directVip=p=>p?.purchaseType==='admission'&&isAurevaVipBundle(AUREVA,p.selectedAddons);
const sandbox=p=>/^cs_test_/.test(String(p?.paymentId||''));
function uniqueBy(records,field){
  const m=new Map();
  for(const r of records){const k=r?.[field];if(!k||m.has(k))throw new Error('Missing or duplicate reporting identity: '+field);m.set(k,r);}
  return m;
}
export function capacityView(inventory,tickets){
  const occupied=tickets.filter(t=>t.eventId===AUREVA&&OCCUPIED.has(t.status));
  const count=occupied.length;
  const duplicateUser=new Set(occupied.map(t=>t.userId)).size!==count||occupied.some(t=>!t.userId);
  const unknownStates=tickets.some(t=>t.eventId===AUREVA&&!OCCUPIED.has(t.status)&&!['refunded','revoked','void'].includes(t.status));
  const valid=Boolean(inventory?.ready&&inventory.initialized&&inventory.commissioned&&
    (inventory.configuredCapacity===undefined||inventory.configuredCapacity===inventory.capacity)&&!unknownStates&&
    Number.isSafeInteger(inventory.capacity)&&inventory.capacity>0&&
    Number.isSafeInteger(inventory.held)&&inventory.held>=0&&
    Number.isSafeInteger(inventory.issued)&&inventory.issued>=0&&
    inventory.held+inventory.issued<=inventory.capacity&&inventory.issued===count&&!duplicateUser);
  return {capacity:inventory?.configuredCapacity??inventory?.capacity??null,databaseCapacity:inventory?.initialized?inventory.capacity:null,commissioned:Boolean(inventory?.commissioned),held:inventory?.initialized?inventory.held:null,
    issued:inventory?.initialized?inventory.issued:null,occupiedTicketRecords:count,
    remaining:valid?inventory.capacity-inventory.held-inventory.issued:null,ready:valid,
    complimentaryOccupied:occupied.filter(t=>t.ticketSource==='comp'&&!t.paymentId).length,
    sandboxOccupied:occupied.filter(sandbox).length,
    note:valid?'Commissioned inventory and occupied ticket count agree.':unknownStates?'Unknown ticket status requires reconciliation.':duplicateUser?'Duplicate or missing active guest identity requires reconciliation.':inventory?.error||'Inventory and occupied ticket records must reconcile before availability is displayed.'};
}
export function tierSummary(tickets,payments){
  const ticketById=uniqueBy(tickets,'ticketId');
  const phases=PHASES.map(({snapshotName,...p})=>({...p,orders:0,standardOrders:0,vipOrders:0,activeAdmissions:0,admissionNetCents:0,attachedAddonNetCents:0}));
  const legacy={phase:null,name:'Historical / unclassified',priceCents:null,orders:0,standardOrders:0,vipOrders:0,activeAdmissions:0,admissionNetCents:0,attachedAddonNetCents:0};
  let unmatchedAdmissionOrders=0;
  for(const p of canonicalPayments(payments)){
    if(p.purchaseType==='addon')continue;
    const phase=PHASES.find(x=>p.ticketTier===x.phase&&p.ticketTierName===x.snapshotName&&(p.admissionGrossCents??p.admissionPriceCents)===x.priceCents);
    const row=phase?phases[phase.phase-1]:legacy;
    row.orders++;row[directVip(p)?'vipOrders':'standardOrders']++;
    const total=netPaidCents(p),admission=Math.min(total,validCents(p.admissionPriceCents??p.amountTotal)?(p.admissionPriceCents??p.amountTotal):0);
    row.admissionNetCents+=admission;row.attachedAddonNetCents+=total-admission;
    const ticket=ticketById.get(p.ticketId);
    if(ticket?.paymentId===p.paymentId&&ticket.userId===p.userId){if(ACTIVE.has(ticket.status)&&p.status==='paid'&&!reviewRequired(p))row.activeAdmissions++;}
    else unmatchedAdmissionOrders++;
  }
  return {rows:[...phases,legacy],unmatchedAdmissionOrders};
}
export function refundHistory(payment){
  const refunds=new Map();
  for(const r of payment.partialRefunds||[]){
    if(!r?.refundId)continue;
    const next={refundId:text(r.refundId,100),addonType:text(r.addonType,40),status:text(r.status,40),amountCents:validCents(r.amount)?r.amount:null,updatedAt:text(r.updatedAt,40)};
    const prev=refunds.get(r.refundId);
    if(!prev||prev.status!=='succeeded')refunds.set(r.refundId,next);
  }
  const rows=[...refunds.values()];
  // Whole-payment status is a separate summary, not another item refund.
  // When no exact provider amount was saved, never fabricate a refund amount.
  return {paymentId:text(payment.paymentId,150),type:directVip(payment)?'VIP admission':isVipUpgradePayment(payment)?'VIP upgrade':payment.purchaseType==='addon'?'Individual add-on':'Admission',
    status:text(payment.status,40),originalCents:validCents(payment.amountTotal)?payment.amountTotal:null,
    settledRefundCents:payment.status==='refunded'&&!validCents(payment.settledRefundCents)&&settledItemRefundCents(payment)!==payment.amountTotal?null:
      Math.max(settledItemRefundCents(payment),validCents(payment.settledRefundCents)?payment.settledRefundCents:0),
    refundAmountUncertain:Boolean(payment.status==='refunded'&&!validCents(payment.settledRefundCents)&&settledItemRefundCents(payment)!==payment.amountTotal||payment.status==='refund_pending'||payment.unallocatedRefund&&payment.status!=='refunded'||payment.partialRefund&&!rows.length&&!validCents(payment.settledRefundCents)),
    refundId:text(payment.refundId,100),refundItems:rows,updatedAt:text(payment.updatedAt,40)};
}
export function drinkDetails(ent,ledger,ledgerAvailable){
  if(!ent)return null;
  const valid=Boolean(ledgerAvailable&&ledger&&ledger.eventId===ent.eventId&&ledger.ticketId===ent.ticketId&&ledger.userId===ent.userId&&
    [ledger.creditsPurchased,ledger.creditsRedeemed,ledger.creditsRemaining].every(validCents)&&
    ledger.creditsPurchased===ent.creditsPurchased&&ledger.creditsRedeemed+ledger.creditsRemaining===ledger.creditsPurchased);
  return {status:text(ent.status,40),ledgerVerified:valid,creditsPurchased:valid?ledger.creditsPurchased:null,
    creditsRedeemed:valid?ledger.creditsRedeemed:null,creditsRemaining:valid?ledger.creditsRemaining:null,
    wristbandActivated:valid?Boolean(ledger.wristbandActivatedAt):null,priceCents:validCents(ent.priceCents)?ent.priceCents:null};
}
// Reconcile each payment once. Provider summaries include item refunds.
export function recordedReceipts(live){
  let grossCents=0,knownRefundCents=0,unknownRefunds=0;
  const refunds=new Map();
  for(const p of live){
    if(!validCents(p.amountTotal)||!['admission','addon'].includes(p.purchaseType))
      throw new Error('Invalid payment amount or category.');
    if(p.purchaseType==='admission'&&p.admissionPriceCents!=null&&
      (!validCents(p.admissionPriceCents)||p.admissionPriceCents>p.amountTotal))
      throw new Error('Invalid admission allocation.');
    for(const item of p.partialRefunds||[]){
      if(item.status!=='succeeded')continue;
      const owner=refunds.get(item.refundId);
      if(owner&&owner!==p.paymentId)throw new Error('Refund linked to multiple payments.');
      refunds.set(item.refundId,p.paymentId);
    }
    const items=settledItemRefundCents(p);
    const recorded=p.settledRefundCents??items;
    if(!validCents(recorded)||recorded<items||recorded>p.amountTotal)
      throw new Error('Refund totals need reconciliation.');
    if(reviewRequired(p))continue;
    grossCents+=p.amountTotal;
    if(p.status==='refunded'&&recorded!==p.amountTotal)unknownRefunds++;
    else knownRefundCents+=recorded;
    if(!validCents(grossCents)||!validCents(knownRefundCents))throw new Error('Unsafe reporting total.');
  }
  return {currency:'usd',grossCents,settledRefundCents:unknownRefunds?null:knownRefundCents,unknownRefunds};
}

// Count only current active, positively matched, live paid admissions. This is
// net active-ticket momentum by recorded payment confirmation time, not gross
// checkouts, holds, comp tickets, upgrades, refunds, or a Stripe settlement feed.
export function salesVelocityView({tickets,payments,capacity,tiers,now}){
  const unavailable=reason=>({available:false,reason});
  if(capacity?.ready!==true||tiers?.unmatchedAdmissionOrders!==0||!Number.isSafeInteger(now))return unavailable('Admission inventory or payment matching requires review.');
  const rows=tiers.rows;
  if(!Array.isArray(rows)||!rows.length||!rows.every(r=>validCents(r.activeAdmissions)))return unavailable('Verified paid count unavailable.');
  const expected=rows.reduce((n,r)=>n+r.activeAdmissions,0);
  const byTicket=uniqueBy(tickets,'ticketId'),times=[];
  for(const p of canonicalPayments(payments)){
    if(p.eventId!==AUREVA||p.purchaseType==='addon'||p.status!=='paid'||reviewRequired(p))continue;
    const t=byTicket.get(p.ticketId);
    if(!t||t.eventId!==AUREVA||t.ticketSource==='comp'||sandbox(t)||!ACTIVE.has(t.status)||!t.userId||t.userId!==p.userId||t.paymentId!==p.paymentId)continue;
    if(Math.min(netPaidCents(p),p.admissionPriceCents??p.amountTotal)<=0)return unavailable('An active admission has no verified positive receipt.');
    // paidAt is saved when the verified payment and ticket are fulfilled.
    // Never substitute checkout-created, refund-updated or ticket-edit timestamps.
    const paidAt=typeof p.paidAt==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(p.paidAt)?Date.parse(p.paidAt):NaN;
    if(!Number.isFinite(paidAt)||paidAt<0||paidAt>now)return unavailable('A verified paid admission lacks a trustworthy confirmation timestamp.');
    times.push(paidAt);
  }
  if(!validCents(expected)||times.length!==expected||expected>capacity.issued-capacity.complimentaryOccupied-capacity.sandboxOccupied)
    return unavailable('Active paid admissions do not reconcile.');
  const day=86400000,oldest=times.reduce((min,t)=>Math.min(min,t),Infinity);
  return {available:true,reason:null,total:times.length,last24h:times.filter(t=>t>now-day).length,last7d:times.filter(t=>t>now-7*day).length,
    observed24h:oldest<=now-day,observed7d:oldest<=now-7*day};
}
export function buildAurevaInsights({tickets=[],payments=[],entitlements=[],applications=[],ledgers=[],ledgerAvailable=false,inventory,offer,salesOpen=false,now=Date.now()}){
  for(const items of [tickets,payments,entitlements,applications,ledgers])if(items.some(x=>x?.eventId!==AUREVA))throw new Error('Cross-realm reporting records.');
  const ticketById=uniqueBy(tickets,'ticketId'),applicationById=uniqueBy(applications,'applicationId'),ledgerById=uniqueBy(ledgers,'ticketId');
  // An incomplete confirmed record must never disappear into a zero balance.
  for(const p of payments){
    if(!sandbox(p)&&['paid','refunded','refund_pending','refund_review','disputed'].includes(p.status)&&!isLivePayment(p))
      throw new Error('Unverified payment identity or currency.');
  }
  const live=canonicalPayments(payments);
  const receipts=recordedReceipts(live);
  const paymentsByTicket=new Map(),entsByTicket=new Map();
  const group=(map,id,r)=>{if(!id)return;if(!map.has(id))map.set(id,[]);map.get(id).push(r);};
  for(const p of live)group(paymentsByTicket,p.ticketId,p);
  for(const ent of entitlements){if(TYPE.includes(ent.addonType))group(entsByTicket,ent.ticketId,ent);}
  const roster=[];
  for(const ticket of tickets){
    const related=paymentsByTicket.get(ticket.ticketId)||[],allEnts=entsByTicket.get(ticket.ticketId)||[];
    const paidVip=related.some(p=>directVip(p)||isVipUpgradePayment(p));
    const identityConflict=!ticket.userId||allEnts.some(x=>x.userId!==ticket.userId)||related.some(p=>p.userId!==ticket.userId);
    const ent=allEnts.filter(x=>ticket.userId&&x.userId===ticket.userId);
    const both=isAurevaVipBundle(AUREVA,ent);
    if(!paidVip&&!both)continue;
    if(!related.length&&(sandbox(ticket)||ent.some(sandbox)))continue;
    const own=related.filter(p=>ticket.userId&&p.userId===ticket.userId);
    const single=vipSummary(AUREVA,[ticket],own,ent);
    const duplicates=TYPE.some(type=>ent.filter(x=>x.addonType===type).length>1);
    const protectedState=own.some(reviewRequired)||ent.some(x=>['refund_pending','disputed','refund_review'].includes(x.status))||['refund_pending','disputed'].includes(ticket.status);
    const active=single.activeVipGuests===1&&!identityConflict&&!duplicates&&!protectedState;
    const direct=own.some(directVip);
    const app=applicationById.get(ticket.applicationId);
    const matchedApp=app&&ticket.userId&&app.userId===ticket.userId?app:null;
    const drink=ent.filter(x=>x.addonType==='drink_package'),late=ent.filter(x=>x.addonType==='late_stay');
    const details=drinkDetails(drink.length===1?drink[0]:null,ledgerById.get(ticket.ticketId),ledgerAvailable);
    const knownInactive=!ACTIVE.has(ticket.status)||ent.some(x=>x.status==='refunded')||own.some(p=>p.status==='refunded');
    const state=active?'active':identityConflict||duplicates||protectedState||single.vipGuestReconciliationCount>0||!knownInactive?'review':'inactive';
    roster.push({ticketId:text(ticket.ticketId,100),guestName:text(matchedApp?.preferredName||matchedApp?.fullName,120)||'Identity unavailable',
      email:text(matchedApp?.email,254),ticketStatus:text(ticket.status,40),vipStatus:state,source:direct?'Original VIP':own.some(isVipUpgradePayment)?'VIP upgrade':'Separate benefits',
      release:text(ticket.ticketTierName,100),checkedIn:ticket.status==='checked_in',drink:details,
      lateStay:late.length===1?{status:text(late[0].status,40),departureTime:text(late[0].departureTime,40),priceCents:validCents(late[0].priceCents)?late[0].priceCents:null}:null,
      ledgerNeedsReview:Boolean(drink.length===1&&!details?.ledgerVerified),
      payments:own.map(refundHistory)});
  }
  // Retain history without falsely counting repeated active identities.
  const activeCounts=new Map();
  for(const row of roster)if(row.vipStatus==='active'){const uid=ticketById.get(row.ticketId)?.userId;activeCounts.set(uid,(activeCounts.get(uid)||0)+1);}
  for(const row of roster)if(row.vipStatus==='active'&&activeCounts.get(ticketById.get(row.ticketId)?.userId)>1)row.vipStatus='review';
  roster.sort((a,b)=>a.guestName.localeCompare(b.guestName)||a.ticketId.localeCompare(b.ticketId));
  const revenue=paymentRevenueSummary(live),vip=vipSummary(AUREVA,tickets,live,entitlements);
  const net=revenue.admissionRevenueCents+revenue.addonRevenueCents;
  if(!validCents(net)||!validCents(revenue.refundedBundleAddonsCents)||
     (receipts.settledRefundCents!==null&&receipts.grossCents-receipts.settledRefundCents!==net))
    throw new Error('Payment breakdown does not reconcile.');
  const capacity=capacityView(inventory,tickets),tiers=tierSummary(tickets,live);
  const velocity=salesVelocityView({tickets,payments:live,capacity,tiers,now});
  return {eventId:AUREVA,generatedAt:new Date(now).toISOString(),ledgerAvailable:Boolean(ledgerAvailable),salesOpen:Boolean(salesOpen),
    offer:offer?{phase:offer.phase,name:offer.name,priceCents:offer.priceCents,endsAt:offer.endsAt||null,next:offer.next||null}:null,
    capacity,velocity,
    revenue:{...revenue,...receipts,totalNetRevenueCents:net,
      reviewPayments:live.filter(reviewRequired).length,excludedSandboxPayments:payments.filter(sandbox).length},
    tiers,vip,roster,
    rosterSummary:{active:roster.filter(x=>x.vipStatus==='active').length,inactive:roster.filter(x=>x.vipStatus==='inactive').length,review:roster.filter(x=>x.vipStatus==='review').length,ledgerReview:roster.filter(x=>x.ledgerNeedsReview).length,
      unmatchedVipOrders:live.filter(p=>(directVip(p)||isVipUpgradePayment(p))&&(!ticketById.has(p.ticketId)||ticketById.get(p.ticketId).userId!==p.userId)).length}};
}
