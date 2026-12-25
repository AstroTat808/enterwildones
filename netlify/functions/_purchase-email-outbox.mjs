import {sha256,STORES,eventKey,normalizedEmail} from './_stores.mjs';
import {getEvent,requireEvent} from './_events.mjs';
import {renderPurchaseConfirmation,renderDigitalReceipt} from './_purchase-email-templates.mjs';
import {PURCHASE_DOCUMENT_VERSION,validTicketId} from './_purchase-documents.mjs';
import {purchaseState} from './_purchase-records.mjs';
const validAddress=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||''));
export function createPurchaseOutbox({blobStore,trackedEmail,nowMs=Date.now,liveOnly=false,support='help@enterwildones.com'}){
// The outbox is distinct from individual Resend delivery records. All retries
// use the same payment-specific idempotency keys and do not reissue tickets.
const PURCHASE_OUTBOX='purchase-outbox/';
const purchaseOutboxKey=(eventId,paymentId)=>PURCHASE_OUTBOX+eventId+'/'+sha256(paymentId);
async function queuePurchaseEmails(eventId,ticketId,paymentId){
  requireEvent(eventId);
  if(!validTicketId(ticketId)||!/^cs_(?:live|test)_[A-Za-z0-9_]+$/.test(paymentId||''))return {sent:false,reason:'invalid_purchase'};
  const payment=await blobStore(STORES.payments).get(eventKey(eventId,paymentId),{type:'json'});
  if(payment?.purchaseDocumentVersion!==PURCHASE_DOCUMENT_VERSION||payment.eventId!==eventId||payment.ticketId!==ticketId||payment.paymentId!==paymentId||payment.status!=='paid')
    return {sent:false,reason:'payment_not_confirmed'};
  const store=blobStore(STORES.emailDeliveries),key=purchaseOutboxKey(eventId,paymentId);
  await store.setJSON(key,{eventId,ticketId,paymentId,createdAt:new Date(nowMs()).toISOString(),status:'queued'},{onlyIfNew:true});
  return dispatchPurchaseOutbox(key);
}
async function dispatchPurchaseOutbox(key){
  const store=blobStore(STORES.emailDeliveries),job=await store.get(key,{type:'json'});
  if(!job||!getEvent(job.eventId)||key!==purchaseOutboxKey(job.eventId,job.paymentId)||!validTicketId(job.ticketId))return {sent:false,reason:'invalid_outbox'};
  if(job.status==='accepted')return {sent:true,alreadyAccepted:true};
  if(['inactive','needs_review'].includes(job.status))return {sent:false,reason:job.status};
  const now=new Date(nowMs()).toISOString(),update=(status,detail={})=>store.setJSON(key,{...job,...detail,status,updatedAt:now});
  // Resend idempotency keys expire. Do not automatically resend an ambiguous
  // provider attempt after the protected retry window.
  if(job.firstAttemptAt&&nowMs()-Date.parse(job.firstAttemptAt)>=23*60*60*1000){await update('needs_review',{reason:'retry_window_elapsed'});return {sent:false,reason:'retry_window_elapsed'};}
  const event=requireEvent(job.eventId);
  const ticket=await blobStore(STORES.tickets).get(eventKey(job.eventId,job.ticketId),{type:'json'});
  if(!ticket||ticket.ticketId!==job.ticketId||ticket.eventId!==job.eventId||ticket.sandboxReconciliationId){await update('inactive');return {sent:false,reason:'ticket_not_found'};}
  const state=await purchaseState(event,ticket,null,{read:(st,k)=>blobStore(st).get(k,{type:'json'}),liveOnly});
  const verified=state.payments.find(x=>x.id===job.paymentId),receipt=verified?.receipt;
  if(!verified||!receipt||verified.payment.purchaseDocumentVersion!==PURCHASE_DOCUMENT_VERSION){
    await update('needs_review',{reason:'receipt_snapshot_unavailable'});return {sent:false,reason:'receipt_snapshot_unavailable'};
  }
  if(verified.payment.status!=='paid'){await update('inactive');return {sent:false,reason:'payment_not_confirmed'};}
  const user=await blobStore(STORES.users).get(ticket.userId,{type:'json'});
  const address=await blobStore('wildones-login-address').get(ticket.userId,{type:'json'});
  const recipient=address?.email||user?.email;
  if(!user||user.userId!==ticket.userId||user.status!=='active'||!validAddress(recipient)){await update('needs_review',{reason:'recipient_unavailable'});return {sent:false,reason:'recipient_unavailable'};}
  const recipientHash=sha256(normalizedEmail(recipient));
  if(job.recipientHash&&job.recipientHash!==recipientHash){await update('needs_review',{reason:'recipient_changed'});return {sent:false,reason:'recipient_changed'};}
  // No live message from a synthetic/test-mode payment. Tests and route
  // rehearsals may render previews but may not contact the provider.
  if(receipt.test){await update('inactive',{reason:'test_payment'});return {sent:false,reason:'test_payment'};}
  const name=user.preferredName||user.fullName||'Wild One';
  const requests=[{kind:'payment_receipt',key:'wildones-payment-receipt-'+job.paymentId,mail:renderDigitalReceipt({event,name,receipt,support})}];
  const active=['paid','checked_in'].includes(ticket.status);
  // A receipt can describe a completed purchase without any current admission.
  // Confirm only an active admission or a verified, dedicated VIP upgrade.
  const confirmation=active&&(receipt.kind==='admission'||receipt.kind==='vip_upgrade'&&state.vip);
  if(confirmation&&receipt.state==='Paid'){
    requests.unshift({kind:'purchase_confirmation',key:receipt.kind==='admission'?'wildones-ticket-'+job.paymentId:'wildones-vip-confirmation-'+job.paymentId,mail:renderPurchaseConfirmation({event,name,ticket,receipt,vip:state.vip,support})});
  }
  const firstAttemptAt=job.firstAttemptAt||now;
  await update('retry',{firstAttemptAt,recipientHash});
  const results=await Promise.all(requests.map(async ({kind,key,mail})=>trackedEmail({eventId:job.eventId,kind,sourceId:job.paymentId,key,to:recipient,subject:mail.subject,text:mail.text,html:mail.html,retryable:true}).catch(()=>({sent:false,reason:'tracking_error'}))));
  const sent=results.every(r=>r.sent);
  const exhausted=results.some(r=>r.exhausted);
  await update(sent?'accepted':exhausted?'needs_review':'retry',{firstAttemptAt,recipientHash,...(!sent?{reason:results.find(r=>!r.sent)?.reason||'retry'}:{reason:null})});
  return {sent,alreadyAccepted:results.every(r=>r.alreadyAccepted),...(!sent?{reason:results.find(r=>!r.sent)?.reason||'retry'}:{})};
}
async function retryPurchaseOutbox(eventId,max=10){
  requireEvent(eventId);
  const store=blobStore(STORES.emailDeliveries),listed=await store.list({prefix:PURCHASE_OUTBOX+eventId+'/'});
  let attempts=0,sent=0,failed=0;
  for(const {key} of listed.blobs||[]){
    if(attempts>=max)break;
    const row=await store.get(key,{type:'json'});
    if(!row||!['queued','retry'].includes(row.status))continue;
    attempts++;
    try{const result=await dispatchPurchaseOutbox(key);if(result.sent)sent++;else failed++;}catch{failed++;}
  }
  return {attempts,sent,failed};
}


return {queuePurchaseEmails,retryPurchaseOutbox};
}
