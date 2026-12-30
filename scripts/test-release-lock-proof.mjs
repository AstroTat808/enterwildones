import test from 'node:test';
import assert from 'node:assert/strict';
import {SITE_ID} from '../netlify/functions/_release-target.mjs';
import {challenge,newChallenge,challengeDigest,inspectProvider,verifyRunEvidence,fetchRunEvidence,WORKFLOW,MAX_AGE} from './release-lock-proof.mjs';
const now=Date.parse('2026-12-30T16:01:00.000Z');
const iso=n=>new Date(n).toISOString();
const c={stage:'before-build',nonce:'1'.repeat(64),candidateSha:'a'.repeat(40),candidateDeployId:'2'.repeat(24),incumbentSha:'b'.repeat(40),incumbentDeployId:'3'.repeat(24),issuedAt:iso(now-60000)};
const digest=challengeDigest(c,now);
const trust={workflowId:20,repositoryId:1363495197,reviewedHeadSha:c.candidateSha};
const run={id:11,workflow_id:20,repository:{id:trust.repositoryId},head_repository:{id:trust.repositoryId},head_sha:c.candidateSha,head_branch:'main',event:'workflow_dispatch',path:WORKFLOW,status:'completed',conclusion:'success',run_attempt:1,display_title:'Provider lock / '+digest,run_started_at:iso(now-50000),updated_at:iso(now-1000)};
const job={id:21,run_id:11,run_attempt:1,head_sha:c.candidateSha,name:'Read exact provider lock',status:'completed',conclusion:'success',started_at:iso(now-40000),completed_at:iso(now-2000),steps:[{name:'Attest exact lock '+digest,status:'completed',conclusion:'success',started_at:iso(now-30000),completed_at:iso(now-10000)}]};
const incumbent={id:c.incumbentDeployId,site_id:SITE_ID,context:'production',branch:'main',state:'ready',commit_ref:c.incumbentSha,locked:true};
const candidate={id:c.candidateDeployId,site_id:SITE_ID,context:'production',branch:'main',state:'building',commit_ref:c.candidateSha,published_at:null};
const response=body=>({ok:true,json:async()=>body});
function fixture({prior=incumbent,rows=[candidate],ready=[],newPointer=false,nowFn=()=>now}={}){
  let pointerReads=0;
  const read=async path=>{
    if(path==='/sites/'+SITE_ID){
      pointerReads++;
      return {id:SITE_ID,published_deploy:{id:newPointer&&pointerReads>=3?'4'.repeat(24):prior.id}};
    }
    if(path.startsWith('/deploys/'))return prior;
    if(path.includes('state=ready'))return ready;
    if(path.includes('per_page=20'))return rows;
    throw Error('unexpected path');
  };
  return {read,clock:nowFn,fetcher:async()=>response({siteId:SITE_ID,deployId:c.candidateDeployId,sha:c.candidateSha,context:'production',published:false})};
}
test('canonical challenge unique and bound to phase, SHA, deploys and nonce',()=>{
  assert.notEqual(newChallenge(c,now).nonce,newChallenge(c,now).nonce);
  assert.equal(challengeDigest(challenge(c,now),now),digest);
  for(const delta of [{stage:'after-build'},{nonce:'9'.repeat(64)},{candidateSha:'c'.repeat(40)},{candidateDeployId:'6'.repeat(24)},{incumbentDeployId:'7'.repeat(24)}])
    assert.notEqual(challengeDigest({...c,...delta},now),digest);
});
for(const [label,delta] of Object.entries({expired:{issuedAt:iso(now-MAX_AGE-1)},future:{issuedAt:iso(now+1)},stage:{stage:'publish'},sameSha:{candidateSha:c.incumbentSha},sameDeploy:{candidateDeployId:c.incumbentDeployId},wrongSite:{siteId:'bad'},wrongSchema:{schema:2},badNonce:{nonce:'a'}}))
  test('reject '+label,()=>assert.throws(()=>challenge({...c,...delta},now),/LOCK_CHALLENGE/));
test('before and after build inspect locked incumbent twice',async()=>{
  for(const stage of ['before-build','after-build'])assert.equal(await inspectProvider({...c,stage},fixture()),challengeDigest({...c,stage},now));
});
for(const [label,options] of Object.entries({unlocked:{prior:{...incumbent,locked:false}},unknownLock:{prior:{...incumbent,locked:null}},changedPointer:{newPointer:true},wrongCandidate:{rows:[{...candidate,id:'8'.repeat(24)}]},duplicate:{rows:[candidate,candidate]},alreadyPublished:{rows:[{...candidate,published_at:iso(now)}]},wrongState:{rows:[{...candidate,state:'ready'}]},priorReady:{ready:[{...candidate,state:'ready'}]},expiredDuringRead:{nowFn:(()=>{let i=0;return ()=>i++?now+MAX_AGE:now;})()}}))
  test('provider fails closed: '+label,async()=>assert.rejects(inspectProvider(c,fixture(options))));
test('handoff independently verifies exact unique ready candidate and runtime',async()=>{
  const h={...c,stage:'handoff'}, row={...candidate,state:'ready'};
  assert.equal(await inspectProvider(h,fixture({rows:[row],ready:[row]})),challengeDigest(h,now));
  const f=fixture({rows:[row],ready:[row]});f.fetcher=async()=>response({siteId:SITE_ID,deployId:c.candidateDeployId,sha:c.candidateSha,context:'production',published:true});
  await assert.rejects(inspectProvider(h,f),/LOCK_RUNTIME_IDENTITY_CHANGED/);
  await assert.rejects(inspectProvider(h,fixture({rows:[row],ready:[row,row]})),/AMBIGUOUS_EXACT_DEPLOY/);
});
test('exact GitHub evidence passes only with independent reviewed trust',()=>{
  assert.equal(verifyRunEvidence(c,{run,jobs:[job],trust,now}).digest,digest);
  assert.throws(()=>verifyRunEvidence(c,{run,jobs:[job],trust:undefined,now}),/LOCK_TRUST_UNVERIFIED/);
});
for(const [label,delta] of Object.entries({wrongEvent:{event:'pull_request'},wrongBranch:{head_branch:'feature'},wrongWorkflow:{workflow_id:999},wrongPath:{path:'other.yml'},wrongRepo:{repository:{id:1}},fork:{head_repository:{id:1}},wrongSha:{head_sha:'d'.repeat(40)},failed:{conclusion:'failure'},pending:{status:'in_progress'},rerun:{run_attempt:2},oldRun:{run_started_at:iso(now-120000)},future:{updated_at:iso(now+1)},replayed:{display_title:'Provider lock / '+'9'.repeat(64)}}))
  test('reject run '+label,()=>assert.throws(()=>verifyRunEvidence(c,{run:{...run,...delta},jobs:[job],trust,now})));
for(const [label,jobs] of Object.entries({none:[],duplicate:[job,job],wrongRun:[{...job,run_id:99}],wrongAttempt:[{...job,run_attempt:2}],wrongSha:[{...job,head_sha:'e'.repeat(40)}],skipped:[{...job,conclusion:'skipped'}],missingProof:[{...job,steps:[]}],failedProof:[{...job,steps:[{...job.steps[0],conclusion:'failure'}]}],duplicateProof:[{...job,steps:[...job.steps,...job.steps]}]}))
  test('reject job '+label,()=>assert.throws(()=>verifyRunEvidence(c,{run,jobs,trust,now})));
test('replay cannot satisfy new challenge or phase',()=>{
  for(const delta of [{nonce:'f'.repeat(64)},{stage:'after-build'}])
    assert.throws(()=>verifyRunEvidence({...c,...delta},{run,jobs:[job],trust,now}));
});
test('GitHub reads fixed origin, GET only, no redirect and explicit exact run',async()=>{
  const seen=[];
  const fetcher=async(url,opts)=>{seen.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');return response(url.includes('/jobs?')?{total_count:1,jobs:[job]}:run);};
  assert.equal((await fetchRunEvidence(c,{runId:11,trust,fetcher,clock:()=>now})).digest,digest);
  assert.equal(seen.length,2);assert.ok(seen.every(u=>u.startsWith('https://api.github.com/repos/AstroTat808/enterwildones/actions/runs/11')));
  await assert.rejects(fetchRunEvidence(c,{runId:11,trust,fetcher:async()=>({ok:false}),clock:()=>now}),/LOCK_GITHUB_READ_FAILED/);
  await assert.rejects(fetchRunEvidence(c,{runId:11,trust,fetcher:async u=>response(u.includes('/jobs?')?{total_count:2,jobs:[job]}:run),clock:()=>now}),/LOCK_GITHUB_RESPONSE_MISMATCH/);
});
