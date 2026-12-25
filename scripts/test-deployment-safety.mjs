import assert from 'node:assert/strict';
import test from 'node:test';
import {deploymentSafety} from '../netlify/functions/_deployment-safety.mjs';
const sha='a'.repeat(40),other='b'.repeat(40),id='1'.repeat(24),candidateId='2'.repeat(24);
const incumbent={id,sha,state:'ready',current:true,locked:true,publishedAt:'2026-12-21T13:00:00Z'};
const candidate={id:candidateId,sha:other,state:'ready',current:false,publishedAt:null,createdAt:'2026-12-21T14:00:00Z'};
const base={sales:'open',provider:{available:true,current:incumbent,history:[incumbent]},identityConfirmed:true,mainSha:sha,live:{ready:true,sha,event:'push'}};
const ready={...base,mainSha:other,candidate,provider:{...base.provider,history:[candidate,incumbent]},
 main:{sha:other,event:'push',ready:true,attested:true}};
const has=(v,c)=>v.findings.some(x=>x.code===c);
test('locked, positively identified open sales with no new builds are protected, not publishable',()=>{
 const r=deploymentSafety(base);assert.equal(r.interruptionRisk,'protected');assert.equal(r.attempted,false);
 assert.equal(r.decision,'hold');assert.equal(r.publicationAuthorized,false);
});
test('unlocked, missing and ambiguous lock are critical during open or unknown sales',()=>{
 for(const locked of [false,null,undefined,'true'])for(const sales of ['open','unknown']){
  const r=deploymentSafety({...base,sales,provider:{...base.provider,current:{...incumbent,locked}}});
  assert.equal(r.interruptionRisk,'critical');assert.equal(r.candidateReviewReady,false);assert.ok(has(r,'PUBLICATION_LOCK_UNVERIFIED'));
 }
});
test('unknown provider, main or runtime identity fails closed',()=>{
 for(const patch of [{provider:{available:false}},{mainSha:null},{identityConfirmed:false},{sales:'unknown'}]){
  const r=deploymentSafety({...ready,...patch});assert.equal(r.decision,'hold');assert.equal(r.interruptionRisk,'critical');
 }
});
test('locked new main push or failed certification is a held attempt, not a live interruption',()=>{
 const r=deploymentSafety({...ready,main:{sha:other,event:'push',ready:false,attested:false}});
 assert.equal(r.attempted,true);assert.equal(r.interruptionRisk,'warning');assert.ok(has(r,'CANDIDATE_CERTIFICATION_UNVERIFIED'));assert.equal(r.candidateReviewReady,false);
});
test('only an exact attested production main candidate becomes reviewable; never publishable',()=>{
 const r=deploymentSafety(ready);assert.equal(r.decision,'review_handoff');assert.equal(r.candidateReviewReady,true);
 assert.equal(r.publicationAuthorized,false);assert.ok(has(r,'PROTECTED_HANDOFF_REQUIRED'));
});
test('reject PR-only certification, wrong SHA, wrong deploy, published or ambiguous candidate',()=>{
 for(const patch of [{main:{...ready.main,event:'pull_request'}},{main:{...ready.main,sha}},{main:{...ready.main,attested:false}},{candidate:{...candidate,id}},{candidate:{...candidate,publishedAt:'2026-12-21T14:01:00Z'}},{candidateAmbiguous:true},{live:{ready:false,sha,event:'push'}},{live:{ready:true,sha:other,event:'push'}}]){
  const r=deploymentSafety({...ready,...patch});assert.equal(r.candidateReviewReady,false);assert.equal(r.publicationAuthorized,false);
 }
});
test('same-SHA production rebuild after incumbent publication is separately observed',()=>{
 const d={...candidate,sha};const r=deploymentSafety({...base,provider:{...base.provider,history:[d,incumbent]}});
 assert.equal(r.attempted,true);assert.equal(r.interruptionRisk,'warning');assert.deepEqual(r.observedProductionAttempts,[{id:candidateId,sha,state:'ready'}]);
});
test('closed sales do not remove release hold',()=>{
 const r=deploymentSafety({...ready,sales:'closed'});assert.equal(r.interruptionRisk,'not_active');assert.equal(r.decision,'hold');assert.equal(r.publicationAuthorized,false);
});

import {netlifyChecks,securityReadiness} from '../netlify/functions/_deployment-safety.mjs';
import {nativeObservation} from '../netlify/functions/_deployment-center.mjs';
const rules=['Header rules','Redirect rules'].map((name,i)=>({id:50+i,head_sha:sha,
 name:name+' - enterwildones',app:{id:13473,slug:'netlify'},status:'completed',conclusion:'success',
 details_url:'https://app.netlify.com/projects/enterwildones/deploys/'+candidateId}));
test('trust both rule checks only from the exact app, commit, site and deployment',()=>{
 assert.equal(netlifyChecks(rules,sha).status,'verified');
 assert.equal(netlifyChecks([...rules,rules[0]],sha).status,'blocked');
 assert.equal(netlifyChecks(null,sha).status,'unknown');
 for(const patch of [{app:{id:1,slug:'netlify'}},{head_sha:other},{conclusion:'failure'},
   {status:'in_progress'},{details_url:rules[0].details_url+'?token=redacted'},
   {details_url:rules[0].details_url.replace(candidateId,id)},{details_url:rules[0].details_url.replace('enterwildones','unrelated')}]){
   const check=netlifyChecks([{...rules[0],...patch},rules[1]],sha);
   assert.notEqual(check.status,'verified');assert.equal(check.deployId,null);
 }
});
test('job token stays on github.com and a passing observation never authorizes publication',async()=>{
 const calls=[];
 const result=await nativeObservation(sha,'synthetic',async(url,o)=>{
   const host=new URL(url).hostname;calls.push(host);
   assert.equal(o.method,'GET');assert.equal(o.redirect,'error');assert.equal(o.cache,'no-store');
   if(host==='api.github.com'){
     assert.equal(o.headers.Authorization,'Bearer synthetic');
     assert.ok(url.includes('/commits/'+sha+'/check-runs?filter=latest'));
     return Response.json({total_count:2,check_runs:rules});
   }
   assert.equal(host,'enterwildones.com');assert.equal(o.headers?.Authorization,undefined);
   return Response.json({salesOpen:true,event:{eventId:'aureva-2026',ticketSalesOpen:true},currency:'usd',current:{phase:1,priceCents:5500}});
 });
 assert.equal(calls.length,2);assert.equal(result.app.status,'verified');
 assert.equal(result.offer,true);assert.equal(result.sales,'open');
 assert.equal(result.publicationAuthorized,false);assert.doesNotMatch(JSON.stringify(result),/synthetic/);
 await assert.rejects(nativeObservation('main','',()=>assert.fail('invalid SHA')));
});
test('missing pages or network failure cannot become positive evidence',async()=>{
 const r=await nativeObservation(sha,'',async url=>{
   if(url.includes('github.com'))return Response.json({total_count:3,check_runs:rules});
   throw Error('unavailable');
 });
 assert.equal(r.app.status,'unknown');assert.equal(r.sales,'unknown');assert.equal(r.offer,null);
});
test('readiness distinguishes unavailable locks, missing credentials and incomplete evidence',()=>{
 const r=securityReadiness({provider:{available:false,reason:'NETLIFY_RELEASE_READ_TOKEN_MISSING'}});
 assert.equal(r.total,11);assert.equal(r.verified,0);
 assert.equal(r.checks.find(x=>x.key==='metadata').status,'blocked');
 assert.equal(r.checks.find(x=>x.key==='lock').status,'unknown');
 assert.equal(r.protectedSteps.length,5);
 const full=securityReadiness({...ready,offer:true,treeReview:'verified',main:{...ready.main,available:true},live:{...ready.live,available:true}});
 assert.equal(full.verified,full.total);
 assert.equal(full.publicationAuthorized,undefined);
});
test('only pending PR evidence is polled, with a strict limit and a single sales read',async()=>{
 for(const [mode,expected,tries] of [['completes','verified',2],['pending','pending',5],['failure','blocked',1],['missing','unknown',1]]){
  let calls=0,pauses=0,sales=0;
  const result=await nativeObservation(sha,'',async url=>{
    if(url.includes('enterwildones.com')){sales++;return Response.json({});}
    calls++;
    if(mode==='missing')throw Error('no evidence');
    const check_runs=mode==='failure'?[rules[0],{...rules[1],conclusion:'failure'}]:
      mode==='completes'&&calls>1?rules:[rules[0]];
    return Response.json({total_count:check_runs.length,check_runs});
  },true,async ms=>{assert.equal(ms,5000);pauses++;});
  assert.equal(result.app.status,expected);assert.equal(calls,tries);assert.equal(pauses,tries-1);assert.equal(sales,1);
 }
});
