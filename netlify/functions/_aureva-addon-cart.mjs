import { randomUUID } from 'node:crypto';
import { aurevaVipUpgrade,addonCatalog } from './_addons.mjs';
import { selectBundledAddons,bundleTypes,addonSubtotal } from './_bundled-addons.mjs';
import { VIP_UPGRADE,AUREVA_CART_TYPES,withAddonCartLock,addonLatestKey,addonSessionMatches,recoverAurevaAddonRecord } from './_vip-upgrade-payments.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { getEvent } from './_events.mjs';
import { env } from './_env.mjs';
import { json } from './_response.mjs';
import { disclosureMatches } from './_waiver-evidence.mjs';
import { makeAddonReturn } from './_addon-return.mjs';
import { checkoutIdempotencyKey,stripeGet,stripePost } from './_stripe.mjs';
import { writeAudit } from './_audit.mjs';

const problem=(error,code='ADDON_CART_LOCKED',status=409)=>json({error,code},status);
export async function aurevaAddonCheckout(req,body,parsed,token,finalize){
  const {eventId,ticketId,userId}=parsed,requested=String(body.addonType||'');
  if(eventId!=='aureva-2026'||!AUREVA_CART_TYPES.includes(requested))return problem('Unknown add-on selection.','INVALID_ADDON',400);
  return withAddonCartLock(eventId,ticketId,async()=>{
    const event=getEvent(eventId),ticket=await blobStore(STORES.tickets).get(eventKey(eventId,ticketId),{type:'json'});
    if(!event||Date.now()>=Date.parse(event.endsAt))return problem('Add-on sales for this event have ended.','addon_sales_ended',403);
    if(!ticket||ticket.eventId!==eventId||ticket.userId!==userId||!['paid','checked_in'].includes(ticket.status))return problem('This ticket is inactive.','TICKET_INACTIVE',403);
    if(!env('STRIPE_SECRET_KEY'))return problem('Add-on checkout is not configured.','ADDON_CHECKOUT_UNAVAILABLE',503);
    const payStore=blobStore(STORES.payments),entStore=blobStore(STORES.entitlements),catalog=addonCatalog(eventId);
    const rows=await Promise.all(catalog.map(x=>entStore.get(eventKey(eventId,ticketId+'/'+x.addonType),{type:'json'})));
    if(rows.some((row,i)=>row && (row.eventId!==eventId || row.ticketId!==ticketId ||
        row.userId!==userId || row.addonType!==catalog[i].addonType)))
      return problem('Add-on identity requires administrator review.','ADDON_IDENTITY_MISMATCH',409);
    const records=rows.filter(Boolean);
    const upgrade=aurevaVipUpgrade(eventId,ticket,records,catalog);
    const vip=requested===VIP_UPGRADE;
    if(vip&&upgrade?.state!=='available')return problem(upgrade?.state==='complete'?'VIP is already active. No payment is required.':'VIP upgrade needs review or is not available.','VIP_UPGRADE_UNAVAILABLE');
    if(!vip){
      const existing=records.find(x=>x.addonType===requested);
      if(existing)return problem(existing.status==='active'?'This benefit is already active.':'This benefit has protected payment history.','ALREADY_PURCHASED');
    }
    let selected;
    try{selected=selectBundledAddons(eventId,vip?upgrade.missing.map(x=>x.addonType):[requested]);}
    catch{return problem('One or more benefits are unavailable.','ADDON_UNAVAILABLE',409);}
    if(!selected.length)return problem('No benefits are available.','ADDON_UNAVAILABLE');
    const amount=addonSubtotal(selected),types=bundleTypes(selected),late=selected.some(x=>x.addonType==='late_stay');
    if(vip&&(body.expectedAmountCents!==amount||body.expectedAddonTypes!==types))return problem('Your upgrade price or included benefits changed. Reload your ticket before paying.','VIP_QUOTE_CHANGED');
    if(late&&!disclosureMatches(body.waiverDisclosure,eventId,'late_stay'))return problem('Review and acknowledge the current late-stay agreement before purchase.','WAIVER_DISCLOSURE_REQUIRED');
    let attempt=1;
    // One outstanding cart per ticket, including legacy individual add-on
    // sessions. Only Stripe-confirmed expiry permits a new overlapping cart.
    for(const type of AUREVA_CART_TYPES){
      const latest=await payStore.get(addonLatestKey(eventId,ticketId,type),{type:'json'});
      if(!latest)continue;
      if(latest.eventId!==eventId || latest.ticketId!==ticketId || latest.userId!==userId ||
         latest.addonType!==type || latest.status==='void' || latest.sandboxReconciliationId)
        return problem('Previous checkout requires review.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED',409);
      if(type===requested)attempt=Number(latest.attempt||0)+1;
      if(latest.status==='checkout_rejected')continue;
      if(!latest.paymentId)return problem('A previous checkout is being reconciled. Contact support before another payment.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED',503);
      const saved=await payStore.get(eventKey(eventId,latest.paymentId),{type:'json'});
      if(saved&&['paid','refunded','disputed','refund_review','duplicate_refunded'].includes(saved.status)){
        // Do not charge again when a settled purchase is missing a benefit record.
        const covered=type===VIP_UPGRADE?(saved.selectedAddons||[]).map(x=>x.addonType):[type];
        if(saved.status!=='duplicate_refunded'&&covered.some(t=>!records.some(x=>x.addonType===t)))return problem('A previous purchase needs reconciliation.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED',503);
        continue;
      }
      const session=await stripeGet('checkout/sessions/'+encodeURIComponent(latest.paymentId));
      if(!addonSessionMatches(session,latest)||session.id!==latest.paymentId)return problem('Previous checkout identity mismatch.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED');
      if(session.payment_status==='paid'){
        await finalize(session,{source:'checkout_recovery',cartLocked:true});
        return json({ok:true,checkoutUrl:'/ticket/addons?token='+encodeURIComponent(token)+'&addon=confirmed',paid:true,reused:true});
      }
      if(session.status==='open'&&session.url){
        const same=type===requested&&Number(latest.amountTotal)===amount&&(!vip||bundleTypes(latest.selectedAddons)===types);
        if(same)return json({ok:true,checkoutUrl:session.url,reused:true});
        return problem('Another secure checkout is open. Complete it or allow it to expire before changing your selection.');
      }
      if(session.status!=='expired')return problem('The previous checkout has not resolved. Please reload before purchasing.');
    }
    const returnToken=makeAddonReturn({eventId,ticketId,userId,addonType:requested});
    if(!returnToken)return problem('Secure checkout return is unavailable.','ADDON_CHECKOUT_UNAVAILABLE',503);
    const site=(env('WILDONES_SITE_URL')||new URL(req.url).origin).replace(/\/$/,'');
    const now=new Date().toISOString(),cartAttemptId=randomUUID(),addon=selected[0];
    const record={eventId,ticketId,userId,purchaseType:'addon',addonType:requested,attempt,cartAttemptId,status:'checkout_preparing',
      amountTotal:amount,currency:'usd',admissionPaymentId:ticket.paymentId||null,createdAt:now,updatedAt:now,
      ...(vip?{selectedAddons:selected,admissionPriceCents:0,addonSubtotalCents:amount}:{credits:addon.credits||null,departureTime:addon.departureTime||null,description:addon.description}),
      waiverDisclosure:late?{waiverVersion:body.waiverDisclosure.waiverVersion,waiverTextHash:body.waiverDisclosure.waiverTextHash,acknowledged:true,acknowledgedAt:now}:null};
    const params={mode:'payment','managed_payments[enabled]':'false',
      success_url:site+'/addon-confirmed?session_id={CHECKOUT_SESSION_ID}&return_token='+encodeURIComponent(returnToken),
      cancel_url:site+'/ticket/addons?token='+encodeURIComponent(token)+'&addon=cancelled',client_reference_id:ticketId,
      expires_at:String(Math.floor(Date.now()/1000)+31*60),
      'metadata[event_id]':eventId,'metadata[ticket_id]':ticketId,'metadata[user_id]':userId,'metadata[purchase_type]':'addon','metadata[addon_type]':requested,
      'metadata[expected_amount]':String(amount),'metadata[expected_currency]':'usd','metadata[cart_attempt]':cartAttemptId,'metadata[bundle_addon_types]':types,
      'payment_intent_data[metadata][event_id]':eventId,'payment_intent_data[metadata][ticket_id]':ticketId,'payment_intent_data[metadata][user_id]':userId,
      'payment_intent_data[metadata][purchase_type]':'addon','payment_intent_data[metadata][addon_type]':requested,'payment_intent_data[metadata][cart_attempt]':cartAttemptId};
    selected.forEach((item,i)=>{
      params['line_items['+i+'][quantity]']='1';
      params['line_items['+i+'][price_data][currency]']='usd';
      params['line_items['+i+'][price_data][unit_amount]']=String(item.priceCents);
      params['line_items['+i+'][price_data][product_data][name]']=vip?'AUREVA VIP Upgrade — '+item.name:item.name;
      params['line_items['+i+'][price_data][product_data][description]']=item.description;
    });
    const key=addonLatestKey(eventId,ticketId,requested);
    await payStore.setJSON(key,record); // persist BEFORE contacting Stripe
    let session;
    try{
      session=await stripePost('checkout/sessions',params,checkoutIdempotencyKey('wildones-addon-'+cartAttemptId,params));
    }catch(error){
      // Unknown outcome intentionally retains the marker. Never retry a new
      // charge when Stripe may already have accepted the original request.
      if([400,401,403,404].includes(Number(error.stripeHttpStatus))&&error.stripeCode!=='idempotency_error')await payStore.setJSON(key,{...record,status:'checkout_rejected',updatedAt:new Date().toISOString()});
      return problem('Checkout could not be prepared safely. Reload or contact support.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED',503);
    }
    if(!session?.url||!addonSessionMatches(session,record)||Number(session.amount_total)!==amount||session.currency!=='usd')return problem('Checkout response needs reconciliation.','ADDON_CHECKOUT_RECONCILIATION_REQUIRED',503);
    const saved=await recoverAurevaAddonRecord(session);
    await writeAudit({eventId,action:vip?'vip.upgrade_checkout_created':'addon.checkout_created',actor:'guest',targetType:'ticket',targetId:ticketId,detail:{paymentId:saved.paymentId,addonTypes:types,amountCents:amount}});
    return json({ok:true,checkoutUrl:session.url});
  });
}
