// Prepared only for isolated fixture testing until verified individual identity
// and CSRF adapters are available. No HTTP route invokes confirmation, no
// production execution is enabled. All writes target the separate injected
// derived-index store. Immutable source scan records are never modified.
import {digest} from './_platform-evidence-policy.mjs';
import {authorizeProtectedAction} from './_protected-capabilities.mjs';
import {SAFE_FIX_VERSION,SAFE_ACTION,planSafeFix,planRollback,validPlan} from './_safe-fix-policy.mjs';
const prefix='safe-fix-revision/';
const validRecord=(r,revision)=>r?.version===SAFE_FIX_VERSION&&r.revision===revision&&r.checksum===digest(Object.fromEntries(Object.entries(r).filter(([k])=>k!=='checksum')));
const keyFor=n=>prefix+String(n).padStart(12,'0');
async function current(store){
 let latest=null,expected=0;const keys=[];
 for await(const page of store.list({prefix,paginate:true})){
  if(!Array.isArray(page.blobs))throw Error('Incomplete revision history');keys.push(...page.blobs.map(b=>b.key));if(keys.length>2000)throw Error('Revision archive exceeds verification limit');
 }
 for(const key of keys.sort()){
  const n=++expected;if(key!==keyFor(n))throw Error('Missing or duplicate derived revision');
  const row=await store.get(key,{type:'json',consistency:'strong'});if(!validRecord(row,n)||row.previousChecksum!==(latest?.checksum||null)||digest(row.before)!==digest(latest?.after??null))throw Error('Invalid derived revision history');latest=row;
 }
 return {revision:expected,value:latest?.after??null,latest};
}
export async function dryRunSafeFix({store,scan,now=Date.now()}){
 const prior=await current(store);
 return planSafeFix({action:SAFE_ACTION,scan,previous:prior.value,revision:prior.revision,now});
}
export async function dryRunRollback({store,now=Date.now()}){
 const prior=await current(store);if(!prior.latest||prior.latest.action!==SAFE_ACTION)throw Error('No current repair to roll back');return planRollback({record:prior.latest,now});
}
// The fixture-only mode is explicit. Future production integration must be
// separately reviewed and authorized; generic admin credentials are rejected.
export async function confirmSafeFix({request,plan,readSource,store,verifyActor,verifyCsrf,confirmed=false,simulation=false,now=Date.now()}){
 if(globalThis.Netlify?.context?.deploy?.context==='production'||simulation!==true||confirmed!==true||!validPlan(plan,now))throw Error('Protected confirmation disabled or stale');
 const actor=await authorizeProtectedAction({request,capability:plan.action===SAFE_ACTION?'safe-fix.confirm':'safe-fix.rollback',realm:'platform',verifyActor,verifyCsrf,now});
 if(!actor)throw Error('Individually verified actor and CSRF required');
 const prior=await current(store);
 if(prior.latest?.planDigest===plan.planDigest&&prior.latest.actor===actor.id)return prior.latest; // retry, not another action
 if(prior.revision!==plan.revision||digest(prior.value)!==digest(plan.before))throw Error('Stale revision; repeat dry run');
 // Recompute plan from independently fetched immutable scan/latest revision;
 // client-supplied before/after values are never accepted as authority.
 const recomputed=plan.action===SAFE_ACTION
  ?await dryRunSafeFix({store,scan:await readSource(),now:plan.createdAt})
  :await dryRunRollback({store,now:plan.createdAt});
 if(recomputed.planDigest!==plan.planDigest)throw Error('Source or plan changed');
 // One protected repair per actor per five-minute bucket. Atomic create-only
 // revision ensures two different concurrent proposals cannot both commit.
 const rateKey='safe-fix-rate/'+actor.id+'/'+Math.floor(now/300000);
 const grant=await store.setJSON(rateKey,{planDigest:plan.planDigest},{onlyIfNew:true});
 if(grant?.modified!==true){const saved=await store.get(rateKey,{type:'json',consistency:'strong'});if(saved?.planDigest!==plan.planDigest)throw Error('Protected repair rate limit');}
 const revision=prior.revision+1,body={version:SAFE_FIX_VERSION,revision,action:plan.action,planDigest:plan.planDigest,sourceDigest:plan.sourceDigest,before:plan.before,after:plan.after,previousChecksum:prior.latest?.checksum||null,actor:actor.id,realm:'platform',at:new Date(now).toISOString(),reason:plan.action===SAFE_ACTION?'rebuild-derived-summary':'rollback-derived-summary',rescanRequired:true};
 const record={...body,checksum:digest(body)},key=keyFor(revision);
 await store.setJSON(key,record,{onlyIfNew:true});const saved=await store.get(key,{type:'json',consistency:'strong'});
 if(!validRecord(saved,revision)||saved.planDigest!==plan.planDigest||saved.actor!==actor.id)throw Error('Concurrent repair conflict');
 return saved;
}
