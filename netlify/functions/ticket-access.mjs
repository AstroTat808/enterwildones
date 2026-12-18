import { accountSecurityEnabled,accountAllowed } from './_password-store.mjs';
import { rewardsEnabled,quoteCredit,discountedAdmission } from './_cycle-rewards.mjs';
import { readVerifiedPassportSession } from './_passport-auth.mjs';
import { runtimeEvent } from './_sales-control.mjs';
import { disclosureInfo } from './_waiver-evidence.mjs';
import { blobStore } from './_blob-store.mjs';
import { addonCatalog, publicAddon, aurevaVipOffer } from './_addons.mjs';
import { resolveEvent,toPublicEvent } from './_events.mjs';
import { readInviteAccess } from './_invitations.mjs';
import { checkoutAllowed } from './_checkout-access.mjs';
import { communityInvitationAllowed } from './_community.mjs';
import { existingTicketForInvitation,loadInvitation,currentTicketOffer } from './_payments.mjs';
import { json } from './_response.mjs';
import { STORES } from './_stores.mjs';

const businessHandler = async(req)=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405);
  const url=new URL(req.url);
  const event=await runtimeEvent(resolveEvent({eventId:url.searchParams.get('eventId'),slug:url.searchParams.get('event')}));
  if(!event)return json({error:'Event not found.'},404);
  const access=readInviteAccess(req,event.eventId);
  if(!access)return json({error:'Invitation access is missing or expired.',eligible:false},401);
  const invitation=await loadInvitation(event.eventId,access.invitationId);
  if(!invitation||invitation.userId!==access.userId||invitation.applicationId!==access.applicationId)return json({error:'Invitation access does not match this event.',eligible:false},403);
  const user=await blobStore(STORES.users).get(access.userId,{type:'json'}).catch(()=>null);
  if(accountSecurityEnabled()&&!await accountAllowed(user))return json({error:'Account access is unavailable.'},403);
  if(!await communityInvitationAllowed(invitation,user))return json({error:'Membership access is not available.'},403);
  const trustedEmail=user?.status==='active'?user.email:null;
  const existing=await existingTicketForInvitation(event.eventId,invitation.invitationId),offer=currentTicketOffer(event.eventId);
  const purchaseAvailable=checkoutAllowed(event,invitation,trustedEmail);
  let credit=0;const passport=rewardsEnabled()?await readVerifiedPassportSession(req):null;
  if(rewardsEnabled()&&offer?.priceCents&&user?.status==='active'){
    const earned=await quoteCredit(user,offer.priceCents,invitation);
    if(earned&&(passport?.userId!==user.userId||passport?.email!==user.email))return json({error:'Sign in to your Passport to claim your earned $20 admission credit before purchasing.',eligible:false},401);
    credit=earned;
  }
  return json({
    event:toPublicEvent(event),
    eligible:purchaseAvailable&&invitation.status==='redeemed'&&Number(invitation.maxTickets||1)===1&&!existing,
    purchaseAvailable,
    commissioningAccess:purchaseAvailable&&!event.ticketSalesOpen,
    priceCents:offer?.priceCents?discountedAdmission(offer.priceCents,credit):null,
    admissionGrossCents:offer?.priceCents||null,rewardCreditCents:credit,
    currency:'usd',
    waiverDisclosure:disclosureInfo(event.eventId),
    vip:aurevaVipOffer(event.eventId,offer?.priceCents?discountedAdmission(offer.priceCents,credit):null),
    addons:addonCatalog(event.eventId).filter(item=>item.enabled).map(publicAddon),
    offer:offer?{phase:offer.phase,name:offer.name,priceCents:offer.priceCents,startsAt:offer.startsAt,endsAt:offer.endsAt,next:offer.next||null}:null,
    invitation:{invitationId:invitation.invitationId,status:invitation.status,maxTickets:invitation.maxTickets},
    existingTicketId:existing?.ticketId||null
  });
};
export const config={path:'/api/ticket/access'};

import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
