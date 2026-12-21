import { blobStore } from './_blob-store.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { withRefundPaymentLock } from './_bundle-refunds.mjs';
import { verifyUpgradeSnapshot,bundleTypes,issueBundledAddons,setBundledAddonStatus,isVipUpgradePayment } from './_bundled-addons.mjs';
import { stripeGet } from './_stripe.mjs';
import { writeAudit } from './_audit.mjs';

export const VIP_UPGRADE='vip_upgrade';
export const AUREVA_CART_TYPES=['drink_package','late_stay',VIP_UPGRADE];
export function withAddonCartLock(eventId,ticketId,operation){
  return withRefundPaymentLock(eventId,'addon-cart/'+ticketId,operation);
}
export function addonLatestKey(eventId,ticketId,type){return eventKey(eventId,'addon-latest/'+ticketId+'/'+type);}
export function addonSessionMatches(session,record){
  return session?.metadata?.purchase_type==='addon'&&session.metadata.event_id===record.eventId&&
    session.metadata.ticket_id===record.ticketId&&session.metadata.user_id===record.userId&&
    session.metadata.addon_type===record.addonType&&
    (!record.cartAttemptId||session.metadata.cart_attempt===record.cartAttemptId);
}
// A durable pre-Stripe snapshot lets a signed Stripe webhook recover an
// accepted session even if the checkout response or its Blob write was lost.
export async function recoverAurevaAddonRecord(session){
  const meta=session.metadata||{},eventId=meta.event_id,ticketId=meta.ticket_id,type=meta.addon_type;
  if(eventId!=='aureva-2026'||!AUREVA_CART_TYPES.includes(type)||!/^cs_[A-Za-z0-9_]+$/.test(session.id||''))throw new Error('Invalid AUREVA add-on session.');
  const store=blobStore(STORES.payments),key=eventKey(eventId,session.id),latestKey=addonLatestKey(eventId,ticketId,type);
  let record=await store.get(key,{type:'json'});
  const latest=await store.get(latestKey,{type:'json'});
  if(record?.status==='void'||record?.sandboxReconciliationId||
     (!record&&(latest?.status==='void'||latest?.sandboxReconciliationId)))
    throw new Error('Historical sandbox add-on payment is void.');
  if(!record){
    if(latest?.status!=='checkout_preparing'||!latest.cartAttemptId||!addonSessionMatches(session,latest))throw new Error('Missing protected checkout snapshot.');
    if(Number(session.amount_total)!==latest.amountTotal||session.currency!=='usd')throw new Error('Checkout amount mismatch.');
    record={...latest,paymentId:session.id,status:'checkout_created',checkoutUrl:session.url||null,updatedAt:new Date().toISOString()};
    await store.setJSON(key,record);
  }
  if(!addonSessionMatches(session,record))throw new Error('Add-on session identity mismatch.');
  if(latest?.status==='checkout_preparing'&&latest.cartAttemptId===record.cartAttemptId)await store.setJSON(latestKey,record);
  return record;
}

export function verifyVipSession(session,record){
  if(!isVipUpgradePayment(record)||record.eventId!=='aureva-2026'||!addonSessionMatches(session,record)||
    session.id!==record.paymentId||session.payment_status!=='paid'||!/^pi_[A-Za-z0-9_]+$/.test(String(session.payment_intent||''))||
    !Number.isSafeInteger(record.amountTotal)||Number(session.amount_total)!==record.amountTotal||
    Number(session.metadata.expected_amount)!==record.amountTotal||session.metadata.expected_currency!=='usd'||
    session.currency!=='usd'||record.currency!=='usd'||session.metadata.bundle_addon_types!==bundleTypes(record.selectedAddons))throw new Error('VIP payment identity or amount mismatch.');
  verifyUpgradeSnapshot(record.selectedAddons,record.amountTotal);
  if(record.selectedAddons.some(x=>x.addonType==='late_stay')&&record.waiverDisclosure?.acknowledged!==true)throw new Error('Missing late-stay disclosure snapshot.');
  return true;
}

export async function finalizeVipUpgrade(session,{source='webhook'}={}){
  const eventId=session.metadata.event_id;
  return withRefundPaymentLock(eventId,session.id,async()=>{
    const store=blobStore(STORES.payments),key=eventKey(eventId,session.id),record=await store.get(key,{type:'json'});
    verifyVipSession(session,record);
    const {ticketId,userId,selectedAddons}=record;
    const entStore=blobStore(STORES.entitlements);
    if(['paid','refunded','disputed','refund_review'].includes(record.status)){
      // An old paid notification must never restore a refunded entitlement.
      for(const item of selectedAddons){
        const ent=await entStore.get(eventKey(eventId,ticketId+'/'+item.addonType),{type:'json'});
        if(ent?.paymentId!==session.id)throw new Error('VIP payment is missing its entitlement.');
      }
      return record;
    }
    if(!['checkout_created','expired'].includes(record.status))throw new Error('VIP checkout requires reconciliation.');
    const ticket=await blobStore(STORES.tickets).get(eventKey(eventId,ticketId),{type:'json'});
    if(!ticket||ticket.userId!==userId||ticket.eventId!==eventId||!['paid','checked_in'].includes(ticket.status)||(ticket.paymentId||null)!==record.admissionPaymentId)throw new Error('Original admission is inactive or has changed; manual reconciliation required.');
    // Validate the entire cart before issuing any items. A conflict is never
    // overwritten and does not automatically refund a potentially used item.
    for(const item of selectedAddons){
      const existing=await entStore.get(eventKey(eventId,ticketId+'/'+item.addonType),{type:'json'});
      if(existing&&(existing.paymentId!==session.id||existing.status!=='active'||existing.userId!==userId||existing.priceCents!==item.priceCents))throw new Error('VIP benefit conflicts with protected history.');
    }
    // Index first so refund and dispute notifications can locate this payment.
    await blobStore(STORES.paymentIndexes).setJSON('pi/'+session.payment_intent,{eventId,paymentId:session.id,ticketId,purchaseType:'addon',addonType:VIP_UPGRADE});
    const intent=await stripeGet('payment_intents/'+encodeURIComponent(session.payment_intent)+'?expand%5B%5D=latest_charge');
    const charge=intent.latest_charge;
    if(intent.id!==session.payment_intent||intent.status!=='succeeded'||intent.currency!=='usd'||Number(intent.amount_received)!==record.amountTotal||!charge?.id||charge.disputed||Number(charge.amount_refunded)!==0)throw new Error('VIP payment has an unresolved charge, refund or dispute.');
    await issueBundledAddons({eventId,ticketId,userId,paymentId:session.id,selected:selectedAddons,purchaseSource:'vip_upgrade'});
    const now=new Date().toISOString(),paid={...record,status:'paid',purchaseDocumentVersion:1,stripePaymentIntentId:session.payment_intent,paidAt:now,updatedAt:now};
    await store.setJSON(key,paid);
    await writeAudit({eventId,action:'vip.upgrade_paid',actor:'stripe',targetType:'ticket',targetId:ticketId,detail:{paymentId:session.id,amountCents:record.amountTotal,addonTypes:bundleTypes(selectedAddons),source}});
    return paid;
  });
}

export async function transitionVipUpgrade(index,status,detail={}){
  return withRefundPaymentLock(index.eventId,index.paymentId,async()=>{
    const store=blobStore(STORES.payments),key=eventKey(index.eventId,index.paymentId),payment=await store.get(key,{type:'json'});
    if(!isVipUpgradePayment(payment)||payment.ticketId!==index.ticketId)throw new Error('VIP payment index mismatch.');
    verifyUpgradeSnapshot(payment.selectedAddons,payment.amountTotal);
    if(payment.status==='refunded'||(status==='active'&&payment.status!=='disputed'))return payment;
    const now=new Date().toISOString();
    if(status==='active'&&payment.unallocatedRefund)return payment;
    await setBundledAddonStatus({eventId:index.eventId,ticketId:index.ticketId,paymentId:index.paymentId,selected:payment.selectedAddons,status});
    const updated={...payment,...detail,status:status==='active'?'paid':status,updatedAt:now,...(status==='refunded'?{refundedAt:now}:status==='disputed'?{disputedAt:now}:{disputeResolvedAt:now})};
    await store.setJSON(key,updated);
    await writeAudit({eventId:index.eventId,action:'vip.upgrade_'+status,actor:'stripe',targetType:'ticket',targetId:index.ticketId,detail:{paymentId:index.paymentId,...detail}});
    return updated;
  });
}

export async function noteVipUpgradePartialRefund(index,detail={}){
  return withRefundPaymentLock(index.eventId,index.paymentId,async()=>{
    const store=blobStore(STORES.payments),key=eventKey(index.eventId,index.paymentId),payment=await store.get(key,{type:'json'});
    if(!isVipUpgradePayment(payment)||payment.ticketId!==index.ticketId)throw new Error('VIP payment index mismatch.');
    if(payment.status==='refunded')return payment;
    // A refund made outside the protected item-specific path is ambiguous.
    // Suspend only this upgrade's benefits until an operator reconciles it.
    const now=new Date().toISOString(),unallocated=Boolean(detail.unallocatedRefund||payment.unallocatedRefund);
    if(unallocated){
      const ents=blobStore(STORES.entitlements);
      for(const item of payment.selectedAddons){
        const k=eventKey(index.eventId,index.ticketId+'/'+item.addonType),ent=await ents.get(k,{type:'json'});
        if(ent?.paymentId===index.paymentId&&ent.status==='active')await ents.setJSON(k,{...ent,status:'refund_review',updatedAt:now});
      }
    }
    const updated={...payment,...detail,partialRefund:true,unallocatedRefund:unallocated,status:unallocated?'refund_review':payment.status,updatedAt:now};
    await store.setJSON(key,updated);
    return updated;
  });
}

