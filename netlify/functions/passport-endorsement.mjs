import { env } from './_env.mjs';
import { rewardsEnabled,issueEndorsement } from './_cycle-rewards.mjs';
import { currentMembership } from './_community.mjs';
import { readVerifiedPassportSession,findUserByEmail } from './_passport-auth.mjs';
import { normalizedEmail } from './_stores.mjs';
import { getEvent } from './_events.mjs';
import { trackedEmail } from './_email-service.mjs';
import { renderBrandedNoticeEmail } from './_mail-templates.mjs';
import { endorsementToken } from './_endorsement-token.mjs';
import { json,readBody } from './_response.mjs';
const ORIGIN='https://enterwildones.com';
const businessHandler = async req=>{
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  if(!rewardsEnabled()||new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return json({error:'Endorsements are not available.'},403);
  if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')==='cross-site')return json({error:'Origin not allowed.'},403);
  try{
    const session=await readVerifiedPassportSession(req);
    if(!session)return json({error:'Passport sign-in required.'},401);
    const user=await findUserByEmail(session.email);
    if(!user||user.status!=='active'||user.userId!==session.userId)return json({error:'Passport identity is not active.'},403);
    const member=await currentMembership(user);if(!member.complete)return json({error:'Complete the Master Cycle to endorse a guest.'},403);
    const b=await readBody(req),email=normalizedEmail(b.email),event=getEvent(b.eventId);
    if(!event||!event.ticketSalesOpen||Date.now()>=Date.parse(event.startsAt)||email===user.email||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||b.permission!==true)return json({error:'Choose an open event and a new guest who has agreed to receive the invitation.'},400);
    if(await findUserByEmail(email))return json({error:'This guest is not eligible for a new-member endorsement.'},409);
    const secret=env('WILDONES_PASSPORT_SESSION_SECRET');if(secret.length<32)return json({error:'Endorsement delivery is unavailable.'},503);
    const expiry=new Date(Math.min(Date.now()+7*86400000,Date.parse(event.startsAt))).toISOString();
    const grant=await issueEndorsement({user,member,email,event,expiresAt:expiry});
    const link=ORIGIN+'/endorsement/claim?token='+encodeURIComponent(endorsementToken(grant.endorsement_id,secret));
    const mail=renderBrandedNoticeEmail({event,name:'Future Wild One',title:'You have been endorsed',subject:'Your exclusive Wild Ones guest invitation',introduction:'A Master Cycle Ambassador has endorsed you.',message:'You can claim your personal invitation and purchase admission without the standard Request Access application.',actionUrl:link,actionLabel:'Claim Guest Access',note:'This single-use invitation is linked to your email, expires before the event, and does not reserve or pay for a ticket.'});
    const send=await trackedEmail({eventId:event.eventId,kind:'guest_endorsement',to:email,subject:mail.subject,text:mail.text,html:mail.html,key:'wildones-endorsement-'+grant.endorsement_id,sourceId:grant.endorsement_id,retryable:true});
    return json({ok:true,deliveryAccepted:send.sent===true,message:send.sent?'Guest invitation submitted for delivery.':'Endorsement reserved; email delivery is not confirmed. Retry with the same guest or contact support.'},send.sent?200:202);
  }catch{return json({error:'Endorsement could not be issued safely. An existing endorsement may already be reserved.'},409);}
};
export const config={path:'/api/passport/endorsement'};

import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
