import { settleCredit,releaseCredit } from './_cycle-rewards.mjs';
import { sendTicketReceipt } from './_email-service.mjs';
import { isAurevaVipBundle } from './_addons.mjs';
import { verifyBundleSnapshot, bundleTypes, issueBundledAddons, setBundledAddonStatus } from './_bundled-addons.mjs';
import { blobStore } from './_blob-store.mjs';
import { env } from './_env.mjs';
import { requireEvent } from './_events.mjs';
import { makeTicketId, makeTicketToken } from './_ticket-token.mjs';
import { stripePost,stripeMode } from './_stripe.mjs';
import { STORES, eventKey } from './_stores.mjs';
import { writeAudit } from './_audit.mjs';
import { issueAdmission, releaseAdmission } from './_admission-inventory.mjs';

function eventPrefix(eventId){return `WILDONES_${String(eventId).toUpperCase().replace(/[^A-Z0-9]/g,'_')}`;}
function cents(value){const n=Number(value);return Number.isInteger(n)&&n>=50?n:null;}
function instant(value){const raw=String(value||'').trim();if(!raw)return null;const ms=Date.parse(raw);return Number.isFinite(ms)?new Date(ms).toISOString():null;}
// Owner-approved AUREVA commercial terms. These constants are a fail-closed
// safety check; actual Checkout pricing still comes from protected Netlify vars.
const AUREVA_ADMISSION = Object.freeze({
  firstLightCents: 5500,
  fullRadianceCents: 6500,
  zenithCents: 7500,
  firstLightEnd: '2027-01-10T10:00:00.000Z',
  fullRadianceEnd: '2027-01-17T10:00:00.000Z'
});
export function ticketPriceEnv(eventId){return `${eventPrefix(eventId)}_TICKET_PRICE_CENTS`;}
export const ticketPriceEnvName=ticketPriceEnv;
export function ticketTierEnvName(eventId,phase,suffix){return `${eventPrefix(eventId)}_TICKET_PHASE${phase}_${suffix}`;}

export function ticketPricingSchedule(eventId){
  const fallbackPriceCents=cents(env(ticketPriceEnv(eventId)));
  const phase1={phase:1,name:String(env(ticketTierEnvName(eventId,1,'NAME'))||'').trim()||null,priceCents:cents(env(ticketTierEnvName(eventId,1,'PRICE_CENTS'))),startsAt:null,endsAt:instant(env(ticketTierEnvName(eventId,1,'ENDS_AT')))};
  const phase2={phase:2,name:String(env(ticketTierEnvName(eventId,2,'NAME'))||'').trim()||null,priceCents:cents(env(ticketTierEnvName(eventId,2,'PRICE_CENTS'))),startsAt:phase1.endsAt,endsAt:instant(env(ticketTierEnvName(eventId,2,'ENDS_AT')))};
  const phase3={phase:3,name:String(env(ticketTierEnvName(eventId,3,'NAME'))||'').trim()||null,priceCents:cents(env(ticketTierEnvName(eventId,3,'PRICE_CENTS'))),startsAt:phase2.endsAt,endsAt:null};
  const tiered=Boolean(phase1.name&&phase1.priceCents&&phase1.endsAt&&phase2.name&&phase2.priceCents);
  const wantsPhase3=Boolean(phase3.priceCents||phase3.name||phase2.endsAt);
  const approvedAureva=eventId!=='aureva-2026'||(
    phase1.name==='FIRST LIGHT RELEASE'&&phase1.priceCents===AUREVA_ADMISSION.firstLightCents&&
    phase1.endsAt===AUREVA_ADMISSION.firstLightEnd&&
    phase2.name==='FULL RADIANCE'&&phase2.priceCents===AUREVA_ADMISSION.fullRadianceCents&&
    phase2.endsAt===AUREVA_ADMISSION.fullRadianceEnd&&Date.parse(phase2.endsAt)<Date.parse(requireEvent(eventId).startsAt)&&
    phase3.name==='ZENITH'&&phase3.priceCents===AUREVA_ADMISSION.zenithCents
  );
  const complete=Boolean(tiered&&approvedAureva&&(!wantsPhase3||(phase2.endsAt&&phase3.name&&phase3.priceCents)));
  return {tiered,complete,approvedAureva,fallbackPriceCents,phases:[phase1,phase2,phase3],wantsPhase3};
}

export function currentTicketOffer(eventId,at=Date.now()){
  const schedule=ticketPricingSchedule(eventId),now=at instanceof Date?at.getTime():Number(at);
  // Do not allow legacy AUREVA $35/$55 values, the old Oct deadline,
  // incomplete tiers, fallback general admission, or stale final-release terms.
  if(eventId==='aureva-2026'&&!schedule.complete)return null;
  if(schedule.tiered){
    const [p1,p2,p3]=schedule.phases,firstEnd=Date.parse(p1.endsAt),secondEnd=p2.endsAt?Date.parse(p2.endsAt):null;
    let current,next=null;
    if(Number.isFinite(firstEnd)&&now<firstEnd){current=p1;next=p2;}
    else if(p3.name&&p3.priceCents&&secondEnd&&Number.isFinite(secondEnd)&&now>=secondEnd){current=p3;}
    else {current=p2;if(p3.name&&p3.priceCents&&secondEnd&&Number.isFinite(secondEnd))next=p3;}
    return {...current,next:next?{phase:next.phase,name:next.name,priceCents:next.priceCents,startsAt:next.startsAt}:null,scheduleComplete:schedule.complete};
  }
  return schedule.fallbackPriceCents?{phase:0,name:'GENERAL ADMISSION',priceCents:schedule.fallbackPriceCents,startsAt:null,endsAt:null,next:null,scheduleComplete:!schedule.wantsPhase3}:null;
}

export function ticketPriceCents(eventId,at=Date.now()){return currentTicketOffer(eventId,at)?.priceCents||null;}
function ticketProductName(event,offer=currentTicketOffer(event.eventId)){return `${event.name} Festival - ${offer?.name||'General Admission'}`;}
export async function loadInvitation(eventId,invitationId){return blobStore(STORES.invitations).get(eventKey(eventId,invitationId),{type:'json'}).catch(()=>null);}
export async function loadTicket(eventId,ticketId){return blobStore(STORES.tickets).get(eventKey(eventId,ticketId),{type:'json'}).catch(()=>null);}
export async function loadApplication(eventId,applicationId){return blobStore(STORES.applications).get(eventKey(eventId,applicationId),{type:'json'}).catch(()=>null);}
export async function existingTicketForInvitation(eventId,invitationId){const ref=await blobStore(STORES.ticketIndexes).get(eventKey(eventId,`invitation/${invitationId}`),{type:'json'}).catch(()=>null);return ref?.ticketId?loadTicket(eventId,ref.ticketId):null;}
export async function existingTicketForUser(eventId,userId){const ref=await blobStore(STORES.ticketIndexes).get(eventKey(eventId,`user/${userId}`),{type:'json'}).catch(()=>null);return ref?.ticketId?loadTicket(eventId,ref.ticketId):null;}
async function sendReceipt(event, ticket) {
  const result = await sendTicketReceipt(event.eventId, ticket.ticketId);
  if (!result.sent) console.error('Ticket receipt submission failed:', result.reason);
  return result;
}
async function refundDuplicate(session,eventId,reason){if(!session.payment_intent)return null;return stripePost('refunds',{payment_intent:session.payment_intent,reason:'duplicate','metadata[event_id]':eventId,'metadata[automatic_reason]':reason},`wildones-duplicate-refund-${session.id}`);}
export async function finalizePaidSession(session,{source='webhook'}={}){if(!session?.id||session.payment_status!=='paid')throw new Error('Checkout Session is not paid.');const eventId=String(session.metadata?.event_id||''),invitationId=String(session.metadata?.invitation_id||''),applicationId=String(session.metadata?.application_id||''),userId=String(session.metadata?.user_id||''),event=requireEvent(eventId);if(session.metadata?.purchase_type!=='admission')throw new Error('Unsupported purchase type.');if(!invitationId||!applicationId||!userId)throw new Error('Checkout identity metadata is incomplete.');const payments=blobStore(STORES.payments),checkoutRecord=await payments.get(eventKey(eventId,session.id),{type:'json'}).catch(()=>null);if(!checkoutRecord)throw new Error('Checkout record is missing.');if(checkoutRecord.status==='void'&&checkoutRecord.sandboxReconciliationId)throw new Error('Historical sandbox payment is void.');if(globalThis.Netlify?.context?.deploy?.context==='production'&&stripeMode()==='live'&&(session.livemode!==true||!/^cs_live_/.test(session.id)))throw new Error('Non-live session cannot issue production admission.');if(checkoutRecord.eventId!==eventId||checkoutRecord.invitationId!==invitationId||checkoutRecord.applicationId!==applicationId||checkoutRecord.userId!==userId)throw new Error('Checkout record identity mismatch.');if(['refunded','disputed','duplicate_refunded'].includes(checkoutRecord.status))throw new Error('Inactive payment cannot issue another ticket.');if(checkoutRecord.status==='paid'&&checkoutRecord.ticketId){
  const ticket=await loadTicket(eventId,checkoutRecord.ticketId);
  if(!ticket)throw new Error('Paid payment is missing its ticket.');
  // Retry incomplete bundled fulfillment before considering the payment fully
  // recovered. All writes are idempotent against this Stripe session ID.
  const snapshot=checkoutRecord.selectedAddons||[];
  verifyBundleSnapshot(snapshot,Number(checkoutRecord.admissionPriceCents??checkoutRecord.amountTotal),Number(checkoutRecord.amountTotal));
  await settleCredit(checkoutRecord,session);
  await issueBundledAddons({eventId,ticketId:ticket.ticketId,userId,paymentId:session.id,selected:snapshot});
  await sendReceipt(event,ticket).catch(()=>{});
  return{ticket,payment:checkoutRecord,token:makeTicketToken(ticket),duplicate:false};
}const bundledAddons=checkoutRecord.selectedAddons||[];
const admissionPriceCents=Number(checkoutRecord.admissionPriceCents??checkoutRecord.amountTotal);
const expected=Number(checkoutRecord.amountTotal);
verifyBundleSnapshot(bundledAddons,admissionPriceCents,expected);
const passType=isAurevaVipBundle(eventId,bundledAddons)?'vip':'standard';
// Legacy records omit passType; do not rewrite historical purchases.
if(checkoutRecord.passType&&(checkoutRecord.passType!==passType||session.metadata?.pass_type!==passType))throw new Error('Paid checkout pass type does not match the order snapshot.');
if(String(session.metadata?.bundle_addon_types||'')!==bundleTypes(bundledAddons) ||
   Number(session.metadata?.admission_amount??admissionPriceCents)!==admissionPriceCents ||
   Number(session.metadata?.addon_amount??(expected-admissionPriceCents))!==expected-admissionPriceCents)
  throw new Error('Paid checkout bundle metadata does not match the order snapshot.');
const currency=String(session.currency||'').toLowerCase(),recordCurrency=String(checkoutRecord.currency||'usd').toLowerCase(),metadataExpected=Number(session.metadata?.expected_amount),metadataCurrency=String(session.metadata?.expected_currency||'').toLowerCase();if(!Number.isInteger(expected)||expected<50||Number(session.amount_total)!==expected||metadataExpected!==expected||currency!==recordCurrency||metadataCurrency!==recordCurrency)throw new Error('Checkout amount or currency does not match the checkout-time price snapshot.');const invitation=await loadInvitation(eventId,invitationId);if(!invitation||invitation.eventId!==eventId||invitation.applicationId!==applicationId||invitation.userId!==userId||!['redeemed','fulfilled'].includes(invitation.status))throw new Error('Invitation does not match the paid checkout.');if(Number(invitation.maxTickets||1)!==1)throw new Error('Multi-ticket invitations cannot be finalized through single-person admission.');const [byInvite,byUser]=await Promise.all([existingTicketForInvitation(eventId,invitationId),existingTicketForUser(eventId,userId)]),protectedTicket=[byInvite,byUser].find(t=>t&&['paid','checked_in'].includes(t.status)&&t.paymentId!==session.id);if(protectedTicket){const refund=await refundDuplicate(session,eventId,byUser===protectedTicket?'user_already_has_admission':'invitation_already_fulfilled'),now=new Date().toISOString(),payment={...checkoutRecord,status:'duplicate_refunded',stripePaymentIntentId:session.payment_intent||null,refundId:refund?.id||null,updatedAt:now};await payments.setJSON(eventKey(eventId,session.id),payment);await writeAudit({eventId,action:'payment.duplicate_refunded',actor:'system',targetType:'payment',targetId:session.id,detail:{ticketId:protectedTicket.ticketId,refundId:refund?.id||null}});return{ticket:protectedTicket,payment,duplicate:true};}await issueAdmission({eventId,invitationId,userId,sessionId:session.id});await settleCredit(checkoutRecord,session);const ticketId=makeTicketId(event,invitationId),issuedAt=new Date().toISOString(),ticket={ticketId,eventId,userId,applicationId,invitationId,paymentId:session.id,status:'paid',ticketSource:'stripe',ticketTier:checkoutRecord.ticketTier??null,ticketTierName:checkoutRecord.ticketTierName||null,passType:checkoutRecord.passType||null,ticketPriceCents:admissionPriceCents,issuedAt,updatedAt:issuedAt,checkedInAt:null,waiverSignedAt:null,waiverVersion:null,waiverTextHash:null};await blobStore(STORES.tickets).setJSON(eventKey(eventId,ticketId),ticket);const authoritative=await loadTicket(eventId,ticketId);if(authoritative?.paymentId&&authoritative.paymentId!==session.id){const refund=await refundDuplicate(session,eventId,'concurrent_invitation_payment'),duplicatePayment={...checkoutRecord,ticketId:authoritative.ticketId,status:'duplicate_refunded',stripePaymentIntentId:session.payment_intent||null,refundId:refund?.id||null,updatedAt:new Date().toISOString()};await payments.setJSON(eventKey(eventId,session.id),duplicatePayment);return{ticket:authoritative,payment:duplicatePayment,duplicate:true};}const indexes=blobStore(STORES.ticketIndexes);await Promise.all([indexes.setJSON(eventKey(eventId,`invitation/${invitationId}`),{ticketId,eventId,createdAt:issuedAt}),indexes.setJSON(eventKey(eventId,`payment/${session.id}`),{ticketId,eventId,createdAt:issuedAt}),indexes.setJSON(eventKey(eventId,`user/${userId}`),{ticketId,eventId,userId,createdAt:issuedAt})]);if(session.payment_intent)await blobStore(STORES.paymentIndexes).setJSON(`pi/${session.payment_intent}`,{eventId,paymentId:session.id,ticketId,purchaseType:'admission'});const payment={...checkoutRecord,ticketId,status:'paid',purchaseDocumentVersion:1,paymentStatus:session.payment_status,stripePaymentIntentId:session.payment_intent||null,paidAt:issuedAt,updatedAt:issuedAt};await payments.setJSON(eventKey(eventId,session.id),payment);await blobStore(STORES.invitations).setJSON(eventKey(eventId,invitationId),{...invitation,status:'fulfilled',purchaseCount:1,fulfilledAt:issuedAt,updatedAt:issuedAt});const token=makeTicketToken(ticket);if(!token)throw new Error('Ticket token could not be generated.');// A single payment grants all preselected extras before the receipt is sent.
await issueBundledAddons({eventId,ticketId,userId,paymentId:session.id,selected:bundledAddons});
const application=await loadApplication(eventId,applicationId);
await sendReceipt(event,ticket,application,session,token).catch(()=>{});await writeAudit({eventId,action:'ticket.issued',actor:'system',targetType:'ticket',targetId:ticketId,detail:{paymentId:session.id,source,amountTotal:expected,currency:recordCurrency,ticketTier:ticket.ticketTier,ticketTierName:ticket.ticketTierName}});return{ticket,payment,token,duplicate:false};}
export async function markPaymentInactiveByIntent(paymentIntentId,status,detail={}){const index=await blobStore(STORES.paymentIndexes).get(`pi/${paymentIntentId}`,{type:'json'}).catch(()=>null);if(index?.purchaseType==='addon'||!index?.eventId||!index?.ticketId)return null;const ticket=await loadTicket(index.eventId,index.ticketId);if(!ticket)return null;const now=new Date().toISOString(),updated={...ticket,status,updatedAt:now,...(status==='refunded'?{refundedAt:now}:{}),...(status==='disputed'?{disputedAt:now}:{})};await blobStore(STORES.tickets).setJSON(eventKey(index.eventId,index.ticketId),updated);if(status==='refunded')await releaseAdmission({eventId:index.eventId,invitationId:ticket.invitationId,sessionId:ticket.paymentId,issued:true});
const bundlePayment=await blobStore(STORES.payments).get(eventKey(index.eventId,index.paymentId),{type:'json'}).catch(()=>null);
await setBundledAddonStatus({eventId:index.eventId,ticketId:index.ticketId,paymentId:index.paymentId,selected:bundlePayment?.selectedAddons||[],status});const payment=await blobStore(STORES.payments).get(eventKey(index.eventId,index.paymentId),{type:'json'}).catch(()=>null);if(payment)await blobStore(STORES.payments).setJSON(eventKey(index.eventId,index.paymentId),{...payment,status,updatedAt:now,...detail});if(status==='refunded'&&payment?.rewardReservationId&&Number(detail.amountRefunded)>=Number(payment.amountTotal)&&!ticket.checkedInAt)await releaseCredit({userId:ticket.userId,id:payment.rewardReservationId,sessionId:payment.paymentId,reason:'full_refund'});await writeAudit({eventId:index.eventId,action:`payment.${status}`,actor:'stripe',targetType:'ticket',targetId:index.ticketId,detail});return updated;}
export async function notePartialRefundByIntent(paymentIntentId,detail={}){const index=await blobStore(STORES.paymentIndexes).get(`pi/${paymentIntentId}`,{type:'json'}).catch(()=>null);if(index?.purchaseType==='addon'||!index?.eventId)return null;const payment=await blobStore(STORES.payments).get(eventKey(index.eventId,index.paymentId),{type:'json'}).catch(()=>null);const now=new Date().toISOString();if(payment)await blobStore(STORES.payments).setJSON(eventKey(index.eventId,index.paymentId),{...payment,partialRefund:true,updatedAt:now,...detail});await writeAudit({eventId:index.eventId,action:'payment.partial_refund',actor:'stripe',targetType:'payment',targetId:index.paymentId,detail});return payment;}
export async function restorePaymentByIntent(paymentIntentId,detail={}){const index=await blobStore(STORES.paymentIndexes).get(`pi/${paymentIntentId}`,{type:'json'}).catch(()=>null);if(index?.purchaseType==='addon'||!index?.eventId||!index?.ticketId)return null;const ticket=await loadTicket(index.eventId,index.ticketId);if(!ticket||ticket.status!=='disputed')return ticket;const payment=await blobStore(STORES.payments).get(eventKey(index.eventId,index.paymentId),{type:'json'}).catch(()=>null);if(payment?.status==='refunded')return ticket;
await setBundledAddonStatus({eventId:index.eventId,ticketId:index.ticketId,paymentId:index.paymentId,selected:payment?.selectedAddons||[],status:'active'});
const now=new Date().toISOString(),updated={...ticket,status:ticket.checkedInAt?'checked_in':'paid',disputeResolvedAt:now,updatedAt:now};await blobStore(STORES.tickets).setJSON(eventKey(index.eventId,index.ticketId),updated);if(payment)await blobStore(STORES.payments).setJSON(eventKey(index.eventId,index.paymentId),{...payment,status:'paid',disputeResolvedAt:now,updatedAt:now,...detail});await writeAudit({eventId:index.eventId,action:'payment.dispute_won',actor:'stripe',targetType:'ticket',targetId:index.ticketId,detail});return updated;}
export { ticketProductName };
