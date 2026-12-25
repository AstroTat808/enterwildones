// AUREVA's static event flag is intentionally false. A marketing/admin display
// must never reinterpret it as the current live authorization. This read-only
// adapter has no authority to open sales, and fails closed on unavailable state.
export async function communitySalesStatus(event,resolveRuntimeEvent){
  try{
    if(event?.eventId!=='aureva-2026'||typeof resolveRuntimeEvent!=='function')throw Error('Missing event or resolver');
    const runtime=await resolveRuntimeEvent(event);
    if(runtime?.eventId===event.eventId&&runtime.ticketSalesOpen===true)
      return {salesOpen:true,salesStatus:'open'};
  }catch{}
  return {salesOpen:false,salesStatus:'closed_or_unverified'};
}
