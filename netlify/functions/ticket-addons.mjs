import { disclosureInfo } from './_waiver-evidence.mjs';
import { addonCatalog,publicAddon,aurevaVipUpgrade } from './_addons.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { getEvent,toPublicEvent } from './_events.mjs';
import { loadTicket } from './_payments.mjs';
import { verifyTicketToken } from './_ticket-token.mjs';
import { json } from './_response.mjs';

const businessHandler = async(req)=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405);
  const url=new URL(req.url),token=String(url.searchParams.get('token')||''),parsed=verifyTicketToken(token);
  if(!parsed)return json({error:'Invalid ticket.'},400);
  const ticket=await loadTicket(parsed.eventId,parsed.ticketId);
  if(!ticket||ticket.userId!==parsed.userId||!['paid','checked_in'].includes(ticket.status))return json({error:'This ticket is inactive.'},403);
  const event=getEvent(parsed.eventId),catalog=addonCatalog(parsed.eventId),addons=[],records=[];
  const store=blobStore(STORES.entitlements);
  try{
    for(const item of catalog){
      // A storage failure is not evidence that an entitlement is absent.
      const entitlement=await store.get(eventKey(parsed.eventId,`${parsed.ticketId}/${item.addonType}`),{type:'json'});
      if(entitlement){
        if(entitlement.eventId!==parsed.eventId||entitlement.ticketId!==parsed.ticketId||entitlement.userId!==parsed.userId||entitlement.addonType!==item.addonType)return json({error:'Add-on identity requires administrator review.'},409);
        records.push(entitlement);
      }
      if(!item.enabled&&!entitlement)continue;
      const active=entitlement?.status==='active';
      const ended=Date.now()>=Date.parse(event.endsAt);
      addons.push({...publicAddon(item),purchased:active,status:active?'active':entitlement?'protected':item.enabled&&!ended?'available':'coming_soon',entitlement:active?{status:entitlement.status,creditsPurchased:entitlement.creditsPurchased||null,creditsRedeemed:entitlement.creditsRedeemed||0,creditsRemaining:entitlement.creditsRemaining??null,wristbandActivatedAt:entitlement.wristbandActivatedAt||null,departureTime:entitlement.departureTime||null}:null});
    }
  }catch{return json({error:'Add-on records could not be verified safely. Reload before purchasing.'},503);}
  return json({event:toPublicEvent(event),ticketId:ticket.ticketId,waiverDisclosure:disclosureInfo(parsed.eventId),addons,vipUpgrade:aurevaVipUpgrade(parsed.eventId,ticket,records,catalog)});
};
export const config={path:'/api/ticket/addons'};

import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
