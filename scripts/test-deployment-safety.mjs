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
