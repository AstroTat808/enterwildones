// Deterministic, non-mutating technical incident policy. Callers must supply
// server-verified normalized evidence, never client assertions or raw logs.
import { digest,validSha,JOBS } from './_platform-evidence-policy.mjs';
import { EVENTS } from './_events.mjs';
export const INCIDENT_VERSION='technical-incidents-v1';
export const REALMS=Object.freeze(['platform',...Object.keys(EVENTS)]);
export const LIMITS=Object.freeze({s1Window:300000,s1Rate:0.5,s1Min:10,s2Window:900000,s2Rate:0.1,s2Min:20,fulfillmentSla:600000});
export const TARGETS=Object.freeze({S1:{ackMinutes:5,updateMinutes:15},S2:{ackMinutes:15,updateMinutes:60},S3:{ackBusinessHours:4,updateDays:1},S4:{ackBusinessDays:1,update:'next release'}});
const rank={S1:1,S2:2,S3:3,S4:4};
const groupNames=new Set(['stripe-verified-event','inventory-reconciliation','fulfillment-reconciliation','checkout-service','provider-health','independent-service-probe','security-reconciliation']);
const outcomes=new Set(['success','technical-failure','normal-decline','abandoned','cancelled','pending','optional-failure','unfulfilled','integrity-breach','outage','unknown']);
const sha256=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const finiteAt=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const fixedCode=new Set(['repository-checkout','browser-execution','source-validation','dependency-install','artifact-evidence','deployment-confirmation','unknown']);
const knownJob=(workflow,name)=>Object.hasOwn(JOBS,workflow)&&JOBS[workflow].includes(name);
const jobUrl=(run,job)=>'https://github.com/AstroTat808/enterwildones/actions/runs/'+run+'/job/'+job;
const goodId=x=>Number.isSafeInteger(x)&&x>0;
// Only known, checked failures are incident observations. Unknown release
// evidence is a monitoring fault, never proof of customer-impacting outage.
export function ciObservations(scan){
 if(!scan||!finiteAt(Date.parse(scan.checkedAt)))return [];
 const build=validSha(scan.sha)?scan.sha:null;
 const detectedAt=new Date(Date.parse(scan.checkedAt)).toISOString(),items=[];
 if(build&&scan.release?.verifiedAt){
  for(const row of scan.release.rows||[]){
   if(row.status!=='failed'||!goodId(row.runId)||!goodId(row.jobId)||row.url!==jobUrl(row.runId,row.jobId))continue;
   const known=knownJob(row.workflow,row.name),stage=fixedCode.has(row.failureStage)?row.failureStage:'unknown';
   const component=known?row.workflow+': '+row.name:'Additional CI job '+row.jobId;
   const fingerprint=digest({version:INCIDENT_VERSION,realm:'platform',source:'release-ci',component,stage});
   const observationId=digest({fingerprint,sha:scan.sha,jobId:row.jobId});
   items.push({version:INCIDENT_VERSION,fingerprint,observationId,realm:'platform',sha:scan.sha,source:'release-ci',component,stage,severity:'S3',criticalImpact:false,detectedAt,
    evidenceAt:typeof row.checkedAt==='string'&&finiteAt(Date.parse(row.checkedAt))?new Date(Date.parse(row.checkedAt)).toISOString():null,evidenceUrl:row.url,
    symptom:'CI job did not pass',probableCause:stage==='unknown'?'unknown':stage,confidence:stage==='unknown'?'unknown':'low',confirmedCause:false});
  }
 }
 if(scan.release?.decision==='PENDING'&&scan.release?.rows?.some(r=>r.status==='unknown')){
  const fingerprint=digest({version:INCIDENT_VERSION,realm:'platform',source:'release-evidence',component:'Release verification',stage:'unknown'});
  items.push({version:INCIDENT_VERSION,fingerprint,observationId:digest({fingerprint,sha:build,unknownDay:build?null:new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Honolulu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(detectedAt))}),realm:'platform',sha:build,source:'release-evidence',component:'Release verification',stage:'unknown',severity:'S3',criticalImpact:false,detectedAt,evidenceAt:null,evidenceUrl:null,symptom:'Mandatory evidence missing or incomplete',probableCause:'unknown',confidence:'unknown',confirmedCause:false});
 }
 return items;
}
// Pure synthetic-ready policy for future trusted provider/service adapters.
// Signal IDs/attempt IDs are digests of verified internal identities. No raw
// provider IDs, metadata, contact details, or request bodies are retained.
export function classifyImpact({realm,signals,now=Date.now()}){
 if(!REALMS.includes(realm)||!Array.isArray(signals)||!finiteAt(now))throw Error('Invalid classification scope');
 const unique=new Map(), conflicted=new Set();
 for(const e of signals){
  if(e?.verified!==true||e.realm!==realm||!groupNames.has(e.sourceGroup)||!sha256(e.signalId)||!sha256(e.evidenceDigest)||!outcomes.has(e.outcome)||!finiteAt(e.at)||e.at>now||now-e.at>LIMITS.s2Window)continue;
  if(conflicted.has(e.signalId))continue;
  const prior=unique.get(e.signalId);
  if(!prior)unique.set(e.signalId,e);
  else if(digest(prior)!==digest(e)){unique.delete(e.signalId);conflicted.add(e.signalId);}
 }
 const rows=[...unique.values()];
 const recent=window=>rows.filter(e=>now-e.at<=window);
 const sources=entries=>new Set(entries.map(e=>e.sourceGroup)).size;
 const cohorts=entries=>{
  const attempts=new Map();
  for(const e of entries){
   if(!sha256(e.attemptDigest)||!['success','technical-failure','normal-decline','abandoned','cancelled'].includes(e.outcome))continue;
   const existing=attempts.get(e.attemptDigest);
   // Conflicting outcomes across independent evidence are UNKNOWN, not
   // hand-picked failures or passes. Exclude unresolved attempts from rate.
   if(existing===undefined)attempts.set(e.attemptDigest,e.outcome);
   else if(existing!==e.outcome)attempts.set(e.attemptDigest,'conflict');
  }
  const observed=[...attempts.values()].filter(o=>o!=='conflict'),failures=observed.filter(o=>o==='technical-failure').length;
  return {summary:{attempts:observed.length,failures,rate:observed.length?failures/observed.length:null,conflicts:[...attempts.values()].filter(o=>o==='conflict').length},failureIds:new Set([...attempts].filter(([,outcome])=>outcome==='technical-failure').map(([id])=>id))};
 };
 const t5=recent(LIMITS.s1Window),shortCohort=cohorts(t5),longCohort=cohorts(rows),short=shortCohort.summary,long=longCohort.summary;
 const result=(severity,reason,criticalImpact=false)=>({severity,reason,criticalImpact,short,long,targets:severity?TARGETS[severity]:null,automaticAction:'none'});
 // Independently verified integrity/availability observations must correlate
 // to the same fault signature, not merely happen in the same realm.
 const faultGroups=(entries,outcome)=>{const groups=new Map();for(const e of entries.filter(x=>x.outcome===outcome&&sha256(x.faultDigest))){const group=groups.get(e.faultDigest)||[];group.push(e);groups.set(e.faultDigest,group);}return [...groups.values()];};
 if(faultGroups(rows,'integrity-breach').some(g=>sources(g)>=2))return result('S1','independently-confirmed-systemic-integrity',true);
 if(faultGroups(rows,'outage').some(g=>sources(g)>=3&&Math.max(...g.map(e=>e.at))-Math.min(...g.map(e=>e.at))>=LIMITS.s1Window))return result('S1','sustained-independent-outage',true);
 if(short.attempts>=LIMITS.s1Min&&short.rate>=LIMITS.s1Rate&&sources(t5.filter(e=>e.outcome==='technical-failure'&&shortCohort.failureIds.has(e.attemptDigest)))>=2)return result('S1','technical-failure-rate-critical',true);
 if(long.attempts>=LIMITS.s2Min&&long.rate>=LIMITS.s2Rate)return result('S2','technical-failure-rate-high',true);
 const critical=rows.filter(e=>e.outcome==='technical-failure'&&e.criticalTransaction===true&&longCohort.failureIds.has(e.attemptDigest));
 if(new Set(critical.map(e=>e.attemptDigest)).size>=2&&sources(critical)>=2)return result('S2','independent-critical-failures',true);
 if(rows.some(e=>e.outcome==='unfulfilled'&&e.paidVerified===true&&e.pendingExpected!==true&&finiteAt(e.paidAt)&&e.paidAt<=e.at&&e.at-e.paidAt>=LIMITS.fulfillmentSla))return result('S2','verified-paid-order-past-fulfillment-sla',true);
 if(rows.some(e=>['technical-failure','unfulfilled','integrity-breach','outage'].includes(e.outcome)))return result('S3','unconfirmed-or-isolated-technical-fault');
 if(!rows.length||rows.some(e=>e.outcome==='unknown')||long.conflicts||conflicted.size)return result(null,'insufficient-or-ambiguous-evidence');
 return result(null,'no-verified-technical-fault-in-sample');
}
export function summarizeIncident(observations){
 if(!observations.length)throw Error('No observations');
 const rows=[...observations].sort((a,b)=>a.detectedAt.localeCompare(b.detectedAt)||a.observationId.localeCompare(b.observationId));
 const first=rows[0],last=rows.at(-1);
 if(rows.some(r=>r.fingerprint!==first.fingerprint||r.realm!==first.realm))throw Error('Incident scope mismatch');
 const severity=rows.reduce((s,r)=>rank[r.severity]<rank[s]?r.severity:s,first.severity);
 return {fingerprint:first.fingerprint,realm:first.realm,source:first.source,component:first.component,stage:first.stage,detectedAt:first.detectedAt,lastDetectedAt:last.detectedAt,sha:last.sha,
  severity,criticalImpact:rows.some(r=>r.criticalImpact===true),state:'open',assignee:null,resolvedAt:null,mttrMinutes:null,targets:TARGETS[severity],
  occurrenceCount:rows.length,buildCount:new Set(rows.map(r=>r.sha).filter(validSha)).size,recurrence:rows.length>1,
  symptom:last.symptom,probableCause:last.probableCause,confidence:last.confidence,confirmedCause:last.confirmedCause,history:rows,remediation:'Review linked evidence. No automated corrective action.'};
}
