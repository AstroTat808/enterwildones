import {customerBundleMatches} from './_purchase-deferral-policy.mjs';
import { appendLaunchHistory } from './_launch-history.mjs';
import { archiveEvidence, verifyEvidence } from './_worm-archive.mjs';
// Production-only read-only evidence collection and guarded sandbox void workflow.
import { Pool } from '@neondatabase/serverless';
import { CommissioningSourceError,completeCommissioningSources,incompleteCommissioningReport } from './_commissioning-evidence.mjs';
import { createHash } from 'node:crypto';
import { env } from './_env.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,eventKey,emailIndexKey,normalizedEmail } from './_stores.mjs';
import { admissionCapacity,releaseAdmission } from './_admission-inventory.mjs';
import { historicalBlobKeys,auditHistoricalAdmission } from './_historical-ticket-audit.mjs';
import { stripeGet,stripeMode } from './_stripe.mjs';
import { getDrinkLedger } from './_drink-ledger.mjs';
import { waiverGate } from './_waiver-evidence.mjs';
import { commissioningCheckoutAllowed } from './_checkout-access.mjs';
import { commissioningOrderEvidence } from './_launch-commissioning.mjs';
import { writeAudit } from './_audit.mjs';
import { AUREVA,TEST_SESSION,LIVE_SESSION,TICKET_ID,sandboxEligibility,usedRehearsalEligibility } from './_commissioning-policy.mjs';
import {usedSandboxRetirementPlan,USED_RETIREMENT_KIND} from './_used-sandbox-retirement.mjs';
const JOURNAL='wildones-sandbox-reconciliation';
const USED_REHEARSAL='wildones-used-rehearsal-evidence';
const ACTIVE=new Set(['paid','checked_in','disputed','refund_pending']);
const read=(store,key)=>blobStore(store).get(key,{type:'json',consistency:'strong'});
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const assertProduction=()=>{if(globalThis.Netlify?.context?.deploy?.context!=='production')throw Error('Published production required.');};
const journalKey=(type,ticketId)=>eventKey(AUREVA,type+'/'+ticketId);
const select=(rows,k,id)=>rows.find(x=>x[k]===id)||null;
async function all(name){
  const store=blobStore(name),keys=await historicalBlobKeys(store,AUREVA);
  if(keys.length>5000)throw Error('Evidence listing exceeds the supported verification limit.');
  const rows=[];
  for(let i=0;i<keys.length;i+=8){
    const group=await Promise.all(keys.slice(i,i+8).map(async key=>{
      const record=await store.get(key,{type:'json',consistency:'strong'});
      if(!record||record.eventId!==AUREVA)throw Error('Incomplete or wrong-realm evidence.');
      return {key,record};
    }));
    rows.push(...group);
  }
  return rows;
}
async function readInventory(){
  const configured=admissionCapacity(AUREVA);
  const url=env('DATABASE_URL');
  if(!url)throw Error('Production database not configured.');
  const pool=new Pool({connectionString:url,connectionTimeoutMillis:5000});
  let client;
  try{
    client=await pool.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const capacity=await client.query('SELECT capacity,commissioned FROM wildones_event_capacity WHERE event_id=$1',[AUREVA]);
    const reservations=await client.query('SELECT event_id,invitation_id,user_id,session_id,status FROM wildones_admission_reservations WHERE event_id=$1 ORDER BY invitation_id',[AUREVA]);
    await client.query('COMMIT');
    const row=capacity.rows[0],held=reservations.rows.filter(x=>x.status==='held').length,issued=reservations.rows.filter(x=>x.status==='issued').length;
    const count=row?Number(row.capacity):null;
    return {reservations:reservations.rows,inventory:{configured:Boolean(configured),initialized:Boolean(row),commissioned:row?.commissioned===true,capacity:count,held,issued,remaining:count===null?null:count-held-issued,ready:Boolean(row&&row.commissioned===true&&count===configured&&held+issued<=count)}};
  }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});throw e;}
  finally{client?.release();await pool.end();}
}
async function liveStripeSessions(){
  if(stripeMode()!=='live')throw Error('Production Stripe key is not live.');
  const account=await stripeGet('account');
  // This is the live Wild Ones LLC account confirmed during production commissioning.
  if(account.id!=='acct_1UcyF6QbcNZEYiMA')throw Error('Production Stripe account does not match Wild Ones LLC.');
  let cursor='',all=[];
  for(let i=0;i<10;i++){
    const q=new URLSearchParams({limit:'100'});
    q.append('expand[]','data.payment_intent.latest_charge');
    if(cursor)q.set('starting_after',cursor);
    const page=await stripeGet('checkout/sessions?'+q.toString());
    if(!Array.isArray(page.data)||typeof page.has_more!=='boolean')throw Error('Incomplete Stripe session listing.');
    if(page.data.some(s=>s.livemode!==true||!LIVE_SESSION.test(s.id||'')))throw Error('Stripe returned a non-live session.');
    all.push(...page.data);
    if(!page.has_more){
      if(new Set(all.map(s=>s.id)).size!==all.length)throw Error('Duplicate Stripe sessions returned.');
      return all.filter(s=>s.metadata?.event_id===AUREVA);
    }
    const next=page.data.at(-1)?.id;
    if(!next||next===cursor)throw Error('Stripe pagination could not be verified.');
    cursor=next;
  }
  throw Error('Stripe listing exceeds the supported verification limit.');
}
async function collect(){
  assertProduction();
  const {tickets,payments,invitations,applications,entitlements,checkins,journals,neon,stripe}=await completeCommissioningSources({
    tickets:()=>all(STORES.tickets),payments:()=>all(STORES.payments),invitations:()=>all(STORES.invitations),
    applications:()=>all(STORES.applications),entitlements:()=>all(STORES.entitlements),checkins:()=>all(STORES.checkins),
    journals:()=>all(JOURNAL),neon:readInventory,stripe:liveStripeSessions
  });
  const records=rows=>rows.map(x=>x.record);
  const canonicalPayments=payments.filter(x=>x.record.paymentId&&x.key===eventKey(AUREVA,x.record.paymentId));
  const aliases=payments.filter(x=>!canonicalPayments.includes(x));
  if(aliases.some(x=>!x.key.startsWith(AUREVA+'/checkout-latest/')&&!x.key.startsWith(AUREVA+'/addon-latest/')))throw new CommissioningSourceError(['SOURCE_PAYMENT_RECORD_KEYS_INVALID'],neon.inventory);
  return {tickets:records(tickets),payments:records(canonicalPayments),aliases,invites:records(invitations),apps:records(applications),entitlements:records(entitlements),checkins:records(checkins),journals:records(journals),...neon,stripe};
}
async function passportIdentity(ticket,app){
  const user=await read(STORES.users,ticket.userId);
  if(!user||user.status!=='active'||user.userId!==ticket.userId||!app||app.userId!==ticket.userId||
    !user.email||normalizedEmail(user.email)!==normalizedEmail(app.email))return {user,verified:false};
  const idx=await read(STORES.userIndexes,emailIndexKey(user.email));
  return {user,verified:idx?.userId===ticket.userId};
}
const samePayment=(p,s)=>Boolean(p&&s&&p.paymentId===s.id&&p.eventId===AUREVA&&p.userId===s.metadata?.user_id&&
  (p.purchaseType==='addon'?s.metadata?.purchase_type==='addon'&&p.ticketId===s.metadata?.ticket_id&&p.addonType===s.metadata?.addon_type:s.metadata?.purchase_type==='admission'&&p.invitationId===s.metadata?.invitation_id&&p.applicationId===s.metadata?.application_id)&&
  Number(p.amountTotal)===s.amount_total&&String(p.currency).toLowerCase()===String(s.currency).toLowerCase());
async function paidState(p,s,entitlements){
  if(!samePayment(p,s)||p.stripePaymentIntentId!==s.payment_intent?.id||s.payment_status!=='paid'||s.status!=='complete')return false;
  const pi=s.payment_intent,charge=pi?.latest_charge;
  if(pi?.status!=='succeeded'||!charge?.id||charge.paid!==true||charge.captured!==true||charge.disputed!==false||Number(charge.amount)!==Number(p.amountTotal))return false;
  const refunded=Number(charge.amount_refunded);
  if(!Number.isSafeInteger(refunded)||refunded<0||refunded>Number(charge.amount))return false;
  if(p.status==='refunded'||p.status==='duplicate_refunded'){
    if(!charge.refunded||refunded!==Number(charge.amount))return false;
    const refunds=await stripeGet('refunds?charge='+encodeURIComponent(charge.id)+'&limit=100');
    return refunds.has_more===false&&Array.isArray(refunds.data)&&refunds.data.filter(r=>r.status==='succeeded').reduce((sum,r)=>sum+Number(r.amount||0),0)===refunded;
  }
  if(p.status!=='paid'||charge.refunded===true)return false;
  const local=p.partialRefunds||[];
  if(!Array.isArray(local)||local.some(r=>!['succeeded','failed'].includes(r.status)))return false;
  const completed=local.filter(r=>r.status==='succeeded');
  if(new Set(completed.map(r=>r.refundId)).size!==completed.length||completed.reduce((sum,r)=>sum+Number(r.amount||0),0)!==refunded)return false;
  for(const r of completed){
    if(!/^re_[A-Za-z0-9_]+$/.test(r.refundId||''))return false;
    const remote=await stripeGet('refunds/'+r.refundId);
    const entitlement=entitlements.find(e=>e.ticketId===p.ticketId&&e.paymentId===p.paymentId&&e.addonType===r.addonType);
    if(remote.status!=='succeeded'||remote.charge!==charge.id||remote.amount!==r.amount||remote.metadata?.event_id!==AUREVA||remote.metadata?.ticket_id!==p.ticketId||remote.metadata?.payment_id!==p.paymentId||remote.metadata?.addon_type!==r.addonType||remote.metadata?.admin_action!=='bundle_addon_partial_refund'||entitlement?.status!=='refunded'||entitlement.refundId!==r.refundId)return false;
  }
  return true;
}
function settled(s){
  const pi=s?.payment_intent,charge=pi?.latest_charge;
  return s?.livemode===true&&s?.status==='complete'&&s?.payment_status==='paid'&&pi?.status==='succeeded'&&charge?.paid===true&&charge?.captured===true&&charge?.disputed===false&&charge?.refunded===false&&Number(charge?.amount_refunded)===0;
}
export async function commissioningReport(event){
  if(event?.eventId!==AUREVA)throw Error('Select AUREVA.');
  let d;
  try{d=await collect();}catch(error){return incompleteCommissioningReport(AUREVA,error);}
  const findings=[];
  const issue=(code,ticketId=null)=>findings.push({code,...(ticketId?{ticketId}:{})});
  const audit=auditHistoricalAdmission({eventId:AUREVA,capacity:admissionCapacity(AUREVA),tickets:d.tickets,payments:d.payments,invitations:d.invites,inventory:d.inventory});
  if(!audit.ready)for(const e of audit.errors)issue(e.code,e.ticketId);
  const active=d.tickets.filter(t=>ACTIVE.has(t.status)),sandbox=active.filter(t=>TEST_SESSION.test(t.paymentId||''));
  for(const t of sandbox)issue('ACTIVE_SANDBOX_ADMISSION',t.ticketId);
  const prepared=d.journals.filter(j=>j.status==='prepared'),completed=d.journals.filter(j=>j.status==='completed');
  for(const j of prepared)if(!completed.some(x=>x.reconciliationId===j.reconciliationId))issue('SANDBOX_RECONCILIATION_INCOMPLETE',j.ticketId);
  for(const r of d.reservations.filter(r=>r.status==='issued')){
    if(!active.some(t=>t.invitationId===r.invitation_id&&t.userId===r.user_id&&(t.paymentId||null)===(r.session_id||null)))issue('NEON_ISSUED_SEAT_WITHOUT_MATCHING_TICKET');
  }
  const paymentStates=new Map();
  for(const s of d.stripe.filter(s=>s.payment_status==='paid')){const p=select(d.payments,'paymentId',s.id);try{paymentStates.set(s.id,await paidState(p,s,d.entitlements));}catch{paymentStates.set(s.id,false);}}
  for(const e of d.entitlements.filter(e=>e.status==='active')){const t=select(d.tickets,'ticketId',e.ticketId),p=select(d.payments,'paymentId',e.paymentId);if(!t||!ACTIVE.has(t.status)||t.userId!==e.userId||!p||p.status!=='paid'||p.userId!==e.userId||p.ticketId!==e.ticketId)issue('ACTIVE_ENTITLEMENT_LINK_MISMATCH',e.ticketId);}
  const controlled=[];
  for(const t of active){
    const p=select(d.payments,'paymentId',t.paymentId),i=select(d.invites,'invitationId',t.invitationId),app=select(d.apps,'applicationId',t.applicationId);
    if(!app||app.userId!==t.userId||i?.userId!==t.userId||i?.applicationId!==t.applicationId||i?.status!=='fulfilled'||Number(i?.purchaseCount)!==1)issue('APPLICATION_INVITATION_TICKET_MISMATCH',t.ticketId);
    const identity=await passportIdentity(t,app);
    if(!identity.verified)issue('PASSPORT_EMAIL_INDEX_OR_IDENTITY_MISMATCH',t.ticketId);
    const [ticketUser,ticketInvite]=await Promise.all([read(STORES.ticketIndexes,eventKey(AUREVA,'user/'+t.userId)),read(STORES.ticketIndexes,eventKey(AUREVA,'invitation/'+t.invitationId))]);
    if(ticketUser?.ticketId!==t.ticketId||ticketInvite?.ticketId!==t.ticketId)issue('TICKET_INDEX_MISMATCH',t.ticketId);
    if(!d.reservations.some(r=>r.status==='issued'&&r.invitation_id===t.invitationId&&r.user_id===t.userId&&(r.session_id||null)===(t.paymentId||null)))issue('TICKET_WITHOUT_MATCHING_NEON_SEAT',t.ticketId);
    if(t.ticketSource==='comp')continue;
    if(TEST_SESSION.test(t.paymentId||''))continue;
    const s=select(d.stripe,'id',t.paymentId);
    if(!LIVE_SESSION.test(t.paymentId||'')||paymentStates.get(t.paymentId)!==true)issue('LIVE_STRIPE_PAYMENT_NOT_VERIFIED',t.ticketId);
    if(identity.verified&&commissioningCheckoutAllowed(event,null,app?.email)&&samePayment(p,s)&&p?.stripePaymentIntentId===s?.payment_intent?.id&&settled(s)){
      const [ledger,waiver]=await Promise.all([getDrinkLedger(AUREVA,t.ticketId),waiverGate(t)]);
      const evidence=commissioningOrderEvidence({ticket:t,payment:p,invitation:i,drink:d.entitlements.find(e=>e.ticketId===t.ticketId&&e.addonType==='drink_package'),late:d.entitlements.find(e=>e.ticketId===t.ticketId&&e.addonType==='late_stay'),ledger,waiver});
      if(evidence.exactOrder&&evidence.paidRecorded&&evidence.drinkActive&&evidence.lateActive)controlled.push({...evidence,stripeVerified:true});
    }
  }
  for(const s of d.stripe){
    const p=select(d.payments,'paymentId',s.id);
    if(s.status==='open'||s.payment_status==='unpaid'&&s.status==='complete')issue('UNRESOLVED_LIVE_CHECKOUT');
    if(s.payment_status==='paid'){
      if(!samePayment(p,s)||p.stripePaymentIntentId!==s.payment_intent?.id)issue('STRIPE_PAYMENT_WITHOUT_MATCHING_LOCAL_RECORD');
      else if(paymentStates.get(s.id)!==true)issue('STRIPE_PAYMENT_OR_REFUND_STATE_REQUIRES_REVIEW');
    }
  }
  for(const p of d.payments.filter(p=>p.status==='paid')){
    if(TEST_SESSION.test(p.paymentId||''))issue('UNRESOLVED_SANDBOX_PAYMENT',p.ticketId);
    else if(!LIVE_SESSION.test(p.paymentId||'')||paymentStates.get(p.paymentId)!==true)issue('LOCAL_PAID_PAYMENT_WITHOUT_LIVE_STRIPE_EVIDENCE',p.ticketId);
  }
  const order=controlled.length===1?controlled[0]:null;
  if(!order)issue(controlled.length?'MULTIPLE_CONTROLLED_ORDERS':'CONTROLLED_LIVE_ORDER_NOT_VERIFIED');
  const operationalEvidence=Boolean(order?.participantVerified&&order?.lateWaiverVerified&&order?.admissionEligible&&order?.checkedIn&&order?.ledgerVerified&&order?.wristbandActivated&&order.creditsRemaining===0&&order.creditsRedeemed===6);
  if(order&&!operationalEvidence)issue('CONTROLLED_ORDER_OPERATIONAL_EVIDENCE_INCOMPLETE',order.ticketId);
  return {eventId:AUREVA,generatedAt:new Date().toISOString(),ready:audit.ready&&findings.length===0&&operationalEvidence,orderVerified:Boolean(order),controlledOrder:order,operationalEvidence,
    inventory:d.inventory,counts:{tickets:d.tickets.length,payments:d.payments.length,invitations:d.invites.length,applications:d.apps.length,liveStripeSessions:d.stripe.length,activeSandboxAdmissions:sandbox.length,completedReconciliations:completed.length},sandboxTickets:sandbox.map(t=>t.ticketId),auditReady:audit.ready,findings:findings.slice(0,100),findingCount:findings.length};
}
async function inspect(event,ticketId){
  if(event?.eventId!==AUREVA||event.ticketSalesOpen||!TICKET_ID.test(ticketId||''))throw Error('Closed AUREVA sales and an exact ticket ID are required.');
  const d=await collect(),ticket=select(d.tickets,'ticketId',ticketId);
  if(!ticket)throw Error('Ticket not found.');
  const payment=select(d.payments,'paymentId',ticket.paymentId),invite=select(d.invites,'invitationId',ticket.invitationId),app=select(d.apps,'applicationId',ticket.applicationId);
  const identity=await passportIdentity(ticket,app);
  const [ledger,journal,completion]=await Promise.all([getDrinkLedger(AUREVA,ticketId),read(JOURNAL,journalKey('prepared',ticketId)),read(JOURNAL,journalKey('completed',ticketId))]);
  const entitlements=d.entitlements.filter(e=>e.ticketId===ticketId);
  const reservation=d.reservations.find(r=>r.invitation_id===ticket.invitationId);
  const otherTickets=d.tickets.filter(t=>t.ticketId!==ticketId&&t.userId===ticket.userId&&ACTIVE.has(t.status));
  const otherPayments=d.payments.filter(p=>p.paymentId!==ticket.paymentId&&(p.ticketId===ticketId||p.userId===ticket.userId&&p.invitationId===ticket.invitationId)&&!['expired','void','refunded'].includes(p.status));
  const liveSessions=d.stripe.filter(s=>s.metadata?.invitation_id===ticket.invitationId||s.metadata?.user_id===ticket.userId);
  const checkins=d.checkins.filter(c=>c.ticketId===ticketId);
  const alias=d.aliases.find(x=>x.key===eventKey(AUREVA,'checkout-latest/'+ticket.invitationId));
  const policy=sandboxEligibility({ticket,payment,invite,app,user:identity.user,reservation,entitlements,ledger,checkins,otherTickets,otherPayments,liveSessions,journal});
  const used=usedRehearsalEligibility({ticket,payment,invite,app,user:identity.user,reservation,entitlements,ledger,checkins,otherTickets,otherPayments,liveSessions,journal,completion,identityVerified:identity.verified,allowlisted:commissioningCheckoutAllowed(event,null,app?.email),inventory:d.inventory});
  if(alias&&alias.record.paymentId!==ticket.paymentId){used.reasons.push('Latest checkout points to a different payment.');used.eligible=false;}
  if(entitlements.some(e=>!['drink_package','late_stay'].includes(e.addonType)))policy.reasons.push('Unknown associated add-on type.');
  if(!identity.verified)policy.reasons.push('Passport email index must be healthy.');
  if(alias&&alias.record.paymentId!==ticket.paymentId)policy.reasons.push('Latest checkout points to a different payment.');
  if(completion)policy.reasons.push('Reconciliation already completed.');
  if(!d.inventory.commissioned||d.inventory.capacity!==200||d.inventory.held!==0)policy.reasons.push('Commissioned 200-seat inventory with no outstanding holds is required.');
  policy.eligible=policy.reasons.length===0;
  const fingerprint=hash({ticket,payment,invite,app,entitlements,ledger,reservation,alias:alias?.record||null,journal,completion});
  const retirement=usedSandboxRetirementPlan({ticket,payment,invite,app,user:identity.user,identityVerified:identity.verified,reservation,inventory:d.inventory,entitlements,ledger,checkins,payments:d.payments,aliases:d.aliases,otherTickets,liveSessions:d.stripe.filter(s=>s.metadata?.invitation_id===ticket.invitationId||s.metadata?.user_id===ticket.userId||s.metadata?.ticket_id===ticketId),journal,completion});
  return {ticket,payment,invite,entitlements,alias,reservation,journal,completion,fingerprint,used,ledger,checkins,retirement,...policy};
}
export async function sandboxPlan(event,ticketId){
  const p=await inspect(event,ticketId);
  const historical=await read(USED_REHEARSAL,journalKey('classified',ticketId));
  const archived=Boolean(historical?.eventId===AUREVA&&historical?.ticketId===ticketId&&historical?.fingerprint===p.fingerprint&&historical?.archiveDigest&&await verifyEvidence('used-rehearsal/'+AUREVA+'/'+ticketId,historical.archiveDigest));
  return {ticketId,eligible:p.eligible,alreadyCompleted:Boolean(p.completion),reasons:p.reasons,fingerprint:p.fingerprint,
    paymentMode:TEST_SESSION.test(p.ticket.paymentId||'')?'sandbox':'unverified',ticketStatus:p.ticket.status,reservationStatus:p.reservation?.status||'missing',entitlementCount:p.entitlements.length,requiresResume:Boolean(p.journal&&!p.completion),usedRehearsal:{eligible:p.used.eligible,reasons:p.used.reasons,archived,creditsRedeemed:p.ledger?.creditsRedeemed??null,seatRetained:p.reservation?.status==='issued'},retirement:{eligible:p.retirement.eligible,reasons:p.retirement.reasons,fingerprint:p.retirement.fingerprint,paymentCount:p.retirement.paymentCount,creditsRedeemed:p.retirement.creditsRedeemed,requiresResume:p.retirement.resumed===true}};
}
async function transition(name,key,record,next,marker){
  const store=blobStore(name),s=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if(!s?.data||!s.etag)throw Error('Record changed or missing.');
  if(s.data.sandboxReconciliationId===marker&&s.data.status===next)return;
  if(hash(s.data)!==hash(record))throw Error('Record changed concurrently. Reinspect and resume.');
  const updated={...s.data,status:next,originalSandboxStatus:s.data.status,sandboxReconciliationId:marker,sandboxReconciledAt:new Date().toISOString(),updatedAt:new Date().toISOString(),...(next==='revoked'?{revokedAt:new Date().toISOString()}:{})};
  const write=await store.setJSON(key,updated,{onlyIfMatch:s.etag});
  if(write?.modified!==true)throw Error('Record changed concurrently. Reinspect and resume.');
}
export async function reconcileSandbox(event,ticketId,fingerprint){
  let p=await inspect(event,ticketId);
  if(!p.eligible||p.fingerprint!==fingerprint)throw Error('Reconciliation preconditions changed. Inspect the ticket again.');
  const journalStore=blobStore(JOURNAL),marker=p.journal?.reconciliationId||hash({eventId:AUREVA,ticketId,paymentId:p.ticket.paymentId});
  if(!p.journal){
    const journal={eventId:AUREVA,status:'prepared',reconciliationId:marker,ticketId,paymentId:p.ticket.paymentId,invitationId:p.ticket.invitationId,userId:p.ticket.userId,createdAt:new Date().toISOString(),original:{ticketStatus:p.ticket.status,paymentStatus:p.payment.status,invitationStatus:p.invite.status,reservationStatus:p.reservation.status,entitlements:p.entitlements.map(e=>({addonType:e.addonType,status:e.status})),originalEvidenceHash:p.fingerprint}};
    // Durable create-only evidence exists before touching any business record.
    const inserted=await journalStore.setJSON(journalKey('prepared',ticketId),journal,{onlyIfNew:true});
    if(inserted?.modified!==true)throw Error('Another reconciliation has started. Reinspect before resuming.');
    await writeAudit({eventId:AUREVA,action:'sandbox.reconciliation_prepared',actor:'admin',targetType:'ticket',targetId:ticketId,detail:{reconciliationId:marker},strict:true});
    p=await inspect(event,ticketId);
    if(!p.eligible||p.journal?.reconciliationId!==marker)throw Error('Prepared reconciliation requires review.');
  }
  await appendLaunchHistory('sandbox_prepared',{ticketId,reconciliationId:marker,original:p.journal.original},{id:marker});
  // Void the QR-bearing ticket first using the same ETag protection as gate scans.
  // A concurrent check-in fails the compare-and-set rather than releasing a used seat.
  await transition(STORES.tickets,eventKey(AUREVA,ticketId),p.ticket,'void',marker);
  await transition(STORES.invitations,eventKey(AUREVA,p.invite.invitationId),p.invite,'revoked',marker);
  await transition(STORES.payments,eventKey(AUREVA,p.payment.paymentId),p.payment,'void',marker);
  if(p.alias)await transition(STORES.payments,p.alias.key,p.alias.record,'void',marker);
  for(const e of p.entitlements)await transition(STORES.entitlements,eventKey(AUREVA,ticketId+'/'+e.addonType),e,'void',marker);
  // Re-read every precondition and all physical-use evidence before releasing the seat.
  const verified=await inspect(event,ticketId);
  if(!verified.eligible||verified.ticket.status!=='void'||verified.payment.status!=='void'||verified.invite.status!=='revoked'||verified.entitlements.some(e=>e.status!=='void'))throw Error('Reconciliation is incomplete. The seat has not been intentionally released.');
  if(verified.reservation.status==='issued'){
    const released=await releaseAdmission({eventId:AUREVA,invitationId:verified.invite.invitationId,sessionId:verified.payment.paymentId,issued:true});
    if(!released)throw Error('Neon reservation changed. Reinspect before resuming.');
  }
  const final=await inspect(event,ticketId);
  if(!final.eligible||final.reservation.status!=='released'||final.ticket.status!=='void')throw Error('Final reconciliation verification failed. Reinspect before resuming.');
  await writeAudit({eventId:AUREVA,action:'sandbox.reconciliation_verified',actor:'admin',targetType:'ticket',targetId:ticketId,detail:{reconciliationId:marker,seatReleased:true},strict:true});
  await appendLaunchHistory('sandbox_verified',{ticketId,reconciliationId:marker,seatReleased:true,finalTicketStatus:final.ticket.status,finalReservationStatus:final.reservation.status},{id:marker});
  const completion={eventId:AUREVA,status:'completed',reconciliationId:marker,ticketId,paymentId:verified.payment.paymentId,completedAt:new Date().toISOString(),seatReleased:true};
  const result=await journalStore.setJSON(journalKey('completed',ticketId),completion,{onlyIfNew:true});
  if(result?.modified!==true)throw Error('Reconciliation completion changed; recheck.');
  return {ok:true,ticketId,reconciliationId:marker,seatReleased:true};
}

/** Retire only the exact reviewed historical used sandbox records; retain usage
 * evidence and release the matching seat only after read-back. */
export async function retireUsedSandbox(event,ticketId,fingerprint){
  let p=await inspect(event,ticketId),r=p.retirement;
  if(!r.eligible||r.fingerprint!==fingerprint)throw Error('Used sandbox retirement preconditions changed.');
  const store=blobStore(JOURNAL),scope='used-sandbox-retirement/'+AUREVA+'/'+ticketId;
  const marker=p.journal?.reconciliationId||hash({kind:USED_RETIREMENT_KIND,eventId:AUREVA,ticketId,paymentId:p.ticket.paymentId});
  if(!p.journal){
    const receipt=await archiveEvidence(scope,r.evidence);
    if(!receipt?.digest||!await verifyEvidence(scope,receipt.digest))throw Error('Retirement archive read-back failed.');
    const current=await inspect(event,ticketId);
    if(!current.retirement.eligible||current.retirement.fingerprint!==fingerprint)throw Error('Sandbox evidence changed during archive.');
    const j={eventId:AUREVA,status:'prepared',kind:USED_RETIREMENT_KIND,reconciliationId:marker,ticketId,paymentId:p.ticket.paymentId,invitationId:p.ticket.invitationId,userId:p.ticket.userId,createdAt:new Date().toISOString(),archiveDigest:receipt.digest,evidence:r.evidence,original:{kind:USED_RETIREMENT_KIND,archiveDigest:receipt.digest,seatRetained:true,creditsRedeemed:r.creditsRedeemed,paymentCount:r.paymentCount}};
    const inserted=await store.setJSON(journalKey('prepared',ticketId),j,{onlyIfNew:true});
    if(inserted?.modified!==true)throw Error('Another reconciliation has started; reinspect.');
    await writeAudit({eventId:AUREVA,action:'sandbox.used_retirement_prepared',actor:'admin',targetType:'ticket',targetId:ticketId,detail:{reconciliationId:marker,archiveDigest:receipt.digest},strict:true});
  }
  p=await inspect(event,ticketId);r=p.retirement;
  if(!r.eligible||p.journal?.reconciliationId!==marker||!p.journal?.archiveDigest||hash(p.journal.evidence)!==p.journal.archiveDigest||!await verifyEvidence(scope,p.journal.archiveDigest))throw Error('Prepared historical retirement requires review.');
  await appendLaunchHistory('sandbox_prepared',{ticketId,reconciliationId:marker,original:p.journal.original},{id:marker});
  for(const t of r.targets)await transition(t.store,t.key,t.record,t.next,marker);
  const verified=await inspect(event,ticketId);
  if(!verified.retirement.eligible||!verified.retirement.allRetired)throw Error('Record retirement read-back incomplete. Seat not intentionally released.');
  if(verified.reservation.status==='issued'){
    const released=await releaseAdmission({eventId:AUREVA,invitationId:verified.invite.invitationId,sessionId:verified.payment.paymentId,issued:true});
    if(!released)throw Error('Reservation changed. Reinspect before resuming.');
  }
  const final=await inspect(event,ticketId);
  if(!final.retirement.eligible||!final.retirement.allRetired||final.reservation.status!=='released')throw Error('Final sandbox retirement verification incomplete. Reinspect before resuming.');
  await writeAudit({eventId:AUREVA,action:'sandbox.used_retirement_verified',actor:'admin',targetType:'ticket',targetId:ticketId,detail:{reconciliationId:marker,archiveDigest:p.journal.archiveDigest,seatReleased:true},strict:true});
  await appendLaunchHistory('sandbox_verified',{ticketId,reconciliationId:marker,seatReleased:true,finalTicketStatus:final.ticket.status,finalReservationStatus:final.reservation.status,archiveDigest:p.journal.archiveDigest,kind:USED_RETIREMENT_KIND},{id:marker});
  const result=await store.setJSON(journalKey('completed',ticketId),{eventId:AUREVA,status:'completed',kind:USED_RETIREMENT_KIND,reconciliationId:marker,ticketId,paymentId:verified.payment.paymentId,completedAt:new Date().toISOString(),seatReleased:true,archiveDigest:p.journal.archiveDigest},{onlyIfNew:true});
  const saved=await read(JOURNAL,journalKey('completed',ticketId));
  if(result?.modified!==true||saved?.kind!==USED_RETIREMENT_KIND||saved.reconciliationId!==marker||saved.seatReleased!==true||saved.archiveDigest!==p.journal.archiveDigest)throw Error('Completion read-back failed; recheck.');
  return {ok:true,ticketId,reconciliationId:marker,seatReleased:true,archived:true};
}

/** Archive a classification receipt only. Never release a used seat or clear launch blockers. */
export async function classifyUsedRehearsal(event,ticketId,fingerprint){
  const p=await inspect(event,ticketId);
  if(!p.used.eligible||p.fingerprint!==fingerprint)throw Error('Historical rehearsal preconditions changed.');
  const scope='used-rehearsal/'+AUREVA+'/'+ticketId,key=journalKey('classified',ticketId),store=blobStore(USED_REHEARSAL);
  const evidence={schema:1,eventId:AUREVA,ticketId,kind:'used_sandbox_rehearsal',fingerprint,
    ticketStatus:p.ticket.status,paymentMode:'sandbox',paymentStatus:p.payment.status,reservationStatus:p.reservation.status,
    entitlementCount:p.entitlements.length,creditsPurchased:p.ledger.creditsPurchased,creditsRedeemed:p.ledger.creditsRedeemed,creditsRemaining:p.ledger.creditsRemaining,
    checkinCount:p.checkins.length,checkinEvidenceHash:hash(p.checkins),seatRetained:true,releaseAuthorized:false};
  const prior=await read(USED_REHEARSAL,key);
  if(prior&&(prior.fingerprint!==fingerprint||prior.eventId!==AUREVA||prior.ticketId!==ticketId))throw Error('Classification conflict.');
  const receipt=await archiveEvidence(scope,evidence);
  if(!receipt?.digest||!await verifyEvidence(scope,receipt.digest))throw Error('Historical evidence archive verification failed.');
  if(prior&&prior.archiveDigest!==receipt.digest)throw Error('Classification archive mismatch.');
  const current=await inspect(event,ticketId);
  if(!current.used.eligible||current.fingerprint!==fingerprint)throw Error('Historical evidence changed during archive.');
  const record={...evidence,archiveDigest:receipt.digest,classifiedAt:new Date().toISOString()};
  if(!prior)await store.setJSON(key,record,{onlyIfNew:true});
  const saved=await read(USED_REHEARSAL,key);
  if(!saved||saved.fingerprint!==fingerprint||saved.archiveDigest!==receipt.digest||saved.seatRetained!==true||saved.releaseAuthorized!==false)throw Error('Classification read-back failed.');
  await appendLaunchHistory('used_rehearsal_classified',{ticketId,fingerprint,archiveDigest:receipt.digest,seatRetained:true,creditsRedeemed:evidence.creditsRedeemed,releaseAuthorized:false},{id:hash({ticketId,fingerprint}),archive:true});
  return {ok:true,classified:true,seatRetained:true,releaseAuthorized:false,archiveDigest:receipt.digest};
}

// The first observed paid customer admission is verified against authoritative
// live Stripe and the complete fresh Neon/Blob evidence, not a fixed $155 cart.
// Only selected add-ons are expected; this does not certify unbought benefits,
// physical use or a customer signature. It never changes fulfillment.
export async function firstCustomerOrderVerification(auth,event){
  const blocked=(code)=>({status:'blocked',code});
  if(event?.eventId!==AUREVA||!auth?.open||!auth.purchaseDeferralId)return blocked('AUTHORIZATION_MISSING');
  let d;
  try{d=await collect();}catch{return blocked('FIRST_ORDER_SOURCE_UNAVAILABLE');}
  const since=Date.parse(auth.openedAt);
  if(!Number.isFinite(since))return blocked('AUTHORIZATION_TIME_INVALID');
  const paid=d.stripe.filter(s=>s.metadata?.purchase_type==='admission'&&s.payment_status==='paid');
  if(paid.some(s=>!Number.isSafeInteger(s.created)||s.created*1000<since-1000))return blocked('UNEXPECTED_PREAUTHORIZATION_ORDER');
  paid.sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
  if(!paid.length)return d.stripe.some(s=>s.payment_status==='paid')?blocked('LIVE_ADDON_WITHOUT_ADMISSION'):{status:'awaiting_first_order'};
  const s=paid[0],p=select(d.payments,'paymentId',s.id),t=select(d.tickets,'ticketId',p?.ticketId);
  if(!t||!p||!settled(s)||!samePayment(p,s)||!await paidState(p,s,d.entitlements)||p.paymentStatus!=='paid'||
    t.eventId!==AUREVA||t.ticketSource!=='stripe'||t.paymentId!==s.id||!['paid','checked_in'].includes(t.status)||
    t.userId!==p.userId||t.applicationId!==p.applicationId||t.invitationId!==p.invitationId)return blocked('FIRST_ORDER_SETTLEMENT_OR_TICKET_MISMATCH');
  const app=select(d.apps,'applicationId',t.applicationId),invite=select(d.invites,'invitationId',t.invitationId);
  if(app?.userId!==t.userId||invite?.userId!==t.userId||invite?.applicationId!==t.applicationId||invite?.status!=='fulfilled'||Number(invite.purchaseCount)!==1||
    commissioningCheckoutAllowed(event,invite,app?.email)||!(await passportIdentity(t,app)).verified)return blocked('FIRST_ORDER_IDENTITY_OR_INVITATION_MISMATCH');
  const indexes=await Promise.all(['user/'+t.userId,'invitation/'+t.invitationId,'payment/'+s.id].map(k=>read(STORES.ticketIndexes,eventKey(AUREVA,k))));
  if(indexes.some(x=>x?.ticketId!==t.ticketId)||!d.inventory.ready||!d.reservations.some(r=>r.status==='issued'&&r.invitation_id===t.invitationId&&r.user_id===t.userId&&r.session_id===s.id))return blocked('FIRST_ORDER_INDEX_OR_INVENTORY_MISMATCH');
  const selected=p.selectedAddons||[],granted=d.entitlements.filter(e=>e.ticketId===t.ticketId&&e.paymentId===s.id);
  if(!customerBundleMatches(t,p,s,granted))return blocked('FIRST_ORDER_PRICE_OR_ENTITLEMENT_MISMATCH');
  if(selected.some(x=>x.addonType==='drink_package')){
    const ledger=await getDrinkLedger(AUREVA,t.ticketId),expected=selected.find(x=>x.addonType==='drink_package').credits;
    if(ledger?.eventId!==AUREVA||ledger?.ticketId!==t.ticketId||ledger?.userId!==t.userId||ledger?.creditsPurchased!==expected||!Number.isInteger(ledger.creditsRedeemed)||ledger.creditsRedeemed<0||!Number.isInteger(ledger.creditsRemaining)||ledger.creditsRemaining<0||ledger.creditsRedeemed+ledger.creditsRemaining!==expected)return blocked('FIRST_ORDER_DRINK_LEDGER_MISMATCH');
  }
  return {status:'verified',ticketId:t.ticketId,amountCents:p.amountTotal,selectedAddons:selected.map(x=>x.addonType)};
}
