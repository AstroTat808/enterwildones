import { createHmac,timingSafeEqual } from 'node:crypto';
import { parseCookies } from './_security.mjs';
import { verifyAdminSession } from './_admin-auth.mjs';
import { sameOrigin } from './_security.mjs';
import { env } from './_env.mjs';
import { json,readBody } from './_response.mjs';
import { blobStore } from './_blob-store.mjs';
import { sha256,normalizedEmail,normalizedPhone } from './_stores.mjs';
import { LEGACY_EVENT,legacyVerified } from './_community-policy.mjs';
import { LEGACY_STORE,inspectIdentity,importIdentity,importEnabled } from './_community.mjs';
import { writeAudit } from './_audit.mjs';
export function parseEnvelope(envelope){
  const secret=env('WILDONES_LEGACY_MIGRATION_SECRET'),payload=envelope?.payload,sig=envelope?.signature;
  if(secret.length<32||typeof payload!=='string'||payload.length>2000000||! /^[a-f0-9]{64}$/.test(String(sig)))throw Error('invalid_export');
  if(!timingSafeEqual(Buffer.from(sig,'hex'),createHmac('sha256',secret).update(payload).digest()))throw Error('invalid_signature');
  const x=JSON.parse(payload);
  if(x.schema!=='wildones.nocturne-2026.v1'||x.sourceEvent!==LEGACY_EVENT||!Array.isArray(x.records)||x.records.length>5000||!Number.isFinite(Date.parse(x.exportedAt)))throw Error('invalid_schema');
  return x;
}
function reviewSignature(session,digest,offset,limit,expires,approvedIds){
  return createHmac('sha256',env('WILDONES_LEGACY_MIGRATION_SECRET')).update(JSON.stringify(['review-v2',sha256(session),digest,offset,limit,expires,approvedIds])).digest('hex');
}
function reviewValid(value,session,digest,offset,limit,approvedIds){
  const [expires,sig]=String(value||'').split('.');
  if(!/^\d+$/.test(expires)||Number(expires)<Date.now()||Number(expires)>Date.now()+1800000||! /^[a-f0-9]{64}$/.test(sig||''))return false;
  return timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(reviewSignature(session,digest,offset,limit,Number(expires),approvedIds),'hex'));
}
export default async req=>{
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  const session=parseCookies(req).wildones_admin||'';
  if(!session||!verifyAdminSession(session)||!sameOrigin(req)||new URL(req.url).origin!=='https://enterwildones.com'||req.headers.get('origin')!=='https://enterwildones.com')return json({error:'Unauthorized.'},403);
  if(!importEnabled())return json({error:'Production legacy migration is disabled.'},403);
  let body,manifest;try{body=await readBody(req);manifest=parseEnvelope(body.export);}catch{return json({error:'Invalid signed legacy export.'},400);}
  if(!['dry-run','apply'].includes(body.action))return json({error:'Invalid action.'},400);
  const digest=sha256(body.export.payload);
  if(body.action==='apply'&&body.confirm!==digest)return json({error:'Confirm the exact reviewed export digest.'},409);
  const counts={},store=blobStore(LEGACY_STORE),results=[];
  const emailCounts=new Map(),idCounts=new Map(),phoneCounts=new Map();
  for(const r of manifest.records){const e=normalizedEmail(r?.email),id=String(r?.sourceId||'');emailCounts.set(e,(emailCounts.get(e)||0)+1);idCounts.set(id,(idCounts.get(id)||0)+1);const phone=normalizedPhone(r?.phone);phoneCounts.set(phone,(phoneCounts.get(phone)||0)+1);}
  const offset=Number(body.offset||0),limit=Number(body.limit||25);
  if(!Number.isInteger(offset)||offset<0||offset>manifest.records.length||!Number.isInteger(limit)||limit<1||limit>50)return json({error:'Invalid batch.'},400);
  const approvedIds=body.action==='apply'?body.approvedIds:[];
  if(body.action==='apply'&&(!Array.isArray(approvedIds)||approvedIds.length>limit||approvedIds.some(x=>typeof x!=='string'||x.length>200)||!reviewValid(body.reviewToken,session,digest,offset,limit,approvedIds)))return json({error:'A fresh server-reviewed dry run is required for this exact batch and eligible record set.'},409);
  for(const raw of manifest.records.slice(offset,offset+limit)){
    const row={...raw,sourceEvent:LEGACY_EVENT},id=String(row.sourceId||'');
    let result='review';
    try{
      if(!id||id.length>200||emailCounts.get(normalizedEmail(row.email))!==1||idCounts.get(id)!==1||phoneCounts.get(normalizedPhone(row.phone))!==1)throw Error('duplicate_or_invalid_source');
      if(!['verified','not_verified','review'].includes(row.attendance)||row.attendance==='verified'&&!legacyVerified(row))throw Error('invalid_attendance');
      if(row.attendance==='review'||row.issues?.length)throw Error('attendance_requires_review');
      const i=await inspectIdentity(row);if(i.error)throw Error(i.error);
      const key='member/'+i.userId,previous=await store.get(key,{type:'json'});
      const sourceKey='source/'+sha256(id),source=await store.get(sourceKey,{type:'json'});
      if(source&&source.userId!==i.userId)throw Error('source_identity_conflict');
      if(previous&&(previous.sourceId!==id||previous.attendance!==row.attendance||previous.checkedInAt!==(row.checkedInAt||null)||previous.revokedAt))throw Error('historical_record_conflict');
      if(body.action==='apply'&&!approvedIds.includes(id)&&!(previous&&source))throw Error('not_approved_in_dry_run');
      if(previous&&source)result='already_imported';
      else if(body.action==='dry-run')result=row.attendance==='verified'?'ready_founding':'ready_approved';
      else {
        const user=await importIdentity(row);
        const record={userId:user.userId,sourceId:id,sourceEvent:LEGACY_EVENT,approvedAt:row.approvedAt||null,attendance:row.attendance,checkedInAt:row.checkedInAt||null,ticketId:row.ticketId||null,marketingOptIn:row.marketingOptIn===true,exportDigest:digest,importedAt:new Date().toISOString(),revokedAt:null};
        const claim=await store.setJSON(sourceKey,{userId:user.userId,sourceId:id,exportDigest:digest},{onlyIfNew:true});
        if(!claim?.modified){const match=await store.get(sourceKey,{type:'json'});if(match?.userId!==user.userId)throw Error('source_identity_conflict');}
        await writeAudit({action:'community.legacy_import_authorized',actor:'admin',targetType:'user',targetId:user.userId,detail:{sourceId:id,exportDigest:digest,attendance:row.attendance},strict:true});
        const write=await store.setJSON(key,record,{onlyIfNew:true});
        if(!write?.modified){const latest=await store.get(key,{type:'json'});if(latest?.sourceId!==id||latest?.attendance!==row.attendance||latest?.checkedInAt!==record.checkedInAt||latest?.revokedAt)throw Error('historical_record_conflict');}
        result=row.attendance==='verified'?'imported_founding':'imported_approved';
      }
    }catch(e){const reason=String(e.message||'');result=/^[a-z_]{3,50}$/.test(reason)?reason:'review';}
    counts[result]=(counts[result]||0)+1;results.push({sourceId:id,result});
  }
  const expires=Date.now()+1800000;
  const reviewedIds=body.action==='dry-run'?results.filter(x=>['ready_founding','ready_approved','already_imported'].includes(x.result)).map(x=>x.sourceId):[];
  const reviewToken=body.action==='dry-run'?expires+'.'+reviewSignature(session,digest,offset,limit,expires,reviewedIds):null;
  return json({ok:true,action:body.action,digest,total:manifest.records.length,offset,nextOffset:offset+limit<manifest.records.length?offset+limit:null,counts,results,reviewToken,approvedIds:reviewedIds});
};
export const config={path:'/api/admin/legacy-migration'};
