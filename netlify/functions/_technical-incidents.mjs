// Application create-only technical incident observation history. Separate
// from the legal/safety register. Never writes payments, tickets or sales state.
import { blobStore } from './_blob-store.mjs';
import { digest,validSha } from './_platform-evidence-policy.mjs';
import { INCIDENT_VERSION,ciObservations,summarizeIncident } from './_technical-incident-policy.mjs';
export const TECHNICAL_STORE='wildones-technical-incidents-v1';
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const path=o=>'observation/'+o.fingerprint+'/'+o.observationId;
function verified(record,key){
 if(!record||record.version!==INCIDENT_VERSION||!hash(record.fingerprint)||!hash(record.observationId)||!(validSha(record.sha)||record.sha===null&&record.source==='release-evidence')||key!==path(record)||record.key!==key)return false;
 const {checksum,...body}=record;
 return checksum===digest(body);
}
export async function recordIncidentObservations(scan,{store=blobStore(TECHNICAL_STORE)}={}){
 const observations=ciObservations(scan);
 for(const observation of observations){
  const key=path(observation),body={...observation,key},record={...body,checksum:digest(body)};
  await store.setJSON(key,record,{onlyIfNew:true});
  const saved=await store.get(key,{type:'json',consistency:'strong'});
  if(!verified(saved,key))throw Error('Incident observation archive verification failed');
 }
 return observations.length;
}
export async function listTechnicalIncidents({store=blobStore(TECHNICAL_STORE),page=1,size=20}={}){
 if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(size)||size<1||size>50)throw Error('Invalid incident page');
 const keys=new Set();
 for await(const batch of store.list({prefix:'observation/',paginate:true})){
  if(!Array.isArray(batch.blobs))throw Error('Incomplete incident listing');
  for(const blob of batch.blobs){if(typeof blob.key!=='string'||keys.has(blob.key)||keys.size>=2000)throw Error('Incomplete or excessive incident listing');keys.add(blob.key);}
 }
 const all=[...keys],groups=new Map();
 for(let i=0;i<all.length;i+=12){
  const rows=await Promise.all(all.slice(i,i+12).map(async key=>{
   const r=await store.get(key,{type:'json',consistency:'strong'});if(!verified(r,key))throw Error('Incident archive integrity failure');return r;
  }));
  for(const row of rows){const group=groups.get(row.fingerprint)||[];group.push(row);groups.set(row.fingerprint,group);}
 }
 const incidents=[...groups.values()].map(summarizeIncident).sort((a,b)=>b.lastDetectedAt.localeCompare(a.lastDetectedAt)||a.fingerprint.localeCompare(b.fingerprint));
 return {version:INCIDENT_VERSION,observationCount:all.length,total:incidents.length,page,size,records:incidents.slice((page-1)*size,page*size),coverage:'Recorded verified CI jobs and missing release evidence only. Customer-impact telemetry unavailable until separately verified sources are integrated.'};
}
