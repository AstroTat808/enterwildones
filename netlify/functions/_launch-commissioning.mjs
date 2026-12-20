// Launch policy and read-only commissioning evidence. Never initiates a payment.
export const OPTIONAL_REHEARSALS = Object.freeze(['wallet-install','google-wallet-install']);
// AUREVA insurance is managed by the owner through an outside party. Preserve
// historical evidence, but do not require an internal insurance sign-off.
export function optionalRehearsal(id,eventId){return OPTIONAL_REHEARSALS.includes(id)||(eventId==='aureva-2026'&&id==='insurance-confirmed');}
export function legalSafetyRehearsals(eventId){
  return ['waiver-legal-approval','insurance-confirmed','site-safety-inspection','safety-briefing','late-stay-verify','waiver-archive-restore'].filter(id=>!optionalRehearsal(id,eventId));
}
export function summarizeRehearsal(items,eventId){
  const required=items.filter(item=>!optionalRehearsal(item.id,eventId));
  const passed=required.filter(item=>item.status==='passed').length;
  const failed=required.filter(item=>item.status==='failed').length;
  const pending=required.length-passed-failed;
  return {passed,failed,pending,required:required.length,optional:items.length-required.length,
    percent:required.length?Math.round(passed/required.length*100):0,ready:required.length>0&&failed===0&&pending===0};
}
export const AUREVA_COMMISSIONING_ORDER=Object.freeze({admissionCents:5500,drinkCents:7500,lateStayCents:2500,credits:6,totalCents:15500,departureTime:'10:00 AM'});
// Accept the canonical configured tier label and its original short display alias.
const firstLightName=value=>['first light','first light release'].includes(String(value||'').trim().toLowerCase());
export function commissioningPlan(event,pricing,inventory,allowlistCount){
  const expected=AUREVA_COMMISSIONING_ORDER;
  const exact=event.eventId==='aureva-2026'&&pricing.ticketPriceCents===expected.admissionCents&&
    firstLightName(pricing.ticketOffer?.name)&&
    pricing.drinkPackagePriceCents===expected.drinkCents&&pricing.lateStayPriceCents===expected.lateStayCents&&
    pricing.drinkPackageCredits===expected.credits&&pricing.lateStayDepartureTime===expected.departureTime;
  return {applicable:event.eventId==='aureva-2026',expected,exactPricing:exact,
    allowlistCount,publicSalesOpen:Boolean(event.ticketSalesOpen),inventoryReady:inventory?.ready===true,
    checkoutReady:exact&&allowlistCount>0&&inventory?.ready===true&&!event.ticketSalesOpen};
}
export function commissioningOrderEvidence({ticket,payment,invitation,drink,late,ledger,waiver}){
  const e=AUREVA_COMMISSIONING_ORDER;
  const same=(r)=>Boolean(r&&r.eventId===ticket.eventId&&r.ticketId===ticket.ticketId&&r.userId===ticket.userId);
  const linked=Boolean(payment&&payment.eventId===ticket.eventId&&payment.userId===ticket.userId&&
    payment.ticketId===ticket.ticketId&&payment.paymentId===ticket.paymentId&&payment.invitationId===ticket.invitationId&&
    payment.applicationId===ticket.applicationId&&invitation?.invitationId===ticket.invitationId&&
    invitation?.eventId===ticket.eventId&&invitation?.userId===ticket.userId&&invitation?.applicationId===ticket.applicationId&&
    invitation?.status==='fulfilled'&&Number(invitation.purchaseCount)===1&&ticket.ticketSource==='stripe');
  const selected=Array.isArray(payment?.selectedAddons)?payment.selectedAddons:[];
  const d=selected.find(x=>x.addonType==='drink_package'),l=selected.find(x=>x.addonType==='late_stay');
  const exactOrder=linked&&Number(payment.admissionPriceCents)===e.admissionCents&&
    Number(payment.amountTotal)===e.totalCents&&String(payment.currency).toLowerCase()==='usd'&&
    firstLightName(ticket.ticketTierName)&&Number(ticket.ticketPriceCents)===e.admissionCents&&
    selected.length===2&&d?.priceCents===e.drinkCents&&d?.credits===e.credits&&
    l?.priceCents===e.lateStayCents&&l?.departureTime===e.departureTime;
  const paid=exactOrder&&payment.status==='paid'&&payment.paymentStatus==='paid'&&['paid','checked_in'].includes(ticket.status);
  const drinkActive=paid&&same(drink)&&drink.paymentId===ticket.paymentId&&drink.purchaseSource==='admission_bundle'&&drink.status==='active'&&drink.priceCents===e.drinkCents&&drink.creditsPurchased===e.credits;
  const lateActive=paid&&same(late)&&late.paymentId===ticket.paymentId&&late.purchaseSource==='admission_bundle'&&late.status==='active'&&late.priceCents===e.lateStayCents&&late.departureTime===e.departureTime;
  const ledgerValid=Boolean(same(ledger)&&ledger.creditsPurchased===e.credits&&Number.isInteger(ledger.creditsRedeemed)&&
    Number.isInteger(ledger.creditsRemaining)&&ledger.creditsRedeemed>=0&&ledger.creditsRemaining>=0&&ledger.creditsRedeemed+ledger.creditsRemaining===e.credits);
  return {ticketId:ticket.ticketId,ticketStatus:ticket.status,exactOrder:Boolean(exactOrder),paidRecorded:Boolean(paid),
    drinkActive:Boolean(drinkActive),lateActive:Boolean(lateActive),participantVerified:Boolean(waiver?.baseSigned),
    lateWaiverVerified:Boolean(waiver?.lateRequired&&waiver?.lateSigned),admissionEligible:Boolean(paid&&waiver?.ready),
    checkedIn:Boolean(paid&&ticket.status==='checked_in'&&ticket.checkedInAt),ledgerVerified:ledgerValid,
    wristbandActivated:Boolean(drinkActive&&ledgerValid&&ledger.wristbandCode&&ledger.wristbandActivatedAt),
    creditsRemaining:ledgerValid?ledger.creditsRemaining:null,creditsRedeemed:ledgerValid?ledger.creditsRedeemed:null,
    note:'Read-only application evidence; independently confirm Stripe settlement, inbox delivery, physical scans, duplicate rejection and refund behavior in the rehearsal.'};
}
