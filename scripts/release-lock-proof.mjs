// Experimental independent verifier. Not connected to any production gate.
// All provider access remains GET-only in the protected GitHub job.
import {createHash,randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {SITE_ID,validSha,validDeploy,netlifyReader,findCandidate,verifyTarget} from '../netlify/functions/_release-target.mjs';
import {verifyPublicationLock} from './production-publication-guard.mjs';

export const REPO='AstroTat808/enterwildones';
export const WORKFLOW='.github/workflows/release-lock-proof.yml';
export const MAX_AGE=5*60*1000;
const STAGES=new Set(['before-build','after-build','handoff']);
const fail=code=>{throw Error(code);};
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
export function challenge(input,now=Date.now()){
  const {stage,nonce,candidateSha,candidateDeployId,incumbentSha,incumbentDeployId,issuedAt}=input??{};
  if((input?.schema!==undefined&&input.schema!==1)||(input?.siteId!==undefined&&input.siteId!==SITE_ID)||!STAGES.has(stage)||!hex(nonce)||!validSha(candidateSha)||!validDeploy(candidateDeployId)||
     !validSha(incumbentSha)||!validDeploy(incumbentDeployId)||candidateSha===incumbentSha||
     candidateDeployId===incumbentDeployId||!iso(issuedAt)||!Number.isFinite(now)||
     Date.parse(issuedAt)>now||now-Date.parse(issuedAt)>MAX_AGE)fail('LOCK_CHALLENGE_INVALID_OR_EXPIRED');
  return {schema:1,siteId:SITE_ID,stage,nonce,candidateSha,candidateDeployId,incumbentSha,incumbentDeployId,issuedAt};
}
export function newChallenge(fields,now=Date.now()){
  return challenge({...fields,nonce:randomBytes(32).toString('hex'),issuedAt:new Date(Math.floor(now/1000)*1000).toISOString()},now);
}
export const challengeDigest=(value,now=Date.now())=>createHash('sha256').update(JSON.stringify(challenge(value,now))).digest('hex');
const matchIncumbent=(p,c)=>{
  if(p.deployId!==c.incumbentDeployId||p.incumbentSha!==c.incumbentSha)fail('LOCK_INCUMBENT_CHANGED');
};
export async function inspectProvider(input,{read,fetcher=fetch,clock=Date.now}){
  const c=challenge(input,clock());
  const identity={context:'production',siteId:SITE_ID,branch:'main',sha:c.candidateSha};
  matchIncumbent(await verifyPublicationLock(read,identity),c);
  const listing=await read('/sites/'+SITE_ID+'/deploys?production=true&branch=main&per_page=20&page=1');
  if(!Array.isArray(listing))fail('LOCK_CANDIDATE_LIST_INVALID');
  const matches=listing.filter(d=>d?.site_id===SITE_ID&&d.context==='production'&&d.branch==='main'&&d.commit_ref===c.candidateSha);
  if(matches.length!==1||matches[0].id!==c.candidateDeployId||matches[0].published_at!==null)fail('LOCK_CANDIDATE_AMBIGUOUS_OR_CHANGED');
  // Strictly reject unknown provider state. The actual build-state contract
  // must be validated on an independent sandbox before wiring in a build gate.
  if(c.stage==='handoff'){
    if(matches[0].state!=='ready')fail('LOCK_CANDIDATE_NOT_READY');
    const exact=await findCandidate(read,c.candidateSha);
    if(exact.id!==c.candidateDeployId||exact.published_at!==null||
      (await verifyTarget(fetcher,exact)).published!==false)fail('LOCK_RUNTIME_IDENTITY_CHANGED');
  }else{
    if(matches[0].state!=='building')fail('LOCK_CANDIDATE_NOT_BUILDING');
    // The recent list identifies the in-flight deploy. Complete READY pagination
    // must also prove there is no previously prepared artifact for this SHA.
    try{
      await findCandidate(read,c.candidateSha);
      fail('LOCK_CANDIDATE_ALREADY_READY');
    }catch(e){
      if(e.message!=='EXACT_DEPLOY_NOT_READY')throw e;
    }
  }
  matchIncumbent(await verifyPublicationLock(read,identity),c);
  return challengeDigest(c,clock()); // re-evaluate expiry after provider reads
}
// The caller MUST obtain trust from a separately reviewed immutable workflow
// and its transitive script blobs, not from candidate-controlled configuration.
// These records are GitHub-authenticated evidence, not a portable signature.
export function verifyRunEvidence(input,{run,jobs,trust,now=Date.now()}){
  const c=challenge(input,now), digest=challengeDigest(c,now);
  if(!positive(trust?.workflowId)||!positive(trust?.repositoryId)||!validSha(trust?.reviewedHeadSha)||
    trust.reviewedHeadSha!==c.candidateSha)fail('LOCK_TRUST_UNVERIFIED');
  if(!positive(run?.id)||run.workflow_id!==trust.workflowId||run.repository?.id!==trust.repositoryId||
    run.head_repository?.id!==trust.repositoryId||run.head_sha!==trust.reviewedHeadSha||
    run.head_branch!=='main'||run.event!=='workflow_dispatch'||run.path!==WORKFLOW||
    run.status!=='completed'||run.conclusion!=='success'||run.run_attempt!==1||
    run.display_title!=='Provider lock / '+digest)fail('LOCK_RUN_UNVERIFIED');
  if(!Array.isArray(jobs)||jobs.length!==1)fail('LOCK_JOB_AMBIGUOUS');
  const j=jobs[0];
  if(!positive(j?.id)||j.run_id!==run.id||j.run_attempt!==1||j.head_sha!==c.candidateSha||
    j.name!=='Read exact provider lock'||j.status!=='completed'||j.conclusion!=='success'||
    !Array.isArray(j.steps))fail('LOCK_JOB_UNVERIFIED');
  const proof=j.steps.filter(s=>s?.name==='Attest exact lock '+digest);
  if(proof.length!==1||proof[0].status!=='completed'||proof[0].conclusion!=='success')fail('LOCK_STEP_UNVERIFIED');
  const ts=[run.run_started_at,j.started_at,proof[0].started_at,proof[0].completed_at,j.completed_at,run.updated_at];
  if(ts.some(t=>typeof t!=='string'||!Number.isFinite(Date.parse(t))))fail('LOCK_EVIDENCE_TIME_INVALID');
  const t=ts.map(Date.parse);
  if(t[0]<Date.parse(c.issuedAt)||t.some((v,i)=>v>now||(i&&v<t[i-1])))fail('LOCK_EVIDENCE_TIME_INVALID');
  return {digest,runId:run.id,jobId:j.id,stage:c.stage,verifiedAt:new Date(now).toISOString()};
}
export async function fetchRunEvidence(input,{runId,trust,fetcher=fetch,clock=Date.now}){
  if(!positive(runId))fail('LOCK_RUN_ID_INVALID');
  const get=async path=>{
    const r=await fetcher('https://api.github.com/repos/'+REPO+path,{
      method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
      headers:{Accept:'application/vnd.github+json','User-Agent':'enterwildones-release-lock-proof'}
    });
    if(!r.ok)fail('LOCK_GITHUB_READ_FAILED');
    return r.json();
  };
  const [run,page]=await Promise.all([get('/actions/runs/'+runId),get('/actions/runs/'+runId+'/jobs?filter=latest&per_page=100')]);
  if(run.id!==runId||page?.total_count!==1)fail('LOCK_GITHUB_RESPONSE_MISMATCH');
  return verifyRunEvidence(input,{run,jobs:page.jobs,trust,now:clock()});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv[2]!=='--issue'||process.env.GITHUB_REF!=='refs/heads/main'||
      process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||process.env.GITHUB_REPOSITORY!==REPO)fail('LOCK_ISSUER_CONTEXT_INVALID');
    const c=challenge(JSON.parse(process.env.LOCK_CHALLENGE??''));
    if(c.candidateSha!==process.env.GITHUB_SHA||challengeDigest(c)!==process.env.LOCK_CHALLENGE_DIGEST)fail('LOCK_ISSUER_BINDING_INVALID');
    await inspectProvider(c,{read:netlifyReader(process.env.NETLIFY_RELEASE_READ_TOKEN)});
    console.log('Independent read-only lock checkpoint completed.');
  }catch{
    // Do not print credentials, provider bodies, or supplied input.
    console.error('BLOCKED: independent provider lock checkpoint failed.');
    process.exitCode=1;
  }
}
