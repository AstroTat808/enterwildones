// A deferral is not payment evidence. Only the two exact-order observations
// may be deferred; an unrelated finding, incomplete source, or rehearsal
// failure must never be turned into approval.
export const MAX_DEFERRAL_MS=7*24*60*60*1000;
export const MAX_WATCH_AGE_MS=12*60*1000;
export const DEFERRAL_CONFIRMATION='DEFER AUREVA LIVE ORDER';
export function eligibleForDeferral(report){
  return report?.eventId==='aureva-2026'&&report?.auditReady===true&&report?.inventory?.ready===true&&
    report.inventory.capacity===200&&report.inventory.issued===0&&report.inventory.held===0&&
    report.counts?.activeSandboxAdmissions===0&&report.counts?.liveStripeSessions===0&&
    report.orderVerified===false&&report.operationalEvidence===false&&report.findingCount===1&&
    report.findings?.length===1&&report.findings[0].code==='CONTROLLED_LIVE_ORDER_NOT_VERIFIED'&&
    !report.sourceFailures?.length;
}
export function validApproval(a,sha,now=Date.now()){
  const at=Date.parse(a?.approvedAt),until=Date.parse(a?.expiresAt);
  return Boolean(a?.eventId==='aureva-2026'&&a?.buildSha===sha&&/^[a-f0-9]{40}$/.test(sha||'')&&
    /^[a-f0-9-]{36}$/.test(a.id||'')&&a.policy==='first-real-order-v1'&&a.actor==='authenticated_admin'&&
    a.reason==='Owner elects not to perform a dedicated paid rehearsal.'&&Number.isFinite(at)&&at<=now&&
    Number.isFinite(until)&&until>at&&until-at<=MAX_DEFERRAL_MS);
}
export const currentApproval=(a,sha,now=Date.now())=>validApproval(a,sha,now)&&Date.parse(a.expiresAt)>now;
export function deferralSatisfies(report){
  return eligibleForDeferral(report)&&report?.deferral?.approved===true;
}
export function orderRequirementSatisfied(report){
  return report?.ready===true&&report?.orderVerified===true&&report?.operationalEvidence===true||deferralSatisfies(report);
}
export function watchAllowsSales(auth,approval,watch,now=Date.now()){
  if(!auth?.purchaseDeferralId)return true;
  if(!validApproval(approval,auth.buildSha,now)||auth.purchaseDeferralId!==approval.id)return false;
  const opened=Date.parse(auth.openedAt);
  if(!Number.isFinite(opened)||opened<Date.parse(approval.approvedAt)||opened>=Date.parse(approval.expiresAt)||opened>now)return false;
  if(watch){
    if(watch.authorizationId!==auth.operationId||watch.deferralId!==approval.id||watch.buildSha!==auth.buildSha)return false;
    const t=Date.parse(watch.checkedAt);
    if(!Number.isFinite(t)||t<opened||t>now)return false;
    if(watch.status==='verified')return /^[a-f0-9]{64}$/.test(watch.evidenceDigest||'');
    if(watch.status!=='awaiting_first_order'||now-t>=MAX_WATCH_AGE_MS)return false;
  }else if(now-opened>=MAX_WATCH_AGE_MS)return false;
  return now<Date.parse(approval.expiresAt);
}

// Validate selection against the immutable checkout snapshot; a standard
// admission need not buy add-ons. The caller verifies Stripe, identity, and
// the Neon seat independently.
export function customerBundleMatches(ticket,payment,session,entitlements){
  const selected=payment?.selectedAddons||[],amount=payment?.admissionPriceCents;
  if(!Number.isSafeInteger(amount)||amount<50||!Number.isSafeInteger(payment?.amountTotal)||ticket?.ticketPriceCents!==amount||
    session?.amount_total!==payment.amountTotal||Number(session.metadata?.expected_amount)!==payment.amountTotal||
    String(session.metadata?.expected_currency).toLowerCase()!=='usd'||String(payment.currency).toLowerCase()!=='usd'||
    !Array.isArray(selected)||!Array.isArray(entitlements)||selected.length>2||new Set(selected.map(x=>x?.addonType)).size!==selected.length||
    selected.some(x=>!x||!['drink_package','late_stay'].includes(x.addonType)||!Number.isSafeInteger(x.priceCents)||x.priceCents<50||
      (x.addonType==='drink_package'?(!Number.isSafeInteger(x.credits)||x.credits<1||x.credits>24):!x.departureTime))||
    payment.amountTotal!==amount+selected.reduce((n,x)=>n+x.priceCents,0))return false;
  return entitlements.length===selected.length&&selected.every(x=>entitlements.some(e=>e.addonType===x.addonType&&e.eventId===ticket.eventId&&e.ticketId===ticket.ticketId&&e.userId===ticket.userId&&e.paymentId===payment.paymentId&&e.status==='active'&&e.purchaseSource==='admission_bundle'&&e.priceCents===x.priceCents&&(x.addonType==='drink_package'?e.creditsPurchased===x.credits:e.departureTime===x.departureTime)));
}
