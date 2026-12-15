// Prelaunch retirement of one explicitly owner-confirmed historical sandbox
// admission. Not a refund, deletion, live-checkout allowlist change or waiver
// of the mandatory live commissioning rehearsal.
import {createHash} from 'node:crypto';
import {AUREVA,APPROVED_CAPACITY,TEST_SESSION,TICKET_ID} from './_commissioning-policy.mjs';
import {STORES,eventKey} from './_stores.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=v=>hash(stable(v));
const KIND='used_sandbox_retirement';
const TYPES=['drink_package','late_stay'];
const ACTIVE=['paid','checked_in','disputed','refund_pending'];
const TERMINAL=['expired','refunded','duplicate_refunded','void','checkout_rejected','cancelled','canceled'];
const PENDING=['checkout_created','checkout_preparing'];
const cents=v=>Number.isSafeInteger(v)&&v>0;
function contentDigest(r){
  const copy={...r};
  for(const k of ['status','originalSandboxStatus','sandboxReconciliationId','sandboxReconciledAt','updatedAt','revokedAt'])delete copy[k];
  return digest(copy);
}
const describe=({store,key,record,next})=>({store,key,next,beforeStatus:record.status,beforeHash:digest(record),contentHash:contentDigest(record)});
const targetId=x=>x.store+'\n'+x.key;
const isSandbox=p=>Boolean(p&&TEST_SESSION.test(p.paymentId||'')&&p.livemode!==true&&p.stripeLivemode!==true);
export function usedSandboxRetirementPlan({ticket,payment,invite,app,user,identityVerified,reservation,inventory,entitlements=[],ledger,checkins=[],payments=[],aliases=[],otherTickets=[],liveSessions=[],journal,completion}){
  const reasons=[],targets=[];
  const tid=ticket?.ticketId,uid=ticket?.userId,iid=ticket?.invitationId,aid=ticket?.applicationId,pid=ticket?.paymentId;
  if(!TICKET_ID.test(tid||'')||!uid||!iid||!aid||ticket?.eventId!==AUREVA||ticket?.ticketSource!=='stripe'||!TEST_SESSION.test(pid||''))return {eligible:false,reasons:['Exact AUREVA sandbox admission required.'],targets:[],fingerprint:null};
  const resumed=journal?.kind===KIND&&journal.status==='prepared';
  const marker=resumed?journal.reconciliationId:null;
  const marked=(r,next)=>Boolean(marker&&r?.sandboxReconciliationId===marker&&r.status===next);
  const original=(r,next)=>marked(r,next)?r.originalSandboxStatus:r?.status;
  const target=(store,key,record,next)=>{if(record)targets.push({store,key,record,next});};
  const same=r=>r?.eventId===AUREVA&&r?.ticketId===tid&&r?.userId===uid;
  if(completion)reasons.push('Retirement already completed.');
  if(journal&&!resumed)reasons.push('A different reconciliation journal exists.');
  if(!identityVerified||user?.userId!==uid||user?.status!=='active'||app?.eventId!==AUREVA||app?.userId!==uid||app?.applicationId!==aid)reasons.push('Verify the original Passport and application identity.');
  if(!['paid','checked_in'].includes(original(ticket,'void'))||ticket.sandboxReconciliationId&&!marked(ticket,'void'))reasons.push('Original ticket state is not an active sandbox rehearsal.');
  if(!same(payment)||!isSandbox(payment)||payment.paymentId!==pid||payment.purchaseType==='addon'||payment.invitationId!==iid||payment.applicationId!==aid||original(payment,'void')!=='paid'||payment.refundId||payment.refundedAt||payment.partialRefunds?.length)reasons.push('Original paid sandbox admission record does not reconcile.');
  if(invite?.eventId!==AUREVA||invite?.userId!==uid||invite?.applicationId!==aid||invite?.invitationId!==iid||original(invite,'revoked')!=='fulfilled'||Number(invite?.purchaseCount)!==1)reasons.push('Original invitation does not reconcile.');
  if(reservation?.event_id!==AUREVA||reservation?.invitation_id!==iid||reservation?.user_id!==uid||reservation?.session_id!==pid||!(reservation.status==='issued'||resumed&&reservation.status==='released')||inventory?.ready!==true||inventory?.commissioned!==true||inventory?.capacity!==APPROVED_CAPACITY||inventory?.held!==0)reasons.push('Exact commissioned reservation and zero checkout holds required.');
  if(otherTickets.length||liveSessions.length)reasons.push('Another active ticket or related live Stripe session exists.');
  if(checkins.some(r=>!same(r)))reasons.push('Check-in evidence identity mismatch.');
  const used=Boolean(ticket.checkedInAt||checkins.length||ledger?.wristbandActivatedAt||Number(ledger?.creditsRedeemed||0)>0);
  if(!used||original(ticket,'void')==='checked_in'&&!Number.isFinite(Date.parse(ticket.checkedInAt)))reasons.push('Recorded physical rehearsal evidence required.');
  const relatedIds=new Set([pid,...entitlements.map(e=>e.paymentId)]);
  const related=payments.filter(p=>relatedIds.has(p.paymentId)||p.ticketId===tid||p.invitationId===iid);
  const byId=new Map(related.map(p=>[p.paymentId,p]));
  if(byId.size!==related.length||byId.get(pid)!==payment)reasons.push('Canonical payment records are incomplete or duplicated.');
  if(payments.some(p=>p.userId===uid&&p.eventId===AUREVA&&/^cs_live_/.test(p.paymentId||'')))reasons.push('Related identity has a live payment record; separate review required.');
  if(entitlements.length>2||new Set(entitlements.map(e=>e.addonType)).size!==entitlements.length)reasons.push('Duplicate or unknown add-on records.');
  for(const e of entitlements){
    const p=byId.get(e.paymentId),state=original(e,'void'),pstate=original(p,'void');
    if(!same(e)||!TYPES.includes(e.addonType)||!isSandbox(p)||!same(p)||!['active','refunded','void'].includes(state)||e.sandboxReconciliationId&&!marked(e,'void')){reasons.push('Add-on identity or historical status does not reconcile.');continue;}
    if(state!=='active'){if(!TERMINAL.includes(pstate)&&p.paymentId!==pid)reasons.push('Inactive add-on payment requires review.');continue;}
    if(pstate!=='paid'||!cents(e.priceCents)){reasons.push('Active add-on does not match a paid sandbox record.');continue;}
    const item=p.paymentId===pid?p.selectedAddons?.find(x=>x.addonType===e.addonType):p.purchaseType==='addon'&&p.addonType===e.addonType?{priceCents:p.amountTotal,credits:p.credits,departureTime:p.departureTime}:null;
    if(!item||item.priceCents!==e.priceCents||(e.addonType==='drink_package'?item.credits!==e.creditsPurchased:item.departureTime!==e.departureTime))reasons.push('Original add-on price or benefit snapshot does not reconcile.');
    target(STORES.entitlements,eventKey(AUREVA,tid+'/'+e.addonType),e,'void');
  }
  const drink=entitlements.find(e=>e.addonType==='drink_package'&&original(e,'void')==='active');
  if(ledger){
    if(!same(ledger)||!drink||ledger.creditsPurchased!==drink.creditsPurchased||!Number.isSafeInteger(ledger.creditsRedeemed)||ledger.creditsRedeemed<0||ledger.creditsRedeemed>ledger.creditsPurchased||ledger.creditsRemaining!==ledger.creditsPurchased-ledger.creditsRedeemed||ledger.creditsRedeemed>0&&(!ledger.wristbandCode||!Number.isFinite(Date.parse(ledger.wristbandActivatedAt))))reasons.push('Drink ledger does not reconcile; preserve it and review.');
  }else if(drink)reasons.push('Drink ledger evidence is missing.');
  target(STORES.tickets,eventKey(AUREVA,tid),ticket,'void');
  target(STORES.invitations,eventKey(AUREVA,iid),invite,'revoked');
  for(const p of related){
    const state=original(p,'void');
    if(!isSandbox(p)||p.eventId!==AUREVA||p.userId!==uid||p.ticketId&&p.ticketId!==tid||p.invitationId&&p.invitationId!==iid||p.applicationId&&p.applicationId!==aid||p.sandboxReconciliationId&&!marked(p,'void')||!['paid',...PENDING,...TERMINAL].includes(state)){reasons.push('Associated payment is live, ambiguous, disputed or inconsistent.');continue;}
    if(state==='paid'&&p.paymentId!==pid&&!(p.purchaseType==='addon'&&entitlements.some(e=>original(e,'void')==='active'&&e.paymentId===p.paymentId&&e.addonType===p.addonType))){reasons.push('Additional paid sandbox record is not linked to an exact active add-on.');continue;}
    if(state==='paid'||PENDING.includes(state))target(STORES.payments,eventKey(AUREVA,p.paymentId),p,'void');
  }
  for(const a of aliases){
    const admissionKey=eventKey(AUREVA,'checkout-latest/'+iid),addonPrefix=eventKey(AUREVA,'addon-latest/'+tid+'/');
    if(a.key!==admissionKey&&!a.key.startsWith(addonPrefix)&&!byId.has(a.record?.paymentId))continue;
    const p=byId.get(a.record?.paymentId),r=a.record;
    const expected=p?.purchaseType==='addon'?addonPrefix+p.addonType:admissionKey;
    if(!p||!isSandbox(r)||r.eventId!==AUREVA||r.userId!==uid||a.key!==expected||r.ticketId&&r.ticketId!==tid||r.invitationId&&r.invitationId!==iid||r.sandboxReconciliationId&&!marked(r,'void')||!['paid',...PENDING,...TERMINAL].includes(original(r,'void'))){reasons.push('Latest checkout pointer is inconsistent or outside this sandbox scope.');continue;}
    if(original(r,'void')!=='void')target(STORES.payments,a.key,r,'void');
  }
  // Ticket first: deny QR, bar and add-on access before any seat release.
  targets.sort((a,b)=>(a.store===STORES.tickets?-1:b.store===STORES.tickets?1:a.store.localeCompare(b.store)||a.key.localeCompare(b.key)));
  const descriptions=targets.map(describe);
  const immutable={eventId:AUREVA,ticketId:tid,paymentId:pid,invitationId:iid,userId:uid,ledgerHash:digest(ledger||null),checkinsHash:digest(checkins.map(digest).sort()),reservationIdentity:{event_id:reservation?.event_id,invitation_id:reservation?.invitation_id,user_id:reservation?.user_id,session_id:reservation?.session_id},paymentEvidence:related.map(p=>({id:p.paymentId,hash:contentDigest(p)})).sort((a,b)=>a.id.localeCompare(b.id)),entitlementEvidence:entitlements.map(e=>({type:e.addonType,hash:contentDigest(e)})).sort((a,b)=>a.type.localeCompare(b.type))};
  if(new Set(descriptions.map(targetId)).size!==descriptions.length)reasons.push('Duplicate retirement targets.');
  if(resumed){
    const evidence=journal.evidence,originals=evidence?.records;
    if(journal.ticketId!==tid||journal.paymentId!==pid||journal.invitationId!==iid||journal.userId!==uid||!evidence||digest(evidence.immutable)!==digest(immutable)||!Array.isArray(originals)||originals.length!==targets.length)reasons.push('Prepared retirement evidence no longer matches.');
    else for(const t of targets){
      const before=originals.find(x=>targetId(x)===targetId(t));
      if(!before||before.next!==t.next||(marked(t.record,t.next)?before.beforeStatus!==t.record.originalSandboxStatus||before.contentHash!==contentDigest(t.record):before.beforeHash!==digest(t.record)))reasons.push('A prepared retirement record changed unexpectedly.');
    }
  }
  const allRetired=targets.length>0&&targets.every(t=>marked(t.record,t.next));
  if(reservation?.status==='released'&&!allRetired)reasons.push('Reservation released before record retirement was verified.');
  const evidence=resumed?journal.evidence:{schema:1,kind:KIND,immutable,records:descriptions,originalReservationStatus:reservation?.status,creditsRedeemed:ledger?.creditsRedeemed??null,creditsRemaining:ledger?.creditsRemaining??null,checkinCount:checkins.length};
  return {eligible:reasons.length===0,reasons,targets,evidence,resumed,allRetired,fingerprint:digest({immutable,descriptions,reservationStatus:reservation?.status,journal:journal||null,completion:completion||null}),paymentCount:related.length,creditsRedeemed:ledger?.creditsRedeemed??null};
}
export const USED_RETIREMENT_KIND=KIND;
