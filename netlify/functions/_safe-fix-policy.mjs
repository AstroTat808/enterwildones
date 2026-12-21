// Reversible repair of our own derived Admin scan summary only. No source
// evidence, guest, ticket, payment, sales, config, secret, or CI write targets.
import {digest,validSha} from './_platform-evidence-policy.mjs';
import {validRecord} from './_platform-evidence.mjs';
export const SAFE_FIX_VERSION='safe-derived-index-v1';
export const SAFE_ACTION='rebuild-derived-scan-summary';
const target='derived/admin-scan-summary';
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
function indexRecord(value){
 if(value===null)return null;
 if(!value||typeof value!=='object'||!hash(value.scanDigest)||!['GO','NO-GO','PENDING'].includes(value.decision)||!(validSha(value.sha)||value.sha===null))throw Error('Invalid previous derived index');
 // Reject unsupported fields rather than copying arbitrary content.
 if(Object.keys(value).sort().join(',')!=='decision,scanDigest,sha')throw Error('Unexpected derived index fields');
 return {scanDigest:value.scanDigest,decision:value.decision,sha:value.sha};
}
export function planSafeFix({action,scan,previous=null,revision=0,now=Date.now()}){
 if(action!==SAFE_ACTION||!Number.isSafeInteger(revision)||revision<0||!Number.isSafeInteger(now))throw Error('Action is not allowlisted');
 if(!scan||scan.kind!=='admin-interface-scan'||!scan.key?.startsWith('scan/')||!validRecord(scan,scan.key)||!['GO','NO-GO','PENDING'].includes(scan.release?.decision)||!(validSha(scan.sha)||scan.sha===null))throw Error('Verified source scan is required');
 const before=indexRecord(previous),after=indexRecord({scanDigest:scan.digest,decision:scan.release.decision,sha:scan.sha});
 const body={version:SAFE_FIX_VERSION,action,target,revision,before,after,sourceDigest:scan.digest,createdAt:now,expiresAt:now+300000,changes:digest(before)!==digest(after),scope:'platform',effect:'Derived display summary only; does not change or certify source evidence.'};
 return {...body,planDigest:digest(body)};
}
export function planRollback({record,now=Date.now()}){
 if(!record||record.version!==SAFE_FIX_VERSION||record.action!==SAFE_ACTION||!Number.isSafeInteger(record.revision)||record.revision<1||!hash(record.checksum)||record.checksum!==digest(Object.fromEntries(Object.entries(record).filter(([k])=>k!=='checksum'))))throw Error('Verified prior repair record required');
 const before=indexRecord(record.after),after=indexRecord(record.before);
 const body={version:SAFE_FIX_VERSION,action:'rollback-derived-scan-summary',target,revision:record.revision,before,after,sourceDigest:record.sourceDigest,createdAt:now,expiresAt:now+300000,changes:digest(before)!==digest(after),scope:'platform',effect:'Restore previous derived display summary; source evidence remains unchanged.'};
 return {...body,planDigest:digest(body)};
}
export function validPlan(plan,now=Date.now()){
 if(!plan||plan.version!==SAFE_FIX_VERSION||plan.target!==target||plan.scope!=='platform'||![SAFE_ACTION,'rollback-derived-scan-summary'].includes(plan.action)||!Number.isSafeInteger(plan.revision)||plan.revision<0||!hash(plan.sourceDigest)||!Number.isSafeInteger(plan.createdAt)||plan.createdAt>now||plan.expiresAt!==plan.createdAt+300000||now>plan.expiresAt||plan.changes!==true)return false;
 try{indexRecord(plan.before);indexRecord(plan.after);const {planDigest,...body}=plan;return hash(planDigest)&&planDigest===digest(body);}catch{return false;}
}
