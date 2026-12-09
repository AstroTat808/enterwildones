import { isAdmin } from './_admin-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { listEvents,toPublicEvent } from './_events.mjs';
import { json } from './_response.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { historicalBlobKeys } from './_historical-ticket-audit.mjs';
import { paymentRevenueSummary,vipSummary } from './_vip-reporting.mjs';

async function records(storeName,eventId){
  const store=blobStore(storeName),keys=await historicalBlobKeys(store,eventId),out=[];
  for(const key of keys){
    if(storeName===STORES.payments&&key.slice(eventId.length+1).includes('/'))continue; // checkout-latest and cart aliases are not sales
    const value=await store.get(key,{type:'json'});
    if(!value||value.eventId!==eventId)throw new Error('Incomplete event reporting record.');
    if(storeName===STORES.payments&&(!value.paymentId||key!==eventKey(eventId,value.paymentId)))continue;
    out.push(value);
  }
  return out;
}
export default async(req)=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405);
  if(!isAdmin(req))return json({error:'Unauthorized.'},401);
  try{
    const events=[],totals={applications:0,approved:0,tickets:0,checkedIn:0,admissionRevenueCents:0,addonRevenueCents:0,drinkCreditsRedeemed:0};
    for(const event of listEvents({includeHidden:true})){
      const [applications,tickets,payments,entitlements]=await Promise.all([records(STORES.applications,event.eventId),records(STORES.tickets,event.eventId),records(STORES.payments,event.eventId),records(STORES.entitlements,event.eventId)]);
      const revenue=paymentRevenueSummary(payments);
      const row={event:toPublicEvent(event),applications:applications.length,approved:applications.filter(x=>x.status==='approved'||x.decision==='approved'||x.decision==='public_sale').length,
        tickets:tickets.filter(x=>['paid','checked_in'].includes(x.status)).length,checkedIn:tickets.filter(x=>x.status==='checked_in'||x.checkedInAt).length,
        ...revenue,drinkPackages:entitlements.filter(x=>x.addonType==='drink_package'&&x.status==='active').length,
        lateStayPasses:entitlements.filter(x=>x.addonType==='late_stay'&&x.status==='active').length,
        drinkCreditsRedeemed:entitlements.filter(x=>x.addonType==='drink_package').reduce((n,x)=>n+Number(x.creditsRedeemed||0),0),
        ...(event.eventId==='aureva-2026'?{vip:vipSummary(event.eventId,tickets,payments,entitlements)}:{})};
      for(const k of Object.keys(totals))totals[k]+=Number(row[k]||0);
      events.push(row);
    }
    return json({totals,events,vip:events.find(x=>x.event.eventId==='aureva-2026')?.vip||null,generatedAt:new Date().toISOString()});
  }catch(error){console.error('Master reporting requires reconciliation',{message:error.message});return json({error:'Reporting records could not be verified. Reload before using these figures.'},503);}
};
export const config={path:'/api/admin/overview'};
