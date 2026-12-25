// Server-owned payment and entitlement view model. Never price receipts from the
// current catalog, a browser query, or an illustrative preview.
import {createHash} from 'node:crypto';
export const PURCHASE_DOCUMENT_VERSION=1;
const PAY_STATES=new Set(['paid','refunded','disputed','refund_review']);
const ACTIVE=new Set(['paid','checked_in']);
const cents=n=>Number.isSafeInteger(n)&&n>=0;
const validSession=id=>typeof id==='string'&&/^cs_(?:live|test)_[A-Za-z0-9_]+$/.test(id);
export const validTicketId=id=>typeof id==='string'&&/^WLD-[A-Z]{3}-TKT-[A-F0-9]{16}$/.test(id);
export const formatPurchaseMoney=(amount,currency='usd')=>new Intl.NumberFormat('en-US',{style:'currency',currency:currency.toUpperCase()}).format(amount/100);
export const receiptReference=(event,paymentId)=>'WO-'+event.invitationPrefix+'-'+createHash('sha256').update(event.eventId+'|'+paymentId).digest('hex').slice(0,20).toUpperCase();
export const receiptUrl=(eventId,ticketId,ref)=>'/api/passport/purchase-document?eventId='+encodeURIComponent(eventId)+'&ticketId='+encodeURIComponent(ticketId)+'&receipt='+encodeURIComponent(ref);
export const vipDocumentUrl=(eventId,ticketId)=>'/api/passport/purchase-document?eventId='+encodeURIComponent(eventId)+'&ticketId='+encodeURIComponent(ticketId)+'&kind=vip';
const validTimestamp=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
export function formatPurchaseDate(value,event,includeTime=true){
  if(!validTimestamp(value))return 'Not recorded';
  return new Intl.DateTimeFormat('en-US',{timeZone:event.timezone||'Pacific/Honolulu',year:'numeric',month:'short',day:'numeric',...(includeTime?{hour:'numeric',minute:'2-digit',timeZoneName:'short'}:{})}).format(new Date(value));
}
function hasTicketIdentity(ticket,event){return ticket?.eventId===event.eventId&&validTicketId(ticket.ticketId)&&typeof ticket.userId==='string'&&ticket.userId.length>0&&!ticket.sandboxReconciliationId;}
function matchedEntitlements(event,ticket,records){
  return records.filter(x=>x&&x.eventId===event.eventId&&x.ticketId===ticket.ticketId&&x.userId===ticket.userId&&['drink_package','late_stay'].includes(x.addonType));
}
function paymentKind(ticket,payment){
  if(payment.paymentId===ticket.paymentId&&(payment.purchaseType==='admission'||!payment.purchaseType))return 'admission';
  if(payment.purchaseType==='addon'&&['vip_upgrade','drink_package','late_stay'].includes(payment.addonType))return payment.addonType;
  return null;
}
function addonLabel(x){
  if(x.addonType==='drink_package')return 'Drink Package'+(Number.isInteger(x.credits)&&x.credits>0?' ('+x.credits+' credits)':'');
  if(x.addonType==='late_stay')return 'Late Checkout / Car Camping'+(x.departureTime?' (until '+String(x.departureTime).slice(0,40)+' HST)':'');
  return null;
}
function addLine(lines,label,amount){if(!cents(amount)||typeof label!=='string'||!label.trim())return false;lines.push({label:label.slice(0,160),amount});return true;}
export function receiptModel(event,ticket,payment,{liveOnly=false}={}){
  if(!event||!hasTicketIdentity(ticket,event)||!payment||ticket.ticketSource==='comp'&&payment.paymentId===ticket.paymentId||
    !PAY_STATES.has(payment.status)||payment.eventId!==event.eventId||payment.ticketId!==ticket.ticketId||payment.userId!==ticket.userId||
    !validSession(payment.paymentId)||payment.sandboxReconciliationId||(liveOnly&&!payment.paymentId.startsWith('cs_live_'))||
    !/^pi_[A-Za-z0-9_]+$/.test(payment.stripePaymentIntentId||'')||!validTimestamp(payment.paidAt)||!cents(payment.amountTotal)||payment.amountTotal===0||String(payment.currency).toLowerCase()!=='usd')return null;
  const kind=paymentKind(ticket,payment);if(!kind)return null;
  if(kind==='admission'&&payment.applicationId!==ticket.applicationId)return null;
  const lines=[],bundle=payment.selectedAddons??[];
  if(!Array.isArray(bundle)||bundle.length>2||new Set(bundle.map(x=>x?.addonType)).size!==bundle.length)return null;
  if(kind==='admission'){
    const net=payment.admissionPriceCents??ticket.ticketPriceCents??payment.amountTotal,credit=payment.rewardCreditCents??0,gross=payment.admissionGrossCents??(net+credit);
    if(!cents(net)||!cents(credit)||!cents(gross)||gross-credit!==net||!addLine(lines,'Admission - '+(payment.ticketTierName||ticket.ticketTierName||'General Admission'),gross))return null;
    if(credit)lines.push({label:'Master Cycle admission credit',amount:-credit});
  }else if(kind!=='vip_upgrade'){
    if(bundle.length||!addLine(lines,addonLabel(payment),payment.amountTotal))return null;
  }else if(!bundle.length)return null;
  for(const x of bundle){if(!x||!addLine(lines,addonLabel(x),x.priceCents))return null;}
  if(lines.reduce((sum,x)=>sum+x.amount,0)!==payment.amountTotal)return null;
  const total=payment.amountTotal;
  const explicit=payment.settledRefundCents;
  const settledEntries=Array.isArray(payment.partialRefunds)?payment.partialRefunds.filter(x=>x?.status==='succeeded'):null;
  let refund=0;
  if(payment.status==='refunded')refund=total;
  else if(cents(explicit)&&explicit<=total)refund=explicit;
  else if(settledEntries&&settledEntries.every(x=>cents(x.amount))&&new Set(settledEntries.map(x=>x.refundId)).size===settledEntries.length)refund=settledEntries.reduce((sum,x)=>sum+x.amount,0);
  const unknown=refund>total||payment.unallocatedRefund===true||payment.status==='refund_review'||
    (payment.partialRefund===true&&payment.status!=='refunded'&&!cents(explicit)&&!settledEntries?.length);
  if(refund>total)refund=null;
  const state=payment.status==='refunded'?'Refunded':payment.status==='disputed'?'Payment disputed':unknown?'Refund under review':refund>0?'Partially refunded':'Paid';
  return {eventId:event.eventId,ticketId:ticket.ticketId,ref:receiptReference(event,payment.paymentId),kind,lines,total,currency:'usd',
    paidAt:payment.paidAt,state,refund,net:unknown||payment.status==='disputed'||refund===null?null:total-refund,
    test:!payment.paymentId.startsWith('cs_live_')};
}
// The gold credential does not issue or revive benefits. AUREVA's existing VIP
// definition is one eligible admission and both active paid benefit records.
export function vipCredential(event,ticket,entitlements,admissionPayment,options={}){
  if(!event||!hasTicketIdentity(ticket,event)||!ACTIVE.has(ticket.status)||ticket.ticketSource==='comp'||
    !receiptModel(event,ticket,admissionPayment,options)||admissionPayment.status!=='paid'||admissionPayment.unallocatedRefund)return null;
  const records=matchedEntitlements(event,ticket,entitlements||[]);
  if(new Set(records.map(r=>r.addonType)).size!==records.length)return null;
  const active=records.filter(r=>r.status==='active');
  const types=event.slug==='aureva'?['drink_package','late_stay']:(admissionPayment.selectedAddons||[]).map(r=>r.addonType);
  if(event.slug!=='aureva'&&!(ticket.passType==='vip'&&admissionPayment.passType==='vip'))return null;
  if(!types.every(t=>active.some(r=>r.addonType===t)))return null;
  return {ticketId:ticket.ticketId,benefits:active.map(x=>addonLabel({...x,credits:x.creditsPurchased})).filter(Boolean),test:!admissionPayment.paymentId.startsWith('cs_live_')};
}
export function purchasePaymentIds(ticket,entitlements=[]){
  return [...new Set([ticket?.paymentId,...entitlements.filter(x=>x?.eventId===ticket?.eventId&&x.ticketId===ticket?.ticketId&&x.userId===ticket?.userId).map(x=>x.paymentId)].filter(validSession))];
}
