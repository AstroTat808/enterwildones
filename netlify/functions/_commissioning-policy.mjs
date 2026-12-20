import {exceptionMatches,salesExceptionCandidate} from './_sales-exception-policy.mjs';
import {deferralSatisfies,orderRequirementSatisfied} from './_purchase-deferral-policy.mjs';
// AUREVA commissioning policy. All functions here are deterministic and fail closed.
export const AUREVA='aureva-2026';
export const APPROVED_CAPACITY=200;
export const TEST_SESSION=/^cs_test_[A-Za-z0-9_]+$/;
export const LIVE_SESSION=/^cs_live_[A-Za-z0-9_]+$/;
export const TICKET_ID=/^WLD-AUR-TKT-[A-F0-9]{16}$/;
export const REQUIRED_WORKFLOWS=Object.freeze(['Build Check','Launch Certification','Production visual QA','Release Certification']);
export const REQUIRED_RELEASE_JOBS=Object.freeze(['Release · Build Check','Release · Admin Interface QA','Release · Production QA Gate','Release · Payment Tests','Release · Launch Readiness','Release · Security Source Audit','Release · Wallet Browser QA','Release · Production Security Smoke','Release · Hosted Browser Matrix','Release Certification']);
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
export function launchGateReasons({event,ready,report,release,runbook,salesException,now=Date.now()}){
  const reasons=[];
  if(event?.eventId!==AUREVA||!(Date.parse(event.startsAt)>now))reasons.push('AUREVA First Light is not eligible for launch.');
  if(event?.ticketSalesOpen===true)reasons.push('Sales are already open.');
  const validException=salesExceptionCandidate({event,ready,runbook,release,orderSatisfied:orderRequirementSatisfied(report),commercialTerms:exactCommercialTerms(ready?.pricing,ready?.inventory),now})&&exceptionMatches(salesException,{sha:release?.sha,runbook,event,now});
  if((!validException&&(ready?.launchReady!==true||ready?.rehearsalReady!==true))||ready?.archive?.healthy!==true||ready?.config?.stripeMode!=='live')reasons.push('Mandatory infrastructure, rehearsal or evidence-archive gates are incomplete.');
  if(!exactCommercialTerms(ready?.pricing,ready?.inventory))reasons.push('Approved commercial terms or First Light pricing are not verified.');
  if(!orderRequirementSatisfied(report))reasons.push('Cross-system commissioning evidence is incomplete.');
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

/** Read-only operator presentation of authoritative checks; never grants sales authorization. */
export function operationFirstLightGates({event,ready,runbook,report,release,archive,salesException,now=Date.now()}){
  const rows=[];
  const add=(id,label,ok,detail,href='/admin/launch',optional=false,status)=>rows.push({id,label,required:!optional,status:status||(ok?'passed':optional?'optional':'blocked'),detail,href});
  const configLabels={database:'Database configuration',admin:'Admin authentication configuration',passport:'Passport authentication configuration',inviteAccess:'Invitation signing',stripe:'Stripe configuration',turnstile:'Turnstile configuration',email:'Transactional email configuration',ticketSigning:'Ticket signing',gate:'Gate credentials',bar:'Bar credentials',venue:'Private venue configuration',inventory:'Capacity reconciliation'};
  const configLinks={admin:'/admin',passport:'/admin/passport-identity',email:'/admin/email',gate:'/check-in',bar:'/bar'};
  const failedSources=Array.isArray(report?.sourceFailures)&&report.sourceFailures.length?report.sourceFailures.join(' · '):null;
  for(const [id,label] of Object.entries(configLabels))add('config-'+id,label,ready?.config?.[id]===true,ready?.config?.[id]===true?'Required configuration/readiness check passed. Operational verification is tracked separately.':id==='inventory'&&failedSources?'Cross-system capacity evidence incomplete: '+failedSources+(report.inventory?.commissioned===true?' · Neon reports '+report.inventory.capacity+' commissioned, '+report.inventory.issued+' issued, '+report.inventory.held+' held. Counts are diagnostic only.':''):'Missing configuration or reconciliation evidence.',configLinks[id]||'/admin/launch');
  add('stripe-live','Stripe live mode',ready?.config?.stripeMode==='live','Production Stripe must be in live mode.');
  add('terms','Exact commercial terms',exactCommercialTerms(ready?.pricing,ready?.inventory),'Verify approved $55/$65/$75 tiers, $75 for six credits, $25 late stay, 10 AM departure and 200 admissions.');
  add('archive','Evidence archive recovery',archive?.healthy===true,archive?.healthy?'Configured recovery verification is current.':'Run and verify the protected archive recovery drill.');
  add('historical','Historical reconciliation',report?.auditReady===true&&report?.counts?.activeSandboxAdmissions===0,'Resolve every historical exception, including active sandbox rehearsal admissions.');
  const deferred=deferralSatisfies(report);
  add('order','Controlled $155 live order',report?.orderVerified===true,deferred?'Owner-approved deferral; real payment not yet verified. First real admission will be reconciled.':'Verify one exact settled production order and fulfillment, or record an explicit owner deferral.', '/admin/launch',false,deferred?'deferred':undefined);
  add('operational','Live order operational evidence',report?.operationalEvidence===true,deferred?'Dedicated live rehearsal deferred; separate manual requirements remain mandatory for event admission.':'Verify both waivers, gate, wristband and all six drink redemptions.','/admin/rehearsal',false,deferred?'deferred':undefined);
  add('cross-system','Cross-system report',report?.ready===true,failedSources?'Unavailable evidence sources: '+failedSources:deferred?'Only the explicitly deferred order is missing; no other cross-system findings.':'Resolve Stripe, Neon, Passport, invitation, ticket and entitlement findings.','/admin/launch',false,deferred?'deferred':undefined);
  add('release','Exact deployed release',release?.ready===true,release?.reason||'Every mandatory workflow and hosted check must certify the published SHA.');
  for(const [group,checks] of [['workflow',release?.workflows],['release-job',release?.releaseJobs],['hosted',release?.hosted]])for(const [index,c] of (checks||[]).entries())add(group+'-'+index,String(c.name||group),c.ok===true,c.ok===true?'Exact-SHA check passed.':'Exact-SHA check missing or failed.');
  const scoped=exceptionMatches(salesException,{sha:release?.sha,runbook,event,now});
  for(const item of runbook?.items||[]){
    const deferredForSales=scoped&&item.status==='pending'&&salesException.gateIds.includes(item.id);
    add('manual-'+item.id,item.label,item.status==='passed',item.detail+(deferredForSales?' Pending evidence; owner-deferred for SALES ONLY. Not cleared for event admission.':''),'/admin/rehearsal',item.optional===true,item.status==='passed'?'passed':item.optional?'optional':item.status==='failed'?'failed':deferredForSales?'deferred':'pending');
  }
  add('rehearsal','Mandatory rehearsal complete',runbook?.ready===true,scoped?'Sales-only exception; rehearsal NOT certified. Every required item still needs evidence before admission.':'Every required manual rehearsal needs recorded evidence.','/admin/rehearsal',false,scoped?'deferred':undefined);
  add('window','AUREVA launch window',event?.eventId===AUREVA&&Date.parse(event.startsAt)>now,'AUREVA event must be in the future.');
  return rows;
}

/** Separate archive-only review for a used, allowlisted sandbox rehearsal. */
export function usedRehearsalEligibility({ticket,payment,invite,app,user,reservation,entitlements=[],ledger,checkins=[],otherTickets=[],otherPayments=[],liveSessions=[],journal,completion,identityVerified,allowlisted,inventory}){
  const reasons=[];
  const tid=ticket?.ticketId,uid=ticket?.userId,pid=ticket?.paymentId;
  const same=x=>x?.eventId===AUREVA&&x?.ticketId===tid&&x?.userId===uid;
  if(ticket?.eventId!==AUREVA||!TICKET_ID.test(tid||'')||ticket?.ticketSource!=='stripe'||!TEST_SESSION.test(pid||'')||!['paid','checked_in'].includes(ticket?.status))reasons.push('Exact active AUREVA sandbox admission required.');
  if(!identityVerified||!allowlisted||user?.status!=='active'||user?.userId!==uid||!uid||!ticket?.applicationId||!ticket?.invitationId)reasons.push('Verified allowlisted rehearsal identity required.');
  if(!same(payment)||payment?.paymentId!==pid||payment?.status!=='paid'||payment?.purchaseType==='addon'||payment?.livemode===true||payment?.stripeLivemode===true||payment?.refundId||payment?.refundedAt||payment?.partialRefunds?.length)reasons.push('Consistent sandbox payment evidence required.');
  if([payment,invite,app].some(x=>x?.eventId!==AUREVA||x?.userId!==uid||x?.applicationId!==ticket?.applicationId)||invite?.invitationId!==ticket?.invitationId||payment?.invitationId!==ticket?.invitationId||invite?.status!=='fulfilled'||Number(invite?.purchaseCount)!==1)reasons.push('Application, invitation and payment identities must agree.');
  if(reservation?.event_id!==AUREVA||reservation?.invitation_id!==ticket?.invitationId||reservation?.user_id!==uid||reservation?.session_id!==pid||reservation?.status!=='issued'||inventory?.commissioned!==true||inventory?.capacity!==APPROVED_CAPACITY||inventory?.held!==0)reasons.push('Exact commissioned and retained Neon reservation required; no holds.');
  if(!same(ledger)||!Number.isSafeInteger(ledger?.creditsPurchased)||ledger.creditsPurchased<1||!Number.isSafeInteger(ledger?.creditsRedeemed)||ledger.creditsRedeemed<1||ledger.creditsRedeemed>ledger.creditsPurchased||ledger.creditsRemaining!==ledger.creditsPurchased-ledger.creditsRedeemed||!ledger.wristbandCode||!Number.isFinite(Date.parse(ledger.wristbandActivatedAt)))reasons.push('Verified used drink ledger and activated wristband required.');
  const drink=entitlements.find(e=>e.addonType==='drink_package');
  if(!drink||drink.creditsPurchased!==ledger?.creditsPurchased||new Set(entitlements.map(e=>e.addonType)).size!==entitlements.length||entitlements.some(e=>!same(e)||e.paymentId!==pid||e.status!=='active'||!['drink_package','late_stay'].includes(e.addonType)))reasons.push('Consistent bundled entitlements required.');
  if(checkins.some(c=>c.eventId!==AUREVA||c.ticketId!==tid||c.userId!==uid))reasons.push('Check-in evidence identity mismatch.');
  if(otherTickets.length||otherPayments.length||liveSessions.length||journal||completion)reasons.push('Conflicting admission, payment, live session or prior void journal requires separate review.');
  return {eligible:reasons.length===0,reasons};
}
