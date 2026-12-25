import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateHandoff} from './release-handoff-policy.mjs';
const now=1730000000000, sha='a'.repeat(40), next='b'.repeat(40);
const d=n=>n.repeat(64);
function fixture(){
 const incumbent={sha,deployId:'old',runtimeOpen:true,observedAt:now,operationId:'op',authorizationDigest:d('a')};
 const provider={autoPublishLocked:true,observedAt:now,publishedSha:sha,publishedDeployId:'old',readyCandidateSha:next,readyCandidateDeployId:'new',candidateContext:'production'};
 const candidate={sha:next,deployId:'new',artifactDigest:d('b'),configDigest:d('c')};
 const gate={open:true,observedAt:now,epoch:'epoch',operationId:'op',authorizationDigest:d('a'),rehearsalDigest:d('d'),commercialTermsDigest:d('e'),scope:'sales-only',firstOrderStatus:'awaiting_first_order',deferralExpiresAt:now+600000,salesExceptionExpiresAt:now+700000};
 const evidence={...candidate,observedAt:now,releaseCertification:'passed',productionReadOnlyChecks:'passed',checkoutContract:'passed',webhookContract:'passed',inventoryReconciled:true,archiveHealthy:true,sameSharedData:true,backwardCompatibleSchema:true,inFlightCheckoutCompatible:true,noSendRehearsal:true,epoch:gate.epoch,incumbentAuthorizationDigest:gate.authorizationDigest,rehearsalDigest:gate.rehearsalDigest,commercialTermsDigest:gate.commercialTermsDigest,certificateDigest:d('f'),scope:gate.scope,campaignAuthorizationInherited:false,order:{status:'awaiting_first_order',watchFresh:true}};
 const approval={...candidate,verified:true,revoked:false,epoch:gate.epoch,incumbentAuthorizationDigest:gate.authorizationDigest,certificateDigest:evidence.certificateDigest,scope:gate.scope,expiresAt:now+600000,deferral:{verified:true,sha:next,originalOperationId:gate.operationId,expiresAt:now+500000},salesException:{verified:true,sha:next,rehearsalDigest:gate.rehearsalDigest,expiresAt:now+600000}};
 return {incumbent,provider,candidate,gate,evidence,approval,now};
}
test('exact independently certified candidate can be considered, incumbent is unchanged',()=>{
 const input=fixture(),before=structuredClone(input);
 assert.deepEqual(evaluateHandoff(input),{ready:true,failures:[]});
 assert.deepEqual(input,before);
});
const cases=[
 ['owner close',x=>{x.gate.open=false},'LIVE_AUTHORIZATION_CHANGED'],
 ['authorization race',x=>{x.gate.authorizationDigest=d('9')},'LIVE_AUTHORIZATION_CHANGED'],
 ['epoch changed',x=>{x.gate.epoch='other'},'LIVE_EVIDENCE_CHANGED'],
 ['unknown sales',x=>{x.incumbent.runtimeOpen=false},'INCUMBENT_NOT_VERIFIED_OPEN'],
 ['publish already changed',x=>{x.provider.publishedDeployId='unexpected'},'INCUMBENT_NOT_PINNED'],
 ['automatic publication enabled',x=>{x.provider.autoPublishLocked=false},'INCUMBENT_NOT_PINNED'],
 ['preview context',x=>{x.provider.candidateContext='deploy-preview'},'CANDIDATE_ARTIFACT_NOT_EXACT'],
 ['candidate bytes changed',x=>{x.candidate.artifactDigest=d('9')},'CANDIDATE_EVIDENCE_STALE_OR_MISMATCHED'],
 ['configuration drift',x=>{x.candidate.configDigest=d('9')},'CANDIDATE_EVIDENCE_STALE_OR_MISMATCHED'],
 ['stale evidence',x=>{x.evidence.observedAt=now-300001},'CANDIDATE_EVIDENCE_STALE_OR_MISMATCHED'],
 ['CI failure',x=>{x.evidence.releaseCertification='failed'},'CANDIDATE_CHECKS_INCOMPLETE'],
 ['webhook risk',x=>{x.evidence.webhookContract='failed'},'CANDIDATE_CHECKS_INCOMPLETE'],
 ['in flight mismatch',x=>{x.evidence.inFlightCheckoutCompatible=false},'CANDIDATE_CHECKS_INCOMPLETE'],
 ['schema destructive',x=>{x.evidence.backwardCompatibleSchema=false},'CANDIDATE_CHECKS_INCOMPLETE'],
 ['rehearsal changed',x=>{x.gate.rehearsalDigest=d('8')},'LIVE_EVIDENCE_CHANGED'],
 ['wrong SHA approval',x=>{x.approval.sha=sha},'CANDIDATE_APPROVAL_MISSING_OR_EXPIRED'],
 ['expired approval',x=>{x.approval.expiresAt=now},'CANDIDATE_APPROVAL_MISSING_OR_EXPIRED'],
 ['revoked approval',x=>{x.approval.revoked=true},'CANDIDATE_APPROVAL_MISSING_OR_EXPIRED'],
 ['campaign inheritance',x=>{x.evidence.campaignAuthorizationInherited=true},'SCOPE_OR_CAMPAIGN_CHANGED'],
 ['admission scope escalation',x=>{x.approval.scope='full'},'SCOPE_OR_CAMPAIGN_CHANGED'],
 ['purchase watch failed',x=>{x.gate.firstOrderStatus='blocked'},'FIRST_ORDER_NOT_VERIFIED_OR_PROPERLY_DEFERRED'],
 ['expired deferral',x=>{x.approval.deferral.expiresAt=now},'FIRST_ORDER_NOT_VERIFIED_OR_PROPERLY_DEFERRED'],
 ['deferral deadline extension',x=>{x.approval.deferral.expiresAt=now+700000},'FIRST_ORDER_NOT_VERIFIED_OR_PROPERLY_DEFERRED'],
 ['stale watch',x=>{x.evidence.order.watchFresh=false},'FIRST_ORDER_NOT_VERIFIED_OR_PROPERLY_DEFERRED'],
 ['expired sales-only approval',x=>{x.approval.salesException.expiresAt=now},'SALES_ONLY_EXCEPTION_NOT_CURRENT'],
 ['sales-only scope changed',x=>{x.approval.salesException.sha=sha},'SALES_ONLY_EXCEPTION_NOT_CURRENT']
];
for(const [label,mutate,code] of cases)test(label+' prevents handoff',()=>{
 const input=fixture();mutate(input);
 const result=evaluateHandoff(input);assert.equal(result.ready,false);assert.ok(result.failures.includes(code),JSON.stringify(result));
});
test('verified first customer proof eliminates new paid rehearsal, but must match durable evidence',()=>{
 const x=fixture();x.gate.firstOrderStatus='verified';x.gate.firstOrderProofDigest=d('7');x.evidence.order={status:'verified',proofDigest:d('7')};delete x.approval.deferral;
 assert.equal(evaluateHandoff(x).ready,true);
 x.evidence.order.proofDigest=d('8');assert.equal(evaluateHandoff(x).ready,false);
});
test('missing evidence never passes',()=>assert.equal(evaluateHandoff().ready,false));
