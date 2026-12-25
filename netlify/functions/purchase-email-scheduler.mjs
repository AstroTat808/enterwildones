// All four realms share the existing transactional sender and delivery ledger.
// Never send campaigns, reopen sales, or reissue admissions from this scheduler.
import {listEvents} from './_events.mjs';
import {env} from './_env.mjs';
import {retryPurchaseOutbox} from './_email-service.mjs';
export default async()=>{
  if(env('WILDONES_EMAIL_AUTOMATION_ENABLED')!=='true')return new Response('Purchase email automation disabled',{status:200});
  const outcomes=await Promise.all(listEvents({includeHidden:true}).map(async event=>{
    try{return {eventId:event.eventId,...await retryPurchaseOutbox(event.eventId,2)};}
    catch{return {eventId:event.eventId,error:'retry_unavailable'};}
  }));
  return Response.json({outcomes},{headers:{'Cache-Control':'no-store'}});
};
export const config={schedule:'*/15 * * * *'};
