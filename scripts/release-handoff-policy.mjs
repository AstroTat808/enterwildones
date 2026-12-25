// OFFLINE CONTRACT / REHEARSAL ONLY. Not a production grant writer or runtime
// sales override. Trusted server integrations must independently verify every
// observation and signature before a later implementation can use this model.
const SHA=/^[a-f0-9]{40}$/;
const DIGEST=/^[a-f0-9]{64}$/;
const present=x=>typeof x==='string'&&x.length>0;
const same=(a,b)=>present(a)&&a===b;
const exactSha=x=>SHA.test(x||'');
const exactDigest=x=>DIGEST.test(x||'');
export const MAX_EVIDENCE_AGE_MS=5*60*1000;
function fresh(t,now){return Number.isFinite(t)&&t<=now&&now-t<=MAX_EVIDENCE_AGE_MS;}
/**
 * Model an authenticated release controller's final pre-publication decision.
 * Inputs are verified observations, never request-body claims. Returns a
 * diagnostic only; it cannot publish, open sales, write authorization or send.
 */
export function evaluateHandoff({incumbent,provider,candidate,gate,evidence,approval,now=Date.now()}={}){
 const failures=[];
 const must=(ok,code)=>{if(!ok)failures.push(code);};
 must(gate?.open===true&&fresh(gate?.observedAt,now)&&present(gate?.epoch)&&same(gate?.operationId,incumbent?.operationId)&&
   exactDigest(gate?.authorizationDigest)&&same(gate.authorizationDigest,incumbent?.authorizationDigest),'LIVE_AUTHORIZATION_CHANGED');
 must(incumbent?.runtimeOpen===true&&exactSha(incumbent?.sha)&&present(incumbent?.deployId)&&fresh(incumbent?.observedAt,now),'INCUMBENT_NOT_VERIFIED_OPEN');
 must(provider?.autoPublishLocked===true&&fresh(provider?.observedAt,now)&&same(provider?.publishedSha,incumbent?.sha)&&same(provider?.publishedDeployId,incumbent?.deployId),'INCUMBENT_NOT_PINNED');
 must(exactSha(candidate?.sha)&&candidate.sha!==incumbent?.sha&&present(candidate?.deployId)&&candidate.deployId!==incumbent?.deployId&&
   same(provider?.readyCandidateSha,candidate?.sha)&&same(provider?.readyCandidateDeployId,candidate?.deployId)&&provider?.candidateContext==='production','CANDIDATE_ARTIFACT_NOT_EXACT');
 must(exactDigest(candidate?.artifactDigest)&&exactDigest(candidate?.configDigest)&&same(evidence?.artifactDigest,candidate?.artifactDigest)&&same(evidence?.configDigest,candidate?.configDigest)&&
   same(evidence?.sha,candidate?.sha)&&same(evidence?.deployId,candidate?.deployId)&&fresh(evidence?.observedAt,now),'CANDIDATE_EVIDENCE_STALE_OR_MISMATCHED');
 must(evidence?.releaseCertification==='passed'&&evidence?.productionReadOnlyChecks==='passed'&&evidence?.checkoutContract==='passed'&&evidence?.webhookContract==='passed'&&evidence?.inventoryReconciled===true&&evidence?.archiveHealthy===true&&evidence?.sameSharedData===true&&evidence?.backwardCompatibleSchema===true&&evidence?.inFlightCheckoutCompatible===true&&evidence?.noSendRehearsal===true,'CANDIDATE_CHECKS_INCOMPLETE');
 must(same(evidence?.epoch,gate?.epoch)&&same(evidence?.incumbentAuthorizationDigest,gate?.authorizationDigest)&&same(evidence?.rehearsalDigest,gate?.rehearsalDigest)&&exactDigest(gate?.rehearsalDigest)&&same(evidence?.commercialTermsDigest,gate?.commercialTermsDigest)&&exactDigest(gate?.commercialTermsDigest),'LIVE_EVIDENCE_CHANGED');
 must(approval?.verified===true&&approval?.revoked!==true&&same(approval?.sha,candidate?.sha)&&same(approval?.deployId,candidate?.deployId)&&same(approval?.artifactDigest,candidate?.artifactDigest)&&same(approval?.configDigest,candidate?.configDigest)&&same(approval?.epoch,gate?.epoch)&&same(approval?.incumbentAuthorizationDigest,gate?.authorizationDigest)&&
   exactDigest(evidence?.certificateDigest)&&same(approval?.certificateDigest,evidence?.certificateDigest)&&Number.isFinite(approval?.expiresAt)&&approval.expiresAt>now,'CANDIDATE_APPROVAL_MISSING_OR_EXPIRED');
 must(['sales-only','full'].includes(gate?.scope)&&approval?.scope===gate?.scope&&evidence?.scope===gate?.scope&&evidence?.campaignAuthorizationInherited===false,'SCOPE_OR_CAMPAIGN_CHANGED');
 const order=evidence?.order;
 const verifiedOrder=gate?.firstOrderStatus==='verified'&&order?.status==='verified'&&exactDigest(order?.proofDigest)&&same(order?.proofDigest,gate?.firstOrderProofDigest);
 const deferredOrder=order?.status==='awaiting_first_order'&&gate?.firstOrderStatus==='awaiting_first_order'&&approval?.deferral?.verified===true&&same(approval?.deferral?.sha,candidate?.sha)&&same(approval?.deferral?.originalOperationId,gate?.operationId)&&Number.isFinite(approval?.deferral?.expiresAt)&&approval.deferral.expiresAt>now&&Number.isFinite(gate?.deferralExpiresAt)&&approval.deferral.expiresAt<=gate.deferralExpiresAt&&order?.watchFresh===true;
 must(gate?.firstOrderStatus!=='blocked'&&(verifiedOrder||deferredOrder),'FIRST_ORDER_NOT_VERIFIED_OR_PROPERLY_DEFERRED');
 if(gate?.scope==='sales-only')must(approval?.salesException?.verified===true&&same(approval?.salesException?.sha,candidate?.sha)&&same(approval?.salesException?.rehearsalDigest,gate?.rehearsalDigest)&&Number.isFinite(approval?.salesException?.expiresAt)&&approval.salesException.expiresAt>now&&Number.isFinite(gate?.salesExceptionExpiresAt)&&approval.salesException.expiresAt<=gate.salesExceptionExpiresAt,'SALES_ONLY_EXCEPTION_NOT_CURRENT');
 return {ready:failures.length===0,failures};
}
