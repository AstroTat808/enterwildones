import test from 'node:test';
import assert from 'node:assert/strict';
import { JOBS,COMPONENTS,DIMENSIONS,evaluateRelease,scoreHealth,digest } from '../netlify/functions/_platform-evidence-policy.mjs';
import { exactReleaseEvidence,scanEvidence,saveEvidence,listEvidence,validRecord } from '../netlify/functions/_platform-evidence.mjs';
import handler from '../netlify/functions/admin-platform-evidence.mjs';
import {createAdminSession} from '../netlify/functions/_admin-auth.mjs';
const sha='a'.repeat(40),prior='b'.repeat(40),deployId='deploy-synthetic-001',now=Date.parse('2026-12-20T20:00:00Z'),at=new Date(now).toISOString(),local={sha,deployId,url:'https://enterwildones.com'};
function fixture(){
 const runs=[],checks=[],jobsByRun={};let n=0;
 for(const [name,names] of Object.entries(JOBS)){
  if(['Passport visual QA','Accounting Database Certification'].includes(name))continue;
  const run={id:++n,name,head_sha:sha,event:'push',head_branch:'main',run_number:1,run_attempt:1,status:'completed',conclusion:'success'};runs.push(run);
  const all=[...names];if(name==='Production visual QA')all.push('WebKit mobile contract · ${{ matrix.suite }}${{ matrix.suffix }}','Turnstile forms · ${{ matrix.browser }}');
  jobsByRun[run.id]=all.map(jobName=>{const id=++n,conclusion=jobName.includes('${{')?'skipped':'success';checks.push({id,name:jobName,head_sha:sha,status:'completed',conclusion,app:{slug:'github-actions'}});return {id,run_id:run.id,head_sha:sha,name:jobName,status:'completed',conclusion,completed_at:at,check_run_url:'https://api.github.com/repos/AstroTat808/enterwildones/check-runs/'+id};});
 }
 return {sha,deployId,verifiedAt:at,changed:['netlify/functions/fictional.mjs'],runs,checks,statuses:[],jobsByRun,now};
}
const check=(f,name,props)=>{const c=f.checks.find(x=>x.name===name);Object.assign(c,props);Object.assign(Object.values(f.jobsByRun).flat().find(j=>j.id===c.id),props);};
test('exact complete mandatory jobs, conditional skip and path applicability',()=>{
 const f=fixture(),result=evaluateRelease(f);assert.equal(result.decision,'GO');assert.equal(result.counts.not_applicable,4);assert.equal(result.counts.failed,0);
 for(const path of ['site/passport.html','netlify/database/migrations/new.sql'])assert.equal(evaluateRelease({...f,changed:[path]}).decision,'PENDING');
 for(const c of ['failure','cancelled','skipped']){const bad=fixture();check(bad,'Release · Admin Interface QA · webkit',{conclusion:c});assert.equal(evaluateRelease(bad).decision,'NO-GO');}
 const bad=fixture();check(bad,'Release · Payment Tests',{status:'in_progress',conclusion:null});assert.equal(evaluateRelease(bad).decision,'PENDING');
 assert.equal(evaluateRelease({...f,checks:f.checks.slice(1)}).decision,'PENDING');
 assert.equal(evaluateRelease({...f,verifiedAt:new Date(now-16*60000).toISOString()}).decision,'PENDING');
 assert.equal(evaluateRelease({...f,statuses:[{id:900,context:'provider',state:'failure'}]}).decision,'NO-GO');
 assert.throws(()=>evaluateRelease({...f,runs:[{...f.runs[0],head_sha:prior}]}),/Inconsistent/);
});
test('collector checks publication twice, full listing, main ancestry and all job pages',async()=>{
 const f=fixture(),length=(rows,key)=>({total_count:rows.length,[key]:rows});
 const read=async path=>{
  if(path==='git/ref/heads/main')return {object:{sha}};
  if(path==='commits/'+sha)return {sha,parents:[{sha:prior},{sha:'c'.repeat(40)}]};
  if(path.startsWith('compare/'))return {status:'ahead',behind_by:0,merge_base_commit:{sha:prior},files:f.changed.map(filename=>({filename}))};
  if(path.startsWith('actions/runs?'))return length(f.runs,'workflow_runs');
  if(path.startsWith('commits/'+sha+'/check-runs'))return length(f.checks,'check_runs');
  if(path.startsWith('commits/'+sha+'/status'))return {sha,total_count:0,statuses:[]};
  const m=path.match(/^actions\/runs\/(\d+)\/jobs/);if(m)return length(f.jobsByRun[m[1]],'jobs');
  throw Error('Unexpected synthetic path');
 };
 assert.equal((await exactReleaseEvidence({local,read,identity:async()=>local,now})).decision,'GO');
 let calls=0;assert.equal((await exactReleaseEvidence({local,read,identity:async()=>++calls===1?local:{...local,deployId:'other-deploy'},now})).decision,'PENDING');
 assert.equal((await exactReleaseEvidence({local,read:async p=>p.includes('check-runs')?{total_count:f.checks.length+1,check_runs:f.checks}:read(p),identity:async()=>local,now})).decision,'PENDING');
 assert.equal((await exactReleaseEvidence({local:null,read:()=>assert.fail('No production access'),now})).decision,'PENDING');
});
test('weighted score no renormalization, mandatory overrides, stale evidence and severity',()=>{
 assert.equal(COMPONENTS.reduce((s,c)=>s+c.weight,0),100);assert.equal(Object.values(DIMENSIONS).reduce((s,w)=>s+w,0),100);
 const all=Object.fromEntries(COMPONENTS.flatMap(c=>Object.values(c.dimensions).flat()).map(p=>[p.id,{sha,status:'passed',at,source:'synthetic fixture'}]));
 assert.equal(scoreHealth({sha,observations:all,now}).score,100);
 assert.equal(scoreHealth({sha,observations:all,now}).color,'green');
 const missing={...all};delete missing['checkout-heartbeat'];const x=scoreHealth({sha,observations:missing,now});assert.equal(x.score,null);assert.equal(x.color,'unknown');assert.equal(x.decision,'NO-GO');assert.equal(x.upper,100);assert.ok(x.lower<100);
 const fail={...all,'payment-contract':{...all['payment-contract'],status:'failed'}};assert.equal(scoreHealth({sha,observations:fail,now}).color,'red');assert.equal(scoreHealth({sha,observations:fail,now}).decision,'NO-GO');
 const stale={...all,'checkout-heartbeat':{...all['checkout-heartbeat'],at:new Date(now-301000).toISOString()}};assert.equal(scoreHealth({sha,observations:stale,now}).score,null);
 assert.equal(scoreHealth({sha,observations:all,incidents:[{state:'open',severity:'S1',criticalImpact:true}],now}).color,'red');
 assert.equal(scoreHealth({sha,observations:all,incidents:[{state:'open',severity:'S2',criticalImpact:true}],now}).color,'amber');
 assert.equal(scoreHealth({sha:prior,observations:all,now}).coverage,0);
});
function memory(){const map=new Map();return {map,async setJSON(k,r,opts){assert.equal(opts.onlyIfNew,true);if(map.has(k))return {modified:false};map.set(k,structuredClone(r));return {modified:true};},async get(k){return structuredClone(map.get(k));},async *list({prefix}){yield {blobs:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}};}
test('archive is create-only, readback checked, historical scan and deduplicated alerts',async()=>{
 const f=fixture();check(f,'Release · Payment Tests',{conclusion:'failure'});
 const scan=await scanEvidence({local,now,releaseReader:async()=>evaluateRelease(f),adminReader:async()=>({sha,state:'failed',checkedAt:at,url:'https://github.com/AstroTat808/enterwildones/actions/runs/1/job/2',findings:['fake@example.invalid']}),logoReader:async()=>({sha,state:'unverified'})});
 assert.ok(!JSON.stringify(scan).includes('fake@example.invalid'));
 const store=memory(),a=await saveEvidence(scan,{store}),b=await saveEvidence(scan,{store});assert.equal(a.certificate.key,b.certificate.key);assert.equal(a.certificate.digest,b.certificate.digest);assert.equal(validRecord(a.certificate,a.certificate.key),true);
 assert.equal((await listEvidence({kind:'scan',store})).total,1);assert.equal((await listEvidence({kind:'alert',store})).total,2);
 assert.match(a.certificate.archive,/not cryptographically signed/);
 store.map.get(a.certificate.key).release.decision='GO';await assert.rejects(listEvidence({store}),/integrity/);
 assert.equal(digest({b:1,a:2}),digest({a:2,b:1}));
});
test('protected redacted read requires cookie, production origin, and GET',async()=>{
 process.env.WILDONES_ADMIN_SESSION_SECRET='synthetic-evidence-local';globalThis.Netlify={context:{deploy:{context:'production'}}};
 const url='https://enterwildones.com/admin/platform-evidence',cookie='wildones_admin='+createAdminSession();
 assert.equal((await handler(new Request(url))).status,401);assert.equal((await handler(new Request(url,{headers:{authorization:'Bearer dummy'}}))).status,401);
 assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie}}))).status,405);
 assert.equal((await handler(new Request('https://preview.invalid/admin/platform-evidence',{headers:{cookie}}))).status,403);
 const r=await handler(new Request(url,{headers:{cookie}}));assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.match(await r.text(),/Historical|historical/);
});
test('unexpected workflows and jobs are checked but free-text names are never persisted',()=>{
 const f=fixture();
 const workflow={id:900,name:'Untrusted name fake@example.invalid',head_sha:sha,event:'push',head_branch:'main',run_number:1,run_attempt:1,status:'completed',conclusion:'success'};
 const job={id:901,run_id:900,head_sha:sha,name:'Untrusted job redacted@example.invalid',status:'completed',conclusion:'success',completed_at:at,check_run_url:'https://api.github.com/repos/AstroTat808/enterwildones/check-runs/902'};
 f.runs.push(workflow);f.jobsByRun[900]=[job];f.checks.push({id:902,head_sha:sha,name:job.name,status:'completed',conclusion:'success',app:{slug:'github-actions'}});
 const result=evaluateRelease(f);assert.equal(result.decision,'GO');assert.ok(!JSON.stringify(result).includes('@example.invalid'));assert.ok(result.rows.some(x=>x.name==='Additional job 901'));
 job.conclusion='failure';f.checks.at(-1).conclusion='failure';assert.equal(evaluateRelease(f).decision,'NO-GO');
 f.checks.push({...f.checks.at(-1)});assert.throws(()=>evaluateRelease(f),/duplicate/);
});
test('missing runtime identity and unavailable admin source persist unknown, never a certificate',async()=>{
 const store=memory();
 const scan=await scanEvidence({local:null,now,adminReader:async()=>{throw Error('Synthetic network unavailable');},logoReader:async()=>({state:'unverified'})});
 assert.equal(scan.release.decision,'PENDING');assert.equal(scan.health.score,null);
 const result=await saveEvidence(scan,{store});assert.equal(result.certificate,null);
 assert.equal(result.saved.sha,null);assert.equal(result.saved.certificateKey,null);
 await saveEvidence(scan,{store});assert.equal((await listEvidence({kind:'scan',store})).total,1);
 const later=await scanEvidence({local:null,now:now+86400000});await saveEvidence(later,{store});
 assert.equal((await listEvidence({kind:'scan',store})).total,2);assert.equal((await listEvidence({kind:'alert',store})).total,1);assert.equal((await listEvidence({kind:'certificate',store})).total,0);
});
test('stale evidence retains redacted source/time; known CI browser failure cannot be overwritten',async()=>{
 const f=fixture();check(f,'Release · Admin Interface QA · webkit',{conclusion:'failure'});
 const scan=await scanEvidence({local,now,releaseReader:async()=>evaluateRelease(f),adminReader:async()=>({sha,state:'passed',checkedAt:at,url:'https://github.com/AstroTat808/enterwildones/actions/runs/1/job/2'}),logoReader:async()=>({sha,state:'passed',checkedAt:new Date(now-86401000).toISOString(),url:'https://github.com/AstroTat808/enterwildones/actions/runs/1/job/3'})});
 const probes=scan.health.components.flatMap(c=>c.probes);
 assert.equal(probes.find(p=>p.id==='admin-browser').status,'failed');const stale=probes.find(p=>p.id==='logo-scan');assert.equal(stale.evidenceState,'stale');assert.equal(stale.status,'unknown');assert.ok(stale.at);assert.ok(stale.source);
});
