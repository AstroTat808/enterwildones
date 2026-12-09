// AUREVA commissioning policy. All functions here are deterministic and fail closed.
export const AUREVA='aureva-2026';
export const APPROVED_CAPACITY=200;
export const TEST_SESSION=/^cs_test_[A-Za-z0-9_]+$/;
export const LIVE_SESSION=/^cs_live_[A-Za-z0-9_]+$/;
export const TICKET_ID=/^WLD-AUR-TKT-[A-F0-9]{16}$/;
export const REQUIRED_WORKFLOWS=Object.freeze(['Build Check','Launch Certification','Production visual QA','Release Certification']);
export const REQUIRED_RELEASE_JOBS=Object.freeze(['Release · Build Check','Release · Production QA Gate','Release · Payment Tests','Release · Launch Readiness','Release · Security Source Audit','Release · Wallet Browser QA','Release · Production Security Smoke','Release · Hosted Browser Matrix','Release Certification']);
export const HOSTED_JOBS=Object.freeze([...['public','transactional','admin'].flatMap(x=>[x+' · chromium',...[0,1,2,3].map(n=>x+' · webkit · shard'+n)]),'staff · chromium','staff · webkit','Production HTTP + security smoke','Production QA Gate']);
export function exactCommercialTerms(pricing,inventory){
  const phases=pricing?.ticketPhases||[];
  return pricing?.ready===true&&pricing?.approved===true&&pricing?.ticketScheduleComplete===true&&phases.length===3&&
    phases.map(p=>p.priceCents).join(',')==='5500,6500,7500'&&pricing.ticketOffer?.priceCents===5500&&
    ['first light','first light release'].includes(String(pricing.ticketOffer?.name||'').trim().toLowerCase())&&
    pricing.drinkPackagePriceCents===7500&&pricing.drinkPackageCredits===6&&pricing.lateStayPriceCents===2500&&
    pricing.lateStayDepartureTime==='10:00 AM'&&inventory?.ready===true&&inventory?.capacity===APPROVED_CAPACITY;
}
export function releaseResult({sha,runs,jobs,checks}){
  const expected=/^[a-f0-9]{40}$/.test(sha||'');
  const latest=(entries,key,name)=>entries.filter(x=>x[key]===name).sort((a,b)=>Number(b.run_number||b.id||0)-Number(a.run_number||a.id||0))[0];
  const workflowRuns=REQUIRED_WORKFLOWS.map(name=>{const r=latest(runs||[],'name',name);return {name,ok:Boolean(expected&&r?.head_sha===sha&&r.event==='push'&&r.head_branch==='main'&&r.status==='completed'&&r.conclusion==='success')};});
  const jobResults=REQUIRED_RELEASE_JOBS.map(name=>{const r=latest(jobs||[],'name',name);return {name,ok:r?.status==='completed'&&r?.conclusion==='success'};});
  const hosted=HOSTED_JOBS.map(name=>{const r=latest((checks||[]).filter(x=>x.app?.slug==='github-actions'),'name',name);return {name,ok:r?.status==='completed'&&r?.conclusion==='success'&&r?.head_sha===sha};});
  return {sha,workflows:workflowRuns,releaseJobs:jobResults,hosted,ready:expected&&[...workflowRuns,...jobResults,...hosted].every(x=>x.ok===true)};
}
export function launchGateReasons({event,ready,report,release,now=Date.now()}){
  const reasons=[];
  if(event?.eventId!==AUREVA||!(Date.parse(event.startsAt)>now))reasons.push('AUREVA First Light is not eligible for launch.');
  if(event?.ticketSalesOpen===true)reasons.push('Sales are already open.');
  if(ready?.launchReady!==true||ready?.rehearsalReady!==true||ready?.archive?.healthy!==true||ready?.config?.stripeMode!=='live')reasons.push('Mandatory infrastructure, rehearsal or evidence-archive gates are incomplete.');
  if(!exactCommercialTerms(ready?.pricing,ready?.inventory))reasons.push('Approved commercial terms or First Light pricing are not verified.');
  if(report?.ready!==true||report?.orderVerified!==true)reasons.push('Cross-system commissioning evidence is incomplete.');
  if(release?.ready!==true)reasons.push('Exact deployed commit is not release certified.');
  return reasons;
}
export function sandboxEligibility({ticket,payment,invite,app,user,reservation,entitlements=[],ledger,checkins=[],otherTickets=[],otherPayments=[],liveSessions=[],journal}){
  const reasons=[];
  const id=ticket?.ticketId;
  const resumed=journal?.status==='prepared';
  const marker=journal?.reconciliationId;
  const marked=(r,status)=>resumed&&r?.status===status&&r?.sandboxReconciliationId===marker;
  if(ticket?.eventId!==AUREVA||!TICKET_ID.test(id||'')||ticket?.ticketSource!=='stripe'||!TEST_SESSION.test(ticket?.paymentId||''))reasons.push('Not an eligible AUREVA sandbox ticket.');
  if(ticket?.status!=='paid'&&!marked(ticket,'void'))reasons.push('Only an unused paid sandbox admission can be voided.');
  if(ticket?.checkedInAt||checkins.length||ledger?.wristbandActivatedAt||ledger?.wristbandCode||Number(ledger?.creditsRedeemed||0)>0)reasons.push('Admission or drink package has recorded physical use.');
  if(!payment||payment.paymentId!==ticket?.paymentId||payment.ticketId!==id||payment.purchaseType==='addon'||(payment.status!=='paid'&&!marked(payment,'void'))||payment.livemode===true||payment.stripeLivemode===true||payment.refundId||payment.refundedAt||payment.partialRefunds?.length)reasons.push('Payment evidence is missing, live, refunded, disputed or inconsistent.');
  if(!invite||invite.invitationId!==ticket?.invitationId||Number(invite.purchaseCount)!==1||(invite.status!=='fulfilled'&&!marked(invite,'revoked')))reasons.push('Invitation does not match the historical fulfillment.');
  if(!app||app.applicationId!==ticket?.applicationId||!user||user.userId!==ticket?.userId||user.status!=='active')reasons.push('Passport or application identity cannot be verified.');
  if([payment,invite,app].some(r=>!r||r.eventId!==AUREVA||r.userId!==ticket?.userId||r.applicationId!==ticket?.applicationId))reasons.push('Cross-system identity mismatch.');
  if(payment?.invitationId!==ticket?.invitationId)reasons.push('Payment invitation mismatch.');
  if(!reservation||reservation.invitation_id!==ticket?.invitationId||reservation.user_id!==ticket?.userId||reservation.session_id!==ticket?.paymentId||!(reservation.status==='issued'||resumed&&reservation.status==='released'))reasons.push('The exact Neon seat is not verified.');
  if(otherTickets.length||otherPayments.length||liveSessions.length)reasons.push('Other active tickets, payment attempts or live Stripe sessions require manual review.');
  if(entitlements.some(e=>e.eventId!==AUREVA||e.ticketId!==id||e.userId!==ticket?.userId||e.paymentId!==ticket?.paymentId||!(e.status==='active'||marked(e,'void'))||e.wristbandActivatedAt||Number(e.creditsRedeemed||0)>0))reasons.push('An add-on is separately purchased, inconsistent, or already used.');
  if(resumed&&(journal.ticketId!==id||journal.paymentId!==ticket?.paymentId||journal.invitationId!==ticket?.invitationId||journal.userId!==ticket?.userId))reasons.push('Existing reconciliation journal conflicts with current evidence.');
  return {eligible:reasons.length===0,reasons};
}
