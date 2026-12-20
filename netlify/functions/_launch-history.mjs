// Create-only, event-scoped launch evidence. No deletion, editing or arbitrary
// client-supplied history entries. The digest detects corruption; storage is not
// represented as independently retention-locked unless an archive receipt exists.
import { createHash,randomUUID } from 'node:crypto';
import { blobStore } from './_blob-store.mjs';
import { historicalBlobKeys } from './_historical-ticket-audit.mjs';
import { archiveEvidence } from './_worm-archive.mjs';
import { AUREVA } from './_commissioning-policy.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
export const HISTORY_STORE='wildones-launch-history';
export const HISTORY_TYPES=Object.freeze(['commissioning_certificate','sales_open_requested','sales_open_verified','sales_close_requested','sales_close_verified','sandbox_prepared','sandbox_verified','used_rehearsal_classified','purchase_deferral_approved','purchase_deferral_verified','purchase_deferral_blocked','sales_exception_approved']);
const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
export const historyDigest=value=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const keyFor=(type,id)=>AUREVA+'/'+type+'/'+id;
const production=()=>globalThis.Netlify?.context?.deploy?.context==='production';
const store=()=>blobStore(HISTORY_STORE);
export function historyValid(record,key){
  if(!record||record.eventId!==AUREVA||!HISTORY_TYPES.includes(record.type)||!validId(record.id)||!Number.isFinite(Date.parse(record.createdAt))||key!==keyFor(record.type,record.id))return false;
  const {digest,...body}=record;
  return typeof digest==='string'&&digest===historyDigest(body);
}
export async function appendLaunchHistory(type,details,{id=randomUUID(),archive=false}={}){
  if(!production()||!HISTORY_TYPES.includes(type)||!validId(id)||!details||typeof details!=='object')throw Error('Invalid production launch-history entry.');
  const key=keyFor(type,id),s=store();
  const body={schema:1,id,eventId:AUREVA,type,createdAt:new Date().toISOString(),buildSha:PUBLISHED_BUILD_SHA||null,actor:'authenticated_admin',details:stable(details)};
  const record={...body,digest:historyDigest(body)};
  if(JSON.stringify(record).length>128000)throw Error('Launch evidence exceeds record limit.');
  const result=await s.setJSON(key,record,{onlyIfNew:true});
  const saved=await s.get(key,{type:'json',consistency:'strong'});
  if(!historyValid(saved,key)||historyDigest(saved.details)!==historyDigest(record.details))throw Error('Launch evidence conflicts or failed read-back.');
  if(result?.modified!==true&&saved.type!==type)throw Error('Launch evidence conflict.');
  if(archive){
    // Reuse the configured archive policy. Local verification is not WORM.
    const receipt=await archiveEvidence('launch-history/'+AUREVA+'/'+type+'/'+id,saved);
    if(!receipt?.digest)throw Error('Commissioning evidence archive receipt missing.');
  }
  return saved;
}
const checkRows=x=>Array.isArray(x)?x.slice(0,100).map(v=>({name:String(v.name||'').slice(0,120),ok:v.ok===true,...(Number.isSafeInteger(v.id)?{id:v.id}:{})})):[];
const n=v=>Number.isSafeInteger(v)?v:null;
const ticket=v=>typeof v==='string'&&/^WLD-AUR-TKT-[A-F0-9]{16}$/.test(v)?v:null;
export function certificateSnapshot(state){
  const r=state.report||{},rel=state.release||{},i=r.inventory||{},c=r.counts||{},order=r.controlledOrder||{};
  // Persist only operator evidence, no email addresses, names, auth tokens,
  // raw Stripe payloads, signing secrets or waiver contents.
  return {decision:state.canOpen===true?'GO':'NO-GO',salesOpen:state.salesOpen===true,generatedAt:r.generatedAt||null,
    rehearsalUpdatedAt:state.rehearsalUpdatedAt||null,
    ...(state.salesException?.approved===true?{salesScope:'sales-only',eventAdmissionCertified:false,salesException:{id:state.salesException.id,approvedAt:state.salesException.approvedAt,expiresAt:state.salesException.expiresAt,gateIds:state.salesException.gateIds,ownerAttestation:state.salesException.ownerAttestation,rehearsalUpdatedAt:state.salesException.rehearsalUpdatedAt}}:{}),
    gates:(state.gates||[]).slice(0,200).map(g=>({id:String(g.id).slice(0,120),label:String(g.label).slice(0,160),required:g.required===true,status:String(g.status).slice(0,20)})),
    reasons:(state.reasons||[]).map(v=>String(v).slice(0,300)).slice(0,100),
    report:{deferral:r.deferral?.approved===true?{id:r.deferral.id,approvedAt:r.deferral.approvedAt,expiresAt:r.deferral.expiresAt,orderVerified:false}:null,ready:r.ready===true,orderVerified:r.orderVerified===true,operationalEvidence:r.operationalEvidence===true,auditReady:r.auditReady===true,
      counts:Object.fromEntries(['tickets','payments','invitations','applications','liveStripeSessions','activeSandboxAdmissions','completedReconciliations'].map(k=>[k,n(c[k])])),
      inventory:{ready:i.ready===true,commissioned:i.commissioned===true,capacity:n(i.capacity),issued:n(i.issued),held:n(i.held),remaining:n(i.remaining)},
      controlledOrder:{ticketId:ticket(order.ticketId),stripeVerified:order.stripeVerified===true,participantVerified:order.participantVerified===true,lateWaiverVerified:order.lateWaiverVerified===true,checkedIn:order.checkedIn===true,ledgerVerified:order.ledgerVerified===true,creditsRedeemed:n(order.creditsRedeemed)},
      findingCount:n(r.findingCount),findings:(r.findings||[]).slice(0,100).map(f=>({code:String(f.code||'UNKNOWN').slice(0,120),ticketId:ticket(f.ticketId)}))},
    release:{sha:/^[a-f0-9]{40}$/.test(rel.sha||'')?rel.sha:null,ready:rel.ready===true,workflows:checkRows(rel.workflows),releaseJobs:checkRows(rel.releaseJobs),hosted:checkRows(rel.hosted)}};
}
export async function saveCommissioningCertificate(state){
  return appendLaunchHistory('commissioning_certificate',certificateSnapshot(state),{archive:true});
}
export async function readLaunchHistoryRecord(type,id){
  if(!production()||!HISTORY_TYPES.includes(type)||!validId(id))throw Error('Invalid launch-history lookup.');
  const key=keyFor(type,id),record=await store().get(key,{type:'json',consistency:'strong'});
  if(!historyValid(record,key))throw Error('Launch-history record missing or invalid.');
  return record;
}
export async function listLaunchHistory({type='',page=1,pageSize=30}={}){
  if(!production())throw Error('Launch history is available only on production.');
  if(type&&!HISTORY_TYPES.includes(type))throw Error('Unknown history filter.');
  if(!Number.isInteger(page)||page<1||page>10000)throw Error('Invalid history page.');
  const s=store(),keys=(await historicalBlobKeys(s,AUREVA)).filter(k=>!type||k.startsWith(AUREVA+'/'+type+'/'));
  const records=[];
  // Read all keys to sort by verified record timestamps; never silently truncate.
  // Bound the workload and report an explicit export/scale requirement if exceeded.
  if(keys.length>5000)throw Error('History exceeds the interactive listing limit; records have not been removed.');
  for(let i=0;i<keys.length;i+=12){
    const batch=await Promise.all(keys.slice(i,i+12).map(async key=>{
      const record=await s.get(key,{type:'json',consistency:'strong'});
      if(!historyValid(record,key))throw Error('History integrity verification failed.');
      return record;
    }));
    records.push(...batch);
  }
  records.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
  const size=Math.min(100,Math.max(1,pageSize));
  return {eventId:AUREVA,type,page,pageSize:size,total:records.length,pages:Math.max(1,Math.ceil(records.length/size)),records:records.slice((page-1)*size,page*size)};
}
