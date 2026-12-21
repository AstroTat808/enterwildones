// Versioned, deterministic evidence policy. This module never connects to providers.
import { createHash } from 'node:crypto';
import { HOSTED_JOBS, REQUIRED_RELEASE_JOBS } from './_commissioning-policy.mjs';
export const VERSION='platform-evidence-v1';
export const ORIGIN='https://enterwildones.com';
export const REPOSITORY='AstroTat808/enterwildones';
export const validSha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export const validDeploy=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(x);
export const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const id=x=>Number.isSafeInteger(x)&&x>0;
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const MIN=60_000,DAY=1440*MIN;
export const JOBS=Object.freeze({
 'Build Check':['build'], 'Launch Certification':['certify'], 'Button geometry audit':['Button geometry · chromium','Button geometry · webkit'],
 'Release Certification':[...REQUIRED_RELEASE_JOBS,'Release · Admin Interface QA · chromium','Release · Admin Interface QA · webkit'],
 'Production visual QA':['Source + build audit','Approved screenshot regression','Logo Integrity','Masthead · chromium','Masthead · webkit','Lighthouse + Core Web Vitals gate','Confirm production deployment','Production QA summary',...HOSTED_JOBS],
 'Passport visual QA':['passport'], 'Accounting Database Certification':['Accounting PostgreSQL migration and concurrency']
});
export const PUSH_ONLY_OPTIONAL_PATHS=Object.freeze({
 'Passport visual QA':['.github/workflows/passport-visual-qa.yml','site/passport.html','site/assets/js/passport.js','site/assets/css/passport-card-polish.css','site/assets/css/transactional-hero.css','site/assets/css/transactional-premium.css','site/assets/css/realm-luxury-polish.css','site/assets/css/guest-transaction-detail.css','netlify/functions/ticket-view.mjs'],
 'Accounting Database Certification':['scripts/commissioning/008_cycle_accounting/','netlify/database/migrations/','scripts/validate-cycle-accounting.mjs','netlify/functions/_cycle-accounting.mjs','netlify/functions/admin-accounting.mjs']
});
const N_A=new Set(['WebKit mobile contract · ${{ matrix.suite }}${{ matrix.suffix }}','Turnstile forms · ${{ matrix.browser }}']);
const pathsMatch=(path,changed)=>changed.some(name=>path.endsWith('/')?name.startsWith(path):name===path);
export function requiredWorkflows(changed){
 if(!Array.isArray(changed)||!changed.length||changed.some(p=>typeof p!=='string'||!p))throw Error('Complete merge diff required');
 return Object.keys(JOBS).filter(w=>!PUSH_ONLY_OPTIONAL_PATHS[w]||PUSH_ONLY_OPTIONAL_PATHS[w].some(p=>pathsMatch(p,changed)));
}
function state(status,conclusion){return status!=='completed'?'pending':conclusion==='success'?'passed':conclusion==='skipped'?'skipped':'failed';}
const sourceUrl=(run,job)=>`https://github.com/${REPOSITORY}/actions/runs/${run}${job?'/job/'+job:''}`;
export function failureStage(steps){
 if(!Array.isArray(steps))return 'unknown';
 const failed=steps.filter(s=>s?.status==='completed'&&s.conclusion==='failure').map(s=>s.name);
 if(failed.some(n=>typeof n==='string'&&/^Run actions\/checkout@v[0-9]+$/.test(n)))return 'repository-checkout';
 if(failed.some(n=>typeof n==='string'&&/^(Run |Execute )?(Playwright|browser |responsive |synthetic admin)/i.test(n)))return 'browser-execution';
 if(failed.some(n=>typeof n==='string'&&/^(Install dependencies|Run npm ci|Install Node dependencies)$/i.test(n)))return 'dependency-install';
 if(failed.some(n=>typeof n==='string'&&/^(Run |Execute )?(source audit|source validation|security source audit)/i.test(n)))return 'source-validation';
 if(failed.some(n=>typeof n==='string'&&/^(Download |Verify |Validate )?(release|QA|browser) (artifacts|evidence)/i.test(n)))return 'artifact-evidence';
 if(failed.some(n=>typeof n==='string'&&/^Confirm (production|published) deployment/i.test(n)))return 'deployment-confirmation';
 return 'unknown';
}
function record(name,status,details={}){return {name,status,...details};}
export function evaluateRelease({sha,deployId,verifiedAt,changed,runs,checks,statuses,jobsByRun,now=Date.now()}){
 const required=requiredWorkflows(changed),rows=[],expectedCheckIds=new Set(),activeNames=new Set();
 const identity=validSha(sha)&&validDeploy(deployId)&&Number.isFinite(Date.parse(verifiedAt))&&Date.parse(verifiedAt)<=now&&now-Date.parse(verifiedAt)<=15*MIN;
 rows.push(record('Published deployment identity',identity?'passed':'unknown'));
 const grouped=new Map(),runIds=new Set(),checkIds=new Set(),jobIds=new Set();
 for(const check of checks){if(check.head_sha!==sha||!id(check.id)||checkIds.has(check.id))throw Error('Inconsistent or duplicate check-run evidence');checkIds.add(check.id);}
 for(const run of runs){
  if(run.head_sha!==sha||run.event!=='push'||run.head_branch!=='main'||!id(run.id)||runIds.has(run.id)||!id(run.run_number)||!id(run.run_attempt)||typeof run.name!=='string')throw Error('Inconsistent workflow evidence');
  runIds.add(run.id);
  if(grouped.has(run.name)&&run.run_number===grouped.get(run.name).run_number)throw Error('Ambiguous workflow attempt');
  if(!grouped.has(run.name)||run.run_number>grouped.get(run.name).run_number)grouped.set(run.name,run);
 }
 for(const name of [...new Set([...required,...grouped.keys()])]){
  const run=grouped.get(name);activeNames.add(name);
  if(!run){rows.push(record(name,'unknown',{reason:'Required workflow missing'}));continue;}
  const workflowState=state(run.status,run.conclusion);
  const workflowLabel=Object.hasOwn(JOBS,name)?name:'Additional workflow '+run.id;
  rows.push(record(workflowLabel,workflowState,{runId:run.id,url:sourceUrl(run.id),attempt:run.run_attempt}));
  const jobs=jobsByRun[run.id];if(!Array.isArray(jobs)||!jobs.length){rows.push(record(workflowLabel+' jobs','unknown'));continue;}
  const seen=new Map();for(const job of jobs){
   if(!id(job.id)||jobIds.has(job.id)||job.run_id!==run.id||job.head_sha!==sha||seen.has(job.name))throw Error('Inconsistent or duplicated job evidence');
   jobIds.add(job.id);seen.set(job.name,job);
  }
  for(const jobName of [...new Set([...(Object.hasOwn(JOBS,name)?JOBS[name]:[]),...seen.keys()])]){
   const job=seen.get(jobName);
   if(!job){rows.push(record(jobName,'unknown',{workflow:workflowLabel,reason:'Required job missing'}));continue;}
   const checkId=Number(String(job.check_run_url||'').match(/\/check-runs\/(\d+)$/)?.[1]);
   const check=checks.find(x=>x.id===checkId);
   if(check){if(expectedCheckIds.has(check.id))throw Error('Reused job check-run evidence');expectedCheckIds.add(check.id);}
   const consistent=check&&check.head_sha===sha&&check.name===job.name&&check.status===job.status&&check.conclusion===job.conclusion&&check.app?.slug==='github-actions';
   let result=consistent?state(job.status,job.conclusion):'unknown';
   if(result==='skipped'&&name==='Production visual QA'&&N_A.has(jobName))result='not_applicable';
   else if(result==='skipped')result='failed';
   const jobLabel=(Object.hasOwn(JOBS,name)&&JOBS[name].includes(jobName)||name==='Production visual QA'&&N_A.has(jobName))?jobName:'Additional job '+job.id;
   rows.push(record(jobLabel,result,{workflow:workflowLabel,runId:run.id,jobId:job.id,url:sourceUrl(run.id,job.id),checkedAt:stamp(job.completed_at),...(result==='failed'?{failureStage:failureStage(job.steps)}:{}),...(result==='not_applicable'?{reason:'Pull-request-only job'}:{})}));
  }
 }
 for(const name of Object.keys(PUSH_ONLY_OPTIONAL_PATHS))if(!activeNames.has(name))rows.push(record(name,'not_applicable',{reason:'No matching paths in verified merge diff'}));
 // Uncorrelated check-runs are not silently dropped; historical attempts/checks
 // require explicit reconciliation. Known additional providers must pass.
 for(const check of checks){
  if(check.head_sha!==sha||!id(check.id))throw Error('Inconsistent check-run SHA');
  if(expectedCheckIds.has(check.id))continue;
  const provider=check.app?.slug;
  const result=provider==='github-actions'?'unknown':state(check.status,check.conclusion);
  rows.push(record('Additional check '+check.id,result==='skipped'?'failed':result,{checkId:check.id,reason:provider==='github-actions'?'Uncorrelated check-run':'Additional provider check'}));
 }
 const contexts=new Set(),statusIds=new Set();for(const item of statuses){
  if(typeof item.context!=='string'||contexts.has(item.context)||!id(item.id)||statusIds.has(item.id))throw Error('Incomplete combined status evidence');contexts.add(item.context);statusIds.add(item.id);
  rows.push(record('Provider status '+(id(item.id)?item.id:'unknown'),item.state==='success'?'passed':item.state==='pending'?'pending':'failed'));
 }
 const pass=rows.every(r=>['passed','not_applicable'].includes(r.status));
 const failed=rows.some(r=>r.status==='failed');
 return {schema:VERSION,sha,deployId,url:ORIGIN,verifiedAt,checkedAt:new Date(now).toISOString(),decision:pass?'GO':failed?'NO-GO':'PENDING',rows,counts:Object.fromEntries(['passed','failed','pending','unknown','not_applicable'].map(s=>[s,rows.filter(r=>r.status===s).length]))};
}
// Each dimension's named probes are weighted equally. Missing observations are
// UNKNOWN, never zero or artificially reweighted. Live evidence providers that
// do not expose nonmutating verified probes remain deliberately unconnected.
export const DIMENSIONS=Object.freeze({availability:25,correctness:40,security:25,monitoring:10});
const probe=(id,age,scope='live',mandatory=true)=>Object.freeze({id,maxAgeMs:age,scope,mandatory});
export const COMPONENTS=Object.freeze([
 {name:'Release/CI',weight:20,dimensions:{availability:[probe('published-deploy',15*MIN)],correctness:[probe('release-ci',null,'sha')],security:[probe('source-security',null,'sha')],monitoring:[probe('release-history',DAY)]}},
 {name:'Security/privacy',weight:15,dimensions:{availability:[probe('security-smoke',null,'sha')],correctness:[probe('security-source-integrity',null,'sha')],security:[probe('auth-boundaries',null,'sha')],monitoring:[probe('security-daily-scan',DAY)]}},
 {name:'Checkout/payment',weight:15,dimensions:{availability:[probe('checkout-heartbeat',5*MIN)],correctness:[probe('verified-payment-reconcile',15*MIN)],security:[probe('payment-contract',null,'sha')],monitoring:[probe('provider-events',15*MIN)]}},
 {name:'Inventory/fulfillment',weight:15,dimensions:{availability:[probe('inventory-heartbeat',5*MIN)],correctness:[probe('fulfillment-reconcile',15*MIN)],security:[probe('inventory-contract',null,'sha')],monitoring:[probe('fulfillment-heartbeat',5*MIN)]}},
 {name:'Passport/waiver/entitlements',weight:10,dimensions:{availability:[probe('passport-service',15*MIN)],correctness:[probe('passport-reconcile',15*MIN)],security:[probe('passport-auth-contract',null,'sha')],monitoring:[probe('passport-health',DAY)]}},
 {name:'Admin/staff/check-in/bar',weight:10,dimensions:{availability:[probe('admin-scan',DAY)],correctness:[probe('admin-browser',null,'sha'),probe('staff-browser',null,'sha')],security:[probe('admin-auth-contract',null,'sha')],monitoring:[probe('daily-scan-history',DAY)]}},
 {name:'Public UX/accessibility/performance',weight:10,dimensions:{availability:[probe('public-browser',null,'sha')],correctness:[probe('approved-screenshots',null,'sha'),probe('lighthouse',null,'sha')],security:[probe('public-http-security',null,'sha')],monitoring:[probe('logo-scan',DAY)]}},
 {name:'Observability/provider alerts',weight:5,dimensions:{availability:[probe('monitoring-heartbeat',15*MIN)],correctness:[probe('incident-classification',DAY)],security:[probe('signed-provider-evidence',15*MIN)],monitoring:[probe('alert-delivery-health',15*MIN)]}}
]);
export function scoreHealth({sha,observations={},incidents=[],now=Date.now()}){
 let known=0,passing=0,mandatoryFailure=false,mandatoryUnknown=false;const components=[];
 for(const component of COMPONENTS){
  let cKnown=0,cPass=0;const probes=[];
  for(const [dimension,dimWeight] of Object.entries(DIMENSIONS)){
   const definitions=component.dimensions[dimension];const weight=component.weight*dimWeight/100/definitions.length;
   for(const def of definitions){
    const evidence=observations[def.id],at=Date.parse(evidence?.at);
    const exact=validSha(sha)&&evidence?.sha===sha&&typeof evidence?.source==='string'&&evidence.source.length>0&&Number.isFinite(at)&&at<=now;
    const stale=exact&&def.maxAgeMs!==null&&now-at>def.maxAgeMs;const valid=exact&&!stale;
    const status=valid&&['passed','failed'].includes(evidence.status)?evidence.status:'unknown';
    if(status!=='unknown'){known+=weight;cKnown+=weight;if(status==='passed'){passing+=weight;cPass+=weight;}}
    else if(def.mandatory)mandatoryUnknown=true;
    if(def.mandatory&&status==='failed')mandatoryFailure=true;
    probes.push({...def,dimension,weight,status,at:exact?evidence.at:null,source:exact?evidence.source:null,evidenceState:status!=='unknown'?'verified':stale?'stale':evidence?'unverified':'missing'});
   }
  }
  components.push({name:component.name,weight:component.weight,knownWeight:cKnown,passingWeight:cPass,probes});
 }
 const unresolved=incidents.filter(x=>x.state!=='resolved');
 const s1=unresolved.some(x=>x.severity==='S1'&&x.criticalImpact===true),s2=unresolved.some(x=>x.severity==='S2'&&x.criticalImpact===true);
 const round=x=>Math.round(x*1e6)/1e6;known=round(known);passing=round(passing);const complete=known===100,score=complete?passing:null;
 const color=mandatoryFailure||s1?'red':mandatoryUnknown||!complete?'unknown':score<80?'red':score<95||s2?'amber':'green';
 return {version:VERSION,sha,at:new Date(now).toISOString(),coverage:known,lower:passing,upper:round(passing+100-known),score,color,decision:mandatoryFailure||mandatoryUnknown||s1||s2||color!=='green'?'NO-GO':'GO',mandatoryFailure,mandatoryUnknown,components};
}
