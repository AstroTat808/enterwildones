import {STORES,eventKey} from './_stores.mjs';
import {receiptModel,purchasePaymentIds,vipCredential} from './_purchase-documents.mjs';

export const livePurchaseDocuments=()=>globalThis.Netlify?.context?.deploy?.context==='production';
export async function purchaseState(event,ticket,entitlements=null,{read=defaultRead,liveOnly=livePurchaseDocuments()}={}){
  if(!ticket||ticket.eventId!==event.eventId||ticket.sandboxReconciliationId)return {receipts:[],vip:null,payments:[]};
  const owned=entitlements??(await Promise.all(['drink_package','late_stay'].map(type=>read(STORES.entitlements,eventKey(event.eventId,ticket.ticketId+'/'+type))))).filter(Boolean);
  const ids=purchasePaymentIds(ticket,owned);
  const entries=(await Promise.all(ids.map(async id=>({id,payment:await read(STORES.payments,eventKey(event.eventId,id))})))).filter(x=>x.payment?.paymentId===x.id);
  const verified=entries.map(x=>({...x,receipt:receiptModel(event,ticket,x.payment,{liveOnly})})).filter(x=>x.receipt);
  const active=owned.filter(ent=>{
    const source=verified.find(x=>x.id===ent?.paymentId);
    if(!source||source.payment.status!=='paid'||source.payment.unallocatedRefund||ent.status!=='active')return false;
    const p=source.payment,detail=p.addonType===ent.addonType?p:(p.selectedAddons||[]).find(x=>x.addonType===ent.addonType);
    return detail&&ent.priceCents===(detail.priceCents??p.amountTotal);
  });
  const admission=verified.find(x=>x.id===ticket.paymentId)?.payment;
  const vip=vipCredential(event,ticket,active,admission,{liveOnly});
  return {receipts:verified.map(x=>x.receipt).sort((a,b)=>b.paidAt.localeCompare(a.paidAt)),vip,payments:verified};
}
async function defaultRead(store,key){const {blobStore}=await import('./_blob-store.mjs');return blobStore(store).get(key,{type:'json'});}
