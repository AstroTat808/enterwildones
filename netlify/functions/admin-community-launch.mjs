import { createHmac,timingSafeEqual } from 'node:crypto';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { env } from './_env.mjs';
import { json,readBody } from './_response.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,sha256,eventKey,eventEmailIndexKey,eventPhoneIndexKey } from './_stores.mjs';
import { parseEnvelope } from './admin-legacy-migration.mjs';
import { LEGACY_STORE,communityEnabled,inspectIdentity } from './_community.mjs';
import { legacyVerified } from './_community-policy.mjs';
import { findUserByEmail } from './_passport-auth.mjs';
import { accountAllowed,accountSecurityEnabled } from './_password-store.mjs';
import { rewardsEnabled } from './_cycle-rewards.mjs';
import { getEvent } from './_events.mjs';
import { runtimeEvent } from './_sales-control.mjs';
import { communitySalesStatus } from './_community-sales-status.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
import readiness from './admin-readiness.mjs';
import { writeAudit } from './_audit.mjs';
import { completeBatchCoverage,launchBlockers } from './_community-launch-policy.mjs';
const ORIGIN='https://enterwildones.com',EVENT='aureva-2026',LIMIT=25;
const sign=(session,digest,batch)=>createHmac('sha256',env('WILDONES_LEGACY_MIGRATION_SECRET')).update(JSON.stringify(['community-launch-v1',sha256(session),digest,batch])).digest('hex');
function verify(session,digest,proof){
 if(!proof||typeof proof!=='object'||typeof proof.signature!=='string'||!/^[a-f0-9]{64}$/.test(proof.signature))return false;
 const {signature,...batch}=proof;
 if(!Number.isFinite(batch.expires)||batch.expires<Date.now()||batch.expires>Date.now()+1800000||!Array.isArray(batch.audience)||batch.audience.length>LIMIT||batch.audience.some(x=>!x||typeof x.userId!=='string'||!/^[a-f0-9]{64}$/.test(x.emailHash)))return false;
 return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(sign(session,digest,batch),'hex'));
}
async function inspect(row){
 const i=await inspectIdentity(row);
 if(i.error||!i.user||row.attendance==='review'||row.issues?.length)return {verified:false,reason:'source_or_identity_exception'};
 const user=await findUserByEmail(row.email);
 if(!user||user.userId!==i.userId)return {verified:false,reason:'passport_index_missing'};
 const store=blobStore(LEGACY_STORE),[source,record]=await Promise.all([store.get('source/'+sha256(String(row.sourceId)),{type:'json'}),store.get('member/'+user.userId,{type:'json'})]);
 if(!source||source.userId!==user.userId||!record||record.sourceId!==String(row.sourceId)||record.attendance!==row.attendance||record.checkedInAt!==(row.checkedInAt||null)||record.ticketId!==(row.ticketId||null)||record.revokedAt)return {verified:false,reason:'historical_record_missing_or_changed'};
 if(row.attendance!=='verified')return {verified:true,founding:false};
 if(!legacyVerified(record)||!await accountAllowed(user))return {verified:false,reason:'founding_or_account_not_verified'};
 const indexes=blobStore(STORES.applicationIndexes),[ei,pi]=await Promise.all([indexes.get(eventEmailIndexKey(EVENT,i.email),{type:'json'}),indexes.get(eventPhoneIndexKey(EVENT,i.phone),{type:'json'})]);
 if(ei?.applicationId&&pi?.applicationId&&ei.applicationId!==pi.applicationId)return {verified:false,reason:'aureva_application_conflict'};
 const applicationId=ei?.applicationId||pi?.applicationId;
 if(applicationId){
  const app=await blobStore(STORES.applications).get(eventKey(EVENT,applicationId),{type:'json'});
  if(!app||app.userId!==user.userId||app.email!==user.email||['declined','rejected','revoked','suspended','blocked'].includes(app.status)||['declined','rejected','revoked','suspended','blocked'].includes(app.decision))return {verified:false,reason:'aureva_access_requires_review'};
 }
 return {verified:true,founding:true,audience:row.marketingOptIn===true&&record.marketingOptIn===true?{userId:user.userId,emailHash:sha256(user.email)}:null};
}
export default async req=>{
 if(req.method!=='POST')return json({error:'Method not allowed.'},405);
 const session=parseCookies(req).wildones_admin||'';
 if(!verifyAdminSession(session)||new URL(req.url).origin!==ORIGIN||req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')==='cross-site'||globalThis.Netlify?.context?.deploy?.context!=='production')return json({error:'Published production administrator session required.'},403);
 try{
  const b=await readBody(req),manifest=parseEnvelope(b.export),digest=sha256(b.export.payload);
  if(b.action==='verify'){
   const offset=Number(b.offset||0);
   if(!Number.isInteger(offset)||offset<0||offset>=manifest.records.length||offset%LIMIT!==0)return json({error:'Invalid verification batch.'},400);
   const ids=new Map(),emails=new Map();
   for(const row of manifest.records){const id=String(row?.sourceId||''),email=String(row?.email||'').trim().toLowerCase();ids.set(id,(ids.get(id)||0)+1);emails.set(email,(emails.get(email)||0)+1);}
   const rows=manifest.records.slice(offset,offset+LIMIT),results=[],audience=[];
   for(const row of rows){
    const id=String(row?.sourceId||''),email=String(row?.email||'').trim().toLowerCase();
    let result;try{result=!id||ids.get(id)!==1||emails.get(email)!==1?{verified:false,reason:'duplicate_source'}:await inspect(row);}catch{result={verified:false,reason:'verification_unavailable'};}
    if(result.audience)audience.push(result.audience);
    results.push({sourceId:id,verified:result.verified,founding:result.founding===true,reason:result.reason||null});
   }
   const verified=results.filter(r=>r.verified).length,batch={offset,count:rows.length,verified,exceptions:rows.length-verified,founding:results.filter(r=>r.founding).length,audience,expires:Date.now()+1800000};
   return json({ok:true,digest,total:manifest.records.length,nextOffset:offset+LIMIT<manifest.records.length?offset+LIMIT:null,results,proof:{...batch,signature:sign(session,digest,batch)}});
  }
  if(b.action!=='authorize')return json({error:'Unknown launch action.'},400);
  if(b.confirmation!=='AUTHORIZE FOUNDING CAMPAIGN'||b.digest!==digest)return json({error:'Explicit authorization and reviewed export required.'},409);
  const proofs=b.proofs;
  if(!completeBatchCoverage(proofs,manifest.records.length,LIMIT)||!proofs.every(p=>verify(session,digest,p)))return json({error:'Verify every batch in this administrator session before authorizing.'},409);
  const verified=proofs.reduce((n,p)=>n+p.verified,0),exceptions=proofs.reduce((n,p)=>n+p.exceptions,0),audience=proofs.flatMap(p=>p.audience);
  if(new Set(audience.map(x=>x.userId)).size!==audience.length||new Set(audience.map(x=>x.emailHash)).size!==audience.length)return json({error:'Duplicate campaign identity detected.'},409);
  const readyResponse=await readiness(new Request(ORIGIN+'/api/admin/readiness?eventId='+EVENT,{headers:{cookie:req.headers.get('cookie')||''}}));
  const ready=readyResponse.ok?await readyResponse.json():{};
  const sales=await communitySalesStatus(getEvent(EVENT),runtimeEvent);
  const releaseSha=env('COMMIT_REF')===PUBLISHED_BUILD_SHA?PUBLISHED_BUILD_SHA:null,certifiedSha=env('WILDONES_COMMUNITY_CERTIFIED_SHA');
  const blockers=launchBlockers({releaseSha,certifiedSha,community:communityEnabled(),rewards:rewardsEnabled(),accountSecurity:accountSecurityEnabled(),salesOpen:sales.salesOpen,launchReady:ready.launchReady===true,inventoryReady:ready.inventory?.ready===true,capacity:ready.inventory?.capacity,remaining:ready.inventory?.remaining,emailReady:Boolean(env('RESEND_API_KEY')&&env('WILDONES_EMAIL_FROM')),total:manifest.records.length,verified,exceptions,audience:audience.length});
  if(blockers.length)return json({error:'Campaign authorization blocked.',blockers},409);
  const audienceDigest=sha256(JSON.stringify(audience.slice().sort((x,y)=>x.userId.localeCompare(y.userId))));
  const authorizationId=sha256(JSON.stringify([EVENT,releaseSha,digest,audienceDigest,'founding-v1']));
  const store=blobStore('wildones-community-launch');
  const record={authorizationId,eventId:EVENT,releaseSha,manifestDigest:digest,audienceDigest,verified,exceptions,recipientCount:audience.length,audience,template:'founding-v1',state:'authorized_not_sent',createdAt:new Date().toISOString()};
  const old=await store.get(authorizationId,{type:'json'});if(old)return json({ok:true,authorizationId,recipientCount:old.recipientCount,state:old.state});
  await writeAudit({eventId:EVENT,action:'community.campaign_authorized',actor:'admin',targetType:'campaign',targetId:authorizationId,detail:{releaseSha,digest,audienceDigest,recipientCount:audience.length},strict:true});
  const claim=await store.setJSON(authorizationId,record,{onlyIfNew:true});if(!claim?.modified&&!await store.get(authorizationId,{type:'json'}))throw Error('Authorization not stored.');
  return json({ok:true,authorizationId,recipientCount:audience.length,state:'authorized_not_sent'});
 }catch{return json({error:'Launch verification unavailable; no campaign was sent.'},503);}
};
export const config={path:'/api/admin/community-launch'};
