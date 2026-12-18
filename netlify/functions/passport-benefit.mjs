import {benefits,claimKey,batchKey,read,reserveClaim} from './_benefits.mjs';
import {rewardStore} from './_reward-rules.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,eventKey} from './_stores.mjs';
import {readVerifiedPassportSession} from './_passport-auth.mjs';
import {accountAllowed} from './_password-store.mjs';
import {sameOrigin} from './_security.mjs';
import {json,readBody} from './_response.mjs';
import {getEvent} from './_events.mjs';
import {runtimeEvent} from './_sales-control.mjs';
import {windowAllowed} from './_champion-access.mjs';
import {findRedeemedInvitationForUser} from './_checkout-access.mjs';
import {communityInvitationAllowed} from './_community.mjs';
import {issueCompAdmission} from './_admission-inventory.mjs';
import {makeTicketId} from './_ticket-token.mjs';
import {writeAudit} from './_audit.mjs';
const opts={type:'json',consistency:'strong'};
const conflict=error=>json({error},409);
async function create(store,key,data){
 if(!(await store.setJSON(key,data,{onlyIfNew:true}))?.modified)throw Error('Record already exists');
}
export default async req=>{
 if(req.method!=='POST'||!sameOrigin(req)||globalThis.Netlify?.context?.deploy?.context!=='production')return json({error:'Unavailable.'},403);
 try{
  const session=await readVerifiedPassportSession(req);
  if(!session)return json({error:'Sign in again.'},401);
  const {eventId,kind}=await readBody(req);
  if(!Object.hasOwn(benefits,kind)||typeof eventId!=='string'||!getEvent(eventId)?.eventId)return json({error:'Unknown benefit.'},400);
  const event=await runtimeEvent(getEvent(eventId)),id=session.userId,store=blobStore(rewardStore);
  const user=await read(blobStore(STORES.users),id);
  if(user?.userId!==id||user.email!==session.email||!await accountAllowed(user)||(await read(blobStore('wildones-crm-v1'),'staff/'+id))?.blocked)return json({error:'Access unavailable.'},403);
  const award=await read(store,batchKey(eventId,kind));
  if(!award?.winners.includes(id))return json({error:'No matching award.'},403);
  if(!(Date.now()<Date.parse(kind==='merch'?event.endsAt:event.startsAt)))return conflict('This reward has expired.');
  const key=claimKey(eventId,kind,id),now=new Date().toISOString();
  const indexes=blobStore(STORES.ticketIndexes),tickets=blobStore(STORES.tickets),invites=blobStore(STORES.invitations);
  const userKey=eventKey(eventId,'user/'+id);
  let ticketId=null,fulfill=async()=>{};
  if(kind==='admission'){
   if(!event.ticketSalesOpen||!await windowAllowed(req,event,user,session))return conflict('Wait for your authorized sale window.');
   if(await read(indexes,userKey))return conflict('Admission already exists. Contact guest services.');
   const found=await findRedeemedInvitationForUser(eventId,id,user.email);
   if(!found)return conflict('Redeem your invitation first.');
   const invitationId=found.invitationId,ik=eventKey(eventId,invitationId);
   const previous=await invites.getWithMetadata(ik,opts),i=previous?.data;
   if(!previous?.etag||i.status!=='redeemed'||i.invitationId!==invitationId||i.userId!==id||i.eventId!==eventId||
      !i.applicationId||i.revokedAt||Number(i.purchaseCount||0)!==0||Number(i.maxTickets||1)!==1||
      i.expiresAt&&!(Date.parse(i.expiresAt)>Date.now())||!await communityInvitationAllowed(i,user))return conflict('A valid single admission invitation is required.');
   const app=await read(blobStore(STORES.applications),eventKey(eventId,i.applicationId));
   if(app?.userId!==id||app.eventId!==eventId||app.status!=='approved'||await read(indexes,eventKey(eventId,'invitation/'+invitationId)))return conflict('Check your application and ticket status.');
   ticketId=makeTicketId(event,invitationId);
   fulfill=async()=>{
    const allocation=await issueCompAdmission({eventId,invitationId,userId:id,expiresAt:event.endsAt});
    if(allocation.alreadyIssued)throw Error('Allocation conflict');
    const ref={eventId,ticketId,userId:id,createdAt:now};
    await create(indexes,userKey,ref);
    await create(indexes,eventKey(eventId,'invitation/'+invitationId),ref);
    if(!(await invites.setJSON(ik,{...i,status:'fulfilled',comp:true,purchaseCount:1,fulfilledAt:now,updatedAt:now},{onlyIfMatch:previous.etag}))?.modified)throw Error('Invitation changed');
    await create(tickets,eventKey(eventId,ticketId),{ticketId,eventId,userId:id,invitationId,applicationId:i.applicationId,status:'paid',ticketSource:'comp',loyaltyAward:true,paymentId:null,issuedAt:now,updatedAt:now,checkedInAt:null,waiverSignedAt:null,waiverVersion:null,waiverTextHash:null});
   };
  }
  if(kind==='vip'){
   const ref=await read(indexes,userKey);
   if(!ref?.ticketId)return conflict('An existing ticket is required.');
   ticketId=ref.ticketId;
   const tk=eventKey(eventId,ticketId),snapshot=await tickets.getWithMetadata(tk,opts),t=snapshot?.data;
   if(!snapshot?.etag||t.ticketId!==ticketId||t.eventId!==eventId||t.userId!==id||t.status!=='paid'||t.passType==='vip'||t.loyaltyVip||!(t.ticketSource==='comp'||t.paymentId?.startsWith('cs_live_')))return conflict('A current standard ticket is required.');
   fulfill=async()=>{
    if(!(await tickets.setJSON(tk,{...t,loyaltyVip:true,updatedAt:now},{onlyIfMatch:snapshot.etag}))?.modified)throw Error('Ticket changed');
   };
  }
  await writeAudit({eventId,actor:'passport',action:'loyalty.claim_requested',targetType:'user',targetId:id,detail:{kind,ticketId},strict:true});
  if(!await reserveClaim(store,eventId,kind,id,now))return conflict('Already claimed or in progress. Refresh your wallet.');
  try{
   await fulfill();
   await store.setJSON(key,{status:kind==='merch'?'pickup':'redeemed',at:now,ticketId});
  }catch(error){
   if(['CHECKOUT_IN_PROGRESS','SOLD_OUT','INVENTORY_NOT_COMMISSIONED'].includes(error.code)){
    await store.delete(key);
    return conflict('Admission unavailable. Check capacity or pending checkout before retrying.');
   }
   return conflict('Claim held for staff review. Do not retry.');
  }
  return json({ok:true});
 }catch{return json({error:'Unable to verify reward. Refresh your wallet.'},503)}
};
export const config={path:'/api/passport/benefit'};
