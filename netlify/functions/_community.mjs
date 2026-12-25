import { claimedEndorsement } from './_cycle-rewards.mjs';
import { blobStore } from './_blob-store.mjs';
import { env } from './_env.mjs';
import { listEvents } from './_events.mjs';
import { STORES,eventKey,sha256,emailIndexKey,phoneIndexKey,normalizedEmail,normalizedPhone,eventEmailIndexKey,eventPhoneIndexKey } from './_stores.mjs';
import { membership,validAttendance,foundingRecognition } from './_community-policy.mjs';
import { writeAudit } from './_audit.mjs';
export const LEGACY_STORE='wildones-legacy-community';
export function communityEnabled(){return env('WILDONES_COMMUNITY_ENABLED')==='true';}
export function importEnabled(){return globalThis.Netlify?.context?.deploy?.context==='production'&&env('WILDONES_LEGACY_IMPORT_ENABLED')==='true';}
export async function legacyFor(userId){return blobStore(LEGACY_STORE).get('member/'+userId,{type:'json'});}
export async function legacyRecognitionFor(user,record){
  if(!record?.sourceId||!user?.userId)return null;
  const claim=await blobStore(LEGACY_STORE).get('source/'+sha256(record.sourceId),{type:'json'});
  return foundingRecognition(user,record,claim);
}
export async function recordsFor(storeName,eventId,userId){
  const store=blobStore(storeName),out=[];
  const listed=await store.list({prefix:eventId+'/'});
  for(const {key} of listed.blobs||[]){const record=await store.get(key,{type:'json'});if(record?.eventId===eventId&&record.userId===userId)out.push(record);}
  return out;
}
export async function currentMembership(user){
  if(!communityEnabled()||user?.status!=='active')return membership([],null);
  const events=await Promise.all(listEvents({includeHidden:true}).map(async event=>{
    const [tickets,checkins]=await Promise.all([recordsFor(STORES.tickets,event.eventId,user.userId),recordsFor(STORES.checkins,event.eventId,user.userId)]);
    return {event,verifiedAttendance:tickets.some(t=>validAttendance(event,t,checkins,user.userId))};
  }));
  return membership(events,await legacyFor(user.userId));
}
async function createOnly(store,key,value){
  const existing=await store.get(key,{type:'json'});
  if(existing)return existing;
  const write=await store.setJSON(key,value,{onlyIfNew:true});
  if(write?.modified)return value;
  const latest=await store.get(key,{type:'json'});
  if(!latest)throw new Error('Write conflict');
  return latest;
}
export async function inspectIdentity(row){
  const email=normalizedEmail(row.email),phone=normalizedPhone(row.phone);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||phone.length!==10||!String(row.fullName||'').trim())return {error:'invalid_contact'};
  const indexes=blobStore(STORES.userIndexes),users=blobStore(STORES.users);
  const [e,p]=await Promise.all([indexes.get(emailIndexKey(email),{type:'json'}),indexes.get(phoneIndexKey(phone),{type:'json'})]);
  const deterministic='usr_'+sha256(email).slice(0,32);
  const ids=new Set([e?.userId,p?.userId].filter(Boolean));
  if(ids.size>1)return {error:'identity_conflict'};
  const userId=[...ids][0]||deterministic;
  const [user,other]=await Promise.all([users.get(userId,{type:'json'}),userId!==deterministic?users.get(deterministic,{type:'json'}):Promise.resolve(null)]);
  if(other||(!user&&(e||p))||(user&&(user.email!==email||normalizedPhone(user.phone)!==phone||user.userId!==userId||user.status!=='active')))return {error:'identity_conflict'};
  return {email,phone,userId,user};
}
export async function importIdentity(row,{source='nocturne-2026',endorsementId=null}={}){
  const i=await inspectIdentity(row);if(i.error)throw Error(i.error);
  const now=new Date().toISOString(),users=blobStore(STORES.users),indexes=blobStore(STORES.userIndexes);
  const user=await createOnly(users,i.userId,{userId:i.userId,email:i.email,phone:i.phone,fullName:String(row.fullName).trim().slice(0,120),preferredName:String(row.preferredName||'').trim().slice(0,120),status:'active',createdAt:now,updatedAt:now,source,...(endorsementId?{endorsementId}:{})});
  if(user.userId!==i.userId||user.email!==i.email||normalizedPhone(user.phone)!==i.phone||user.status!=='active')throw Error('identity_conflict');
  for(const key of [emailIndexKey(i.email),phoneIndexKey(i.phone)]){
    const index=await createOnly(indexes,key,{userId:i.userId,createdAt:now});
    if(index.userId!==i.userId)throw Error('identity_conflict');
  }
  const verified=await inspectIdentity(row);if(verified.error||verified.userId!==i.userId)throw Error('identity_conflict');
  return user;
}
export async function ensureCommunityInvitation(event,user){
  if(!event.ticketSalesOpen||Date.now()>=Date.parse(event.startsAt))return null;
  const trusted=(await currentMembership(user)).trusted;
  const endorsement=trusted?null:await claimedEndorsement(user,event);
  if(!trusted&&!endorsement)return null;
  const accessSource=trusted?'verified_community':'ambassador_endorsement';
  const applications=blobStore(STORES.applications),indexes=blobStore(STORES.applicationIndexes),invitations=blobStore(STORES.invitations);
  const email=normalizedEmail(user.email),phone=normalizedPhone(user.phone);
  const identity=await inspectIdentity(user);
  if(identity.error||identity.userId!==user.userId)return null;
  const ek=eventEmailIndexKey(event.eventId,email),pk=eventPhoneIndexKey(event.eventId,phone);
  const [ei,pi]=await Promise.all([indexes.get(ek,{type:'json'}),indexes.get(pk,{type:'json'})]);
  if(ei?.applicationId&&pi?.applicationId&&ei.applicationId!==pi.applicationId)return null;
  const applicationId=ei?.applicationId||pi?.applicationId||'app_'+sha256(event.eventId+'|'+email).slice(0,32);
  const appKey=eventKey(event.eventId,applicationId);
  const existing=await applications.get(appKey,{type:'json'});
  if(existing&&(existing.userId!==user.userId||existing.email!==email||['declined','rejected','revoked','suspended','blocked'].includes(existing.status)||['declined','rejected','revoked','suspended','blocked'].includes(existing.decision)))return null;
  const now=new Date().toISOString();
  const app=await createOnly(applications,appKey,{applicationId,eventId:event.eventId,userId:user.userId,email,phone,fullName:user.fullName,preferredName:user.preferredName,status:'approved',decision:'approved',decidedAt:now,decidedBy:accessSource,createdAt:now,updatedAt:now,accessSource,...(endorsement?{endorsementId:endorsement.endorsement_id}:{})});
  if(app.userId!==user.userId||app.email!==email||['declined','rejected','revoked','suspended','blocked'].includes(app.status)||['declined','rejected','revoked','suspended','blocked'].includes(app.decision))return null;
  for(const key of [ek,pk]){const index=await createOnly(indexes,key,{applicationId,eventId:event.eventId});if(index.applicationId!==applicationId)return null;}
  const invitationId='community_'+sha256(event.eventId+'|'+user.userId).slice(0,32);
  const invitation=await createOnly(invitations,eventKey(event.eventId,invitationId),{invitationId,eventId:event.eventId,applicationId,userId:user.userId,email,label:'Verified Wild Ones member',createdAt:now,expiresAt:event.startsAt,maxTickets:1,status:'redeemed',redeemedAt:now,revokedAt:null,purchaseCount:0,accessSource,...(endorsement?{endorsementId:endorsement.endorsement_id}:{})});
  if(invitation.userId!==user.userId||invitation.applicationId!==applicationId||invitation.email!==email||invitation.revokedAt||invitation.status!=='redeemed')return null;
  await writeAudit({eventId:event.eventId,action:'community.access',actor:'passport',targetType:'invitation',targetId:invitationId});
  return invitation;
}
export async function communityInvitationAllowed(invitation,user){
  if(invitation?.accessSource==='ambassador_endorsement'){
    const event=listEvents({includeHidden:true}).find(e=>e.eventId===invitation.eventId);
    if(!event||!user||user.status!=='active'||user.userId!==invitation.userId||normalizedEmail(user.email)!==invitation.email||invitation.revokedAt||Date.now()>=Date.parse(invitation.expiresAt))return false;
    const endorsement=await claimedEndorsement(user,event);return endorsement?.endorsement_id===invitation.endorsementId;
  }
  if(invitation?.accessSource!=='verified_community')return true;
  return Boolean(user?.status==='active'&&user.userId===invitation.userId&&normalizedEmail(user.email)===invitation.email&&!invitation.revokedAt&&Date.now()<Date.parse(invitation.expiresAt)&&(await currentMembership(user)).trusted);
}
