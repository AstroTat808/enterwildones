// Read-only dashboard projection. No grant writer, publish API, token disclosure,
// payment/guest records or changes to sales, configuration, access or mail.
import {SITE_ID,CANONICAL,validDeploy,validSha,permalink,netlifyReader} from './_release-target.mjs';
import {REQUIRED_WORKFLOWS,REQUIRED_RELEASE_JOBS,HOSTED_JOBS,releaseResult} from './_commissioning-policy.mjs';
import {completeGithubListing} from './_commissioning-evidence.mjs';
import {compatibilityAllowed,INITIAL_RELEASE_BASE} from './_release-grant-policy.mjs';
import {deploymentSafety,securityReadiness,netlifyChecks} from './_deployment-safety.mjs';
const REPO='AstroTat808/enterwildones';
const state=x=>!x?'missing':x.status==='completed'?(x.conclusion==='success'?'passed':x.conclusion==='skipped'?'skipped':'failed'):['queued','in_progress','waiting','pending','requested'].includes(x.status)?'pending':'unverified';
const latest=(rows,name)=>rows.filter(x=>x.name===name).sort((a,b)=>Number(b.run_number||b.id||0)-Number(a.run_number||a.id||0))[0];
const id=n=>Number.isSafeInteger(n)&&n>0?n:null;
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const code=x=>typeof x==='string'&&/^[a-z0-9_-]{1,40}$/i.test(x)?x:'unknown';
export async function githubRead(path,fetcher=fetch){
  if(!/^(?:compare\/[a-f0-9]{40}\.\.\.[a-f0-9]{40}|actions\/runs(?:\?[a-z0-9_=&]+|\/\d+\/jobs\?[a-z0-9_=&]+)|commits\/[a-f0-9]{40}\/check-runs\?[a-z0-9_=&]+|git\/ref\/heads\/main|pulls\/(?:164|178|179|180)|pulls\?state=open&base=main&sort=updated&direction=desc&per_page=5|pulls\?state=open&sort=created&direction=asc&per_page=100&page=[1-5])$/.test(path))throw Error('INVALID_GITHUB_READ_PATH');
  const r=await fetcher('https://api.github.com/repos/'+REPO+'/'+path,{method:'GET',headers:{Accept:'application/vnd.github+json','User-Agent':'enterwildones-deployment-center'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('GITHUB_EVIDENCE_UNAVAILABLE');
  return r.json();
}
export function summarizeDeployment(row,currentId){
  if(row?.site_id!==SITE_ID||!validDeploy(row.id)||!validSha(row.commit_ref)||row.context!=='production'||row.branch!=='main')return null;
  return {id:row.id,sha:row.commit_ref,state:code(row.state),current:row.id===currentId,locked:typeof row.locked==='boolean'?row.locked:null,createdAt:date(row.created_at),publishedAt:date(row.published_at)};
}
export function workflowRows(runs,sha,event){
  if(!validSha(sha)||!Array.isArray(runs))return REQUIRED_WORKFLOWS.map(name=>({name,status:'unverified',runId:null}));
  return REQUIRED_WORKFLOWS.map(name=>{
    const r=latest(runs.filter(x=>x.head_sha===sha&&x.event===event&&(event!=='push'||x.head_branch==='main')),name);
    return {name,status:state(r),runId:id(r?.id)};
  });
}
const unavailable=(sha,event)=>({sha,event,available:false,ready:false,attested:false,workflows:workflowRows(null,sha,event),releaseJobs:[],hosted:[]});
export async function certification(read,sha,{event='push',deployId=null}={}){
  if(!validSha(sha)||!['push','pull_request'].includes(event))return unavailable(sha,event);
  try{
    const all=await completeGithubListing(read,'actions/runs?event='+event+'&head_sha='+sha,'workflow_runs');
    const runs=all.filter(x=>x.head_sha===sha&&x.event===event&&(event!=='push'||x.head_branch==='main'));
    const workflows=workflowRows(runs,sha,event);
    const approval=latest(runs,'Release Certification');
    const jobs=approval?await completeGithubListing(read,'actions/runs/'+id(approval.id)+'/jobs?filter=latest','jobs'):[];
    const checks=await completeGithubListing(read,'commits/'+sha+'/check-runs?filter=latest','check_runs');
    const releaseJobs=REQUIRED_RELEASE_JOBS.map(name=>({name,status:state(latest(jobs,name)),jobId:id(latest(jobs,name)?.id),runId:id(approval?.id)}));
    const hosted=HOSTED_JOBS.map(name=>({name,status:state(latest(checks.filter(x=>x.head_sha===sha&&x.app?.slug==='github-actions'),name)),jobId:id(latest(checks.filter(x=>x.head_sha===sha&&x.app?.slug==='github-actions'),name)?.id)}));
    let attested=false;
    if(event==='push'&&validDeploy(deployId)){
      const qa=latest(runs,'Production visual QA');
      if(qa?.status==='completed'&&qa.conclusion==='success'){
        const qaJobs=await completeGithubListing(read,'actions/runs/'+id(qa.id)+'/jobs?filter=latest','jobs');
        const sync=qaJobs.find(j=>j.name==='Confirm production deployment'&&j.status==='completed'&&j.conclusion==='success');
        attested=Boolean(sync?.steps?.some(s=>s.name==='Attest exact deploy '+deployId&&s.status==='completed'&&s.conclusion==='success'));
      }
    }
    const result=event==='push'?releaseResult({sha,runs,jobs,checks}):null;
    return {sha,event,available:true,ready:result?.ready===true,attested,netlify:netlifyChecks(checks,sha),workflows,releaseJobs,hosted:event==='push'?hosted:[]};
  }catch{return unavailable(sha,event);}
}
export async function readProvider(token,reader=netlifyReader){
  if(!token)return {available:false,reason:'NETLIFY_RELEASE_READ_TOKEN_MISSING',current:null,history:[]};
  try{
    const read=reader(token),site=await read('/sites/'+SITE_ID),currentId=site?.published_deploy?.id;
    if(site?.id!==SITE_ID||!validDeploy(currentId))throw Error('CURRENT_DEPLOY_UNVERIFIED');
    const [currentRaw,historyRows]=await Promise.all([read('/deploys/'+currentId),read('/sites/'+SITE_ID+'/deploys?production=true&branch=main&per_page=20&page=1')]);
    const current=summarizeDeployment(currentRaw,currentId);
    if(!current||current.id!==currentId||!Array.isArray(historyRows))throw Error('CURRENT_DEPLOY_UNVERIFIED');
    const again=await read('/sites/'+SITE_ID);
    if(again?.id!==SITE_ID||again.published_deploy?.id!==currentId)throw Error('CURRENT_DEPLOY_CHANGED');
    const history=historyRows.map(row=>summarizeDeployment(row,currentId)).filter(Boolean).slice(0,20);
    if(new Set(history.map(row=>row.id)).size!==history.length)throw Error('DUPLICATE_DEPLOY_HISTORY');
    return {available:true,reason:null,current,history};
  }catch{return {available:false,reason:'NETLIFY_DEPLOY_METADATA_UNAVAILABLE',current:null,history:[]};}
}
async function readSales(fetcher){
  try{
    const response=await fetcher(CANONICAL+'/api/public/pricing?event=aureva',{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
    if(!response.ok)throw Error();
    const payload=await response.json(),event=payload?.event;
    if(event?.eventId!=='aureva-2026'||typeof event.ticketSalesOpen!=='boolean'||typeof payload.salesOpen!=='boolean'||payload.salesOpen!==event.ticketSalesOpen)throw Error();
    const price=payload.current;
    const offer=typeof price?.phase==='number'&&typeof price.priceCents==='number'&&typeof payload.currency==='string'
      ?price.phase===1&&price.priceCents===5500&&payload.currency==='usd':null;
    return {sales:payload.salesOpen?'open':'closed',offer};
  }catch{return {sales:'unknown',offer:null};}
}
export async function deploymentCenter({token='',reviewedTree='',runtime=null,read=githubRead,providerReader=netlifyReader,fetcher=fetch}={}){
  const [provider,mainResult,prResult,{sales,offer}]=await Promise.all([
    readProvider(token,providerReader),read('git/ref/heads/main').catch(()=>null),
    read('pulls?state=open&base=main&sort=updated&direction=desc&per_page=5').catch(()=>null),readSales(fetcher)
  ]);
  const mainSha=validSha(mainResult?.object?.sha)?mainResult.object.sha:null;
  const current=provider.current;
  // Never treat a runtime SHA alone as provider publication proof.
  const currentSha=current?.sha||(validSha(runtime?.sha)?runtime.sha:null);
  const identityConfirmed=Boolean(current&&runtime?.published===true&&runtime.deployId===current.id&&runtime.sha===current.sha&&current.state==='ready');
  const candidate=mainSha!==currentSha?provider.history.find(x=>!x.current&&x.sha===mainSha&&x.state==='ready')||null:null;
  const candidateAmbiguous=Boolean(candidate&&provider.history.filter(x=>!x.current&&x.sha===candidate.sha&&x.state==='ready').length!==1);
  const pulls=Array.isArray(prResult)?prResult.filter(p=>id(p.number)&&validSha(p.head?.sha)&&p.base?.ref==='main'&&p.state==='open').map(p=>({number:p.number,sha:p.head.sha,draft:p.draft===true})).slice(0,5):null;
  // Limit external reads: detailed workflow evidence for the newest open PR.
  const selected=pulls?.[0]||null;
  const [live,main,pr]=await Promise.all([
    certification(read,currentSha,{deployId:current?.id}),
    mainSha&&mainSha!==currentSha?certification(read,mainSha,{deployId:candidateAmbiguous?null:candidate?.id}):Promise.resolve(null),
    selected?certification(read,selected.sha,{event:'pull_request'}):Promise.resolve(null)
  ]);
  let treeReview='unknown';
  if(identityConfirmed&&current?.sha===INITIAL_RELEASE_BASE&&!validSha(reviewedTree))treeReview='blocked';
  else if(identityConfirmed&&candidate&&!candidateAmbiguous){
    try{
      const comparison=await read('compare/'+current.sha+'...'+mainSha);
      treeReview=compatibilityAllowed(comparison,current.sha,{deployId:current.id,candidateSha:mainSha,reviewedTree})?'verified':'blocked';
    }catch{/* Missing comparisons remain unverified. */}
  }
  const readiness=securityReadiness({provider,identityConfirmed,live,main,mainSha,sales,offer,candidate,candidateAmbiguous,treeReview});
  const blockers=[];
  if(sales!=='open')blockers.push('Live AUREVA sales are not positively verified open.');
  if(!provider.available)blockers.push(provider.reason==='NETLIFY_RELEASE_READ_TOKEN_MISSING'?'Netlify deployment metadata credential is not configured.':'Netlify deployment metadata is unavailable.');
  if(provider.available&&current?.locked!==true)blockers.push('The incumbent is not positively verified locked against automatic publication.');
  if(!identityConfirmed)blockers.push('The serving runtime and provider deployment identity are not independently matched.');
  if(!mainSha)blockers.push('Current main commit could not be verified.');
  if(!candidate||candidateAmbiguous)blockers.push(candidateAmbiguous?'Multiple matching candidate deploys appear in recent history.':'No distinct ready candidate for the current main commit was found.');
  if(main?.ready!==true||main?.attested!==true)blockers.push('Candidate exact-deploy production certification is not independently verified.');
  blockers.push('Candidate preflight, shared-storage continuity and separate exact release authorization must be verified before publication.');
  const safety=deploymentSafety({sales,provider,identityConfirmed,mainSha,candidate,candidateAmbiguous,live,main});
  if(readiness.verified!==readiness.total){
    safety.candidateReviewReady=false;safety.decision='hold';
    if(offer!==true)blockers.push('The approved First Light price is unverified or mismatched.');
    if(treeReview==='blocked')blockers.push('Independent change review is missing or mismatched.');
  }
  // The projection is the shared operational release decision, not a grant.
  return {observedAt:new Date().toISOString(),sales,provider,runtime:runtime&&validSha(runtime.sha)&&validDeploy(runtime.deployId)?{sha:runtime.sha,deployId:runtime.deployId,published:runtime.published===true}:null,identityConfirmed,mainSha,candidate:candidate&&!candidateAmbiguous?candidate:null,pulls,selected,live,main,pr,blockers,safety,readiness};
}

// Only checks:read from the current GitHub job is needed. The report has no
// production authority, mutable deploy URL output or provider API access.
export async function nativeObservation(sha,jobToken='',fetcher=fetch,waitForPreview=false,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  if(typeof sha!=='string'||!validSha(sha))throw Error('INVALID_COMMIT');
  const read=path=>githubRead(path,(url,options)=>fetcher(url,{
    ...options,headers:{...options.headers,...(jobToken?{Authorization:'Bearer '+jobToken}:{})}
  }));
  const observe=async()=>{
    const rows=await completeGithubListing(read,'commits/'+sha+'/check-runs?filter=latest','check_runs').catch(()=>null);
    return netlifyChecks(rows,sha);
  };
  let app=await observe();
  // The native preview and source audit start concurrently. Only wait for
  // pending PR checks. A refusal, mismatch or failure is never retried.
  for(let n=0;waitForPreview&&app.status==='pending'&&n<4;n++){
    await pause(5000);
    app=await observe();
  }
  const {sales,offer}=await readSales(fetcher);
  return {sha,app,sales,offer,publicationAuthorized:false};
}

// Source PRs are collected into one feature release. Integration sequence
// never conveys permission to merge or publish the individual source PRs.
const integrationRef='integration/master-platform-release-dec22';
const sources=[166,167,169,170,173,175,168,176,177,172,174,165];
const dependency=new Map([[167,166],[170,169],[173,170],[175,173],[176,168],[177,176],[174,172]]);
const workflowCache=new Map();
async function sourceRuns(read,sha){
  const cached=read===githubRead&&workflowCache.get(sha);
  if(cached&&Date.now()-cached.at<90000)return cached;
  const all=await completeGithubListing(read,'actions/runs?event=pull_request&head_sha='+sha,'workflow_runs');
  const runs=all.filter(x=>x.head_sha===sha&&x.event==='pull_request');
  const rows=workflowRows(runs,sha,'pull_request');
  for(const name of ['Operations Build','Button geometry audit']){
    const r=latest(runs,name);
    if(r)rows.push({name,status:state(r),runId:id(r.id)});
  }
  const result={rows,at:Date.now()};
  if(read===githubRead){
    if(workflowCache.size>=100)workflowCache.delete(workflowCache.keys().next().value);
    workflowCache.set(sha,result);
  }
  return result;
}
// A queue is advisory: even green source runs never authorize a merge or publish.
export const RELEASE_PLAN=Object.freeze([164,178,179,180]);
export function sequenceDecision(stages,providerConfirmed){
 let previousVerified=true;
 return stages.map((stage,index)=>{
   let next='hold';
   if(providerConfirmed&&stage.liveVerified===true)next='complete';
   else if(!providerConfirmed)next='verify_provider';
   else if(!previousVerified)next='wait_dependency';
   else if(stage.state==='merged')next=stage.workflowState==='failed'?'resolve_production_failure':'review_production_candidate';
   else if(stage.state==='open')next=stage.base!=='main'?'retarget_after_dependency':stage.draft?'review_draft':stage.workflowState==='passed'?'review_source_merge':'complete_source_checks';
   const row={...stage,order:index+1,dependsOn:index?stages[index-1].number:null,next};
   previousVerified=previousVerified&&providerConfirmed&&stage.liveVerified===true;
   return row;
 });
}
async function verifiedAncestry(read,base,head){
 if(base===head)return true;
 try{
   const c=await read('compare/'+base+'...'+head),commits=c?.commits;
   return c?.status==='ahead'&&c.base_commit?.sha===base&&c.merge_base_commit?.sha===base&&
     Number.isSafeInteger(c.total_commits)&&Array.isArray(commits)&&commits.length===c.total_commits&&commits.at(-1)?.sha===head;
 }catch{return false;}
}
async function plannedEvidence(read,number,live){
 try{
   const p=await read('pulls/'+number);
   if(p?.number!==number||p.head?.repo?.full_name!==REPO||!validSha(p.head?.sha)||!p.base?.ref||!['open','closed'].includes(p.state)||typeof p.merged!=='boolean')throw Error('PR_EVIDENCE_INVALID');
   const merged=p.state==='closed'&&p.merged===true&&validSha(p.merge_commit_sha)&&p.base.ref==='main';
   const status=merged?'merged':p.state==='open'?'open':'closed';
   const sha=merged?p.merge_commit_sha:p.head.sha,event=merged?'push':'pull_request';
   const all=await completeGithubListing(read,'actions/runs?event='+event+'&head_sha='+sha,'workflow_runs');
   const rows=workflowRows(all,sha,event);
   for(const name of ['Operations Build','Button geometry audit','Passport visual QA','Founding registry certification']){
     const r=latest(all.filter(x=>x.head_sha===sha&&x.event===event&&(event!=='push'||x.head_branch==='main')),name);
     if(r)rows.push({name,status:state(r),runId:id(r.id)});
   }
   const workflowState=rows.some(x=>x.status==='failed')?'failed':rows.every(x=>x.status==='passed')?'passed':'pending';
   const liveVerified=Boolean(merged&&live&&await verifiedAncestry(read,sha,live.sha));
   return {number,state:status,headSha:p.head.sha,sha,base:p.base.ref,draft:p.draft===true,workflowState,workflows:rows,liveVerified};
 }catch{return {number,state:'unverified',workflowState:'unverified',liveVerified:false};}
}
export async function plannedSequence(read,{token='',runtime=null,providerReader=netlifyReader}={}){
 const provider=await readProvider(token,providerReader),current=provider.current;
 const providerConfirmed=Boolean(provider.available&&current?.locked===true&&current.state==='ready'&&runtime?.published===true&&runtime.sha===current.sha&&runtime.deployId===current.id);
 let live=null;
 if(providerConfirmed){
   const evidence=await certification(read,current.sha,{deployId:current.id});
   if(evidence.ready===true&&evidence.attested===true)live=current;
 }
 // At most four concurrent observations; Promise.all preserves plan order.
 const stages=await Promise.all(RELEASE_PLAN.map(number=>plannedEvidence(read,number,live)));
 return {providerConfirmed,liveCertified:Boolean(live),stages:sequenceDecision(stages,providerConfirmed),publicationAuthorized:false};
}
export async function releaseQueue(read=githubRead,options={}){
  const open=[],seen=new Set();
  for(let page=1;page<=5;page++){
    const list=await read('pulls?state=open&sort=created&direction=asc&per_page=100&page='+page);
    if(!Array.isArray(list)||list.length>100)throw Error('PR_LIST_INVALID');
    for(const p of list){
      if(!id(p?.number)||seen.has(p.number)||p.state!=='open'||!validSha(p.head?.sha)||!p.base?.ref)
        throw Error('PR_LIST_INCOMPLETE');
      seen.add(p.number);open.push(p);
    }
    if(list.length<100)break;
    if(page===5)throw Error('PR_LIST_TRUNCATED');
  }
  const branch=p=>p.head.repo?.full_name===REPO?p.head.ref:null;
  const combined=open.find(p=>branch(p)===integrationRef&&p.base.ref==='main');
  const pulls=open.map(p=>{
    const index=sources.indexOf(p.number);
    const role=p.number===164?'bootstrap':index>=0?'source':p===combined?'combined':'unplanned';
    const parent=open.find(x=>branch(x)===p.base.ref&&x.number!==p.number);
    const dependencies=new Set();
    if(dependency.has(p.number))dependencies.add(dependency.get(p.number));
    if(parent)dependencies.add(parent.number);
    if(role==='combined')for(const n of [164,...sources])dependencies.add(n);
    return {number:p.number,title:String(p.title||'Pull request').slice(0,180),sha:p.head.sha,
      role,base:p.base.ref,draft:p.draft===true,order:role==='bootstrap'?0:role==='source'?index+1:role==='combined'?sources.length+1:999,
      dependencies:[...dependencies]};
  }).sort((a,b)=>a.order-b.order||a.number-b.number);
  // Bounded concurrency and a short per-commit display cache. These are
  // advisory workflow results and are never used for authorization.
  let next=0;
  async function worker(){
    while(next<pulls.length){
      const p=pulls[next++];
      try{
        const {rows,at}=await sourceRuns(read,p.sha);
        p.workflows=rows;p.checkedAt=new Date(at).toISOString();
        p.passed=rows.filter(x=>x.status==='passed').length;
      }catch{p.workflows=null;p.checkedAt=null;p.passed=null;}
    }
  }
  await Promise.all(Array.from({length:4},worker));
  const sequence=await plannedSequence(read,options);
  return {observedAt:new Date().toISOString(),pulls,sequence,combined:combined?.number||null,
    missingSources:sources.filter(n=>!seen.has(n)),bootstrapOpen:seen.has(164)};
}
