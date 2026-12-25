import {STORES,eventKey} from './_stores.mjs';
import {getEvent} from './_events.mjs';
import {json} from './_response.mjs';
import {validTicketId} from './_purchase-documents.mjs';
import {purchaseState} from './_purchase-records.mjs';
import {receiptPdf,vipTicketPdf,purchasePdfResponse} from './_purchase-pdf.mjs';

export function createPurchaseDocumentHandler({sessionFor,read,eventFor=event=>event,stateFor=purchaseState}){
 return async req=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405,{'Allow':'GET'});
  try{
    const session=await sessionFor(req);
    if(!session)return json({error:'Passport sign-in is required.'},401);
    const user=await read(STORES.users,session.userId);
    if(!user||user.userId!==session.userId||user.status!=='active'||user.email!==session.email)return json({error:'Passport sign-in is required.'},401);
    const url=new URL(req.url),event=getEvent(url.searchParams.get('eventId')),ticketId=url.searchParams.get('ticketId'),ref=url.searchParams.get('receipt'),kind=url.searchParams.get('kind');
    if(!event||!validTicketId(ticketId)||(kind==='vip'?ref!==null:kind!==null||!/^WO-[A-Z]{3}-[A-F0-9]{20}$/.test(ref||'')))return json({error:'Document not found.'},404);
    const ticket=await read(STORES.tickets,eventKey(event.eventId,ticketId));
    if(!ticket||ticket.ticketId!==ticketId||ticket.eventId!==event.eventId||ticket.userId!==session.userId||ticket.sandboxReconciliationId)return json({error:'Document not found.'},404);
    const currentEvent=await eventFor(event),state=await stateFor(currentEvent,ticket,null,{read});
    const name=user.preferredName||user.fullName||'Wild One';
    if(kind==='vip'){
      if(!state.vip)return json({error:'VIP credential is not currently available.'},404);
      return purchasePdfResponse(vipTicketPdf(currentEvent,name,ticket,state.vip),currentEvent.slug+'-vip-'+ticketId+'.pdf');
    }
    const receipt=state.receipts.find(r=>r.ref===ref);
    if(!receipt)return json({error:'Document not found.'},404);
    return purchasePdfResponse(receiptPdf(currentEvent,name,receipt),currentEvent.slug+'-receipt-'+ref+'.pdf');
  }catch(error){console.error('Passport purchase document unavailable:',String(error?.name||'Error'));return json({error:'Document temporarily unavailable. Refresh Passport and try again.'},503);}
 };
}
