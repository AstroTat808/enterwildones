import {githubRead,certification} from './_deployment-center.mjs';
import {SITE_ID,CANONICAL,findCandidate,netlifyReader,verifyTarget,validDeploy,validSha} from './_release-target.mjs';
import {runtimeIdentity,runtimeConfigFingerprint,verifiedGrant,prepareGrant,currentPreparationLease} from './_release-grant.mjs';
import {anchorDigest,digest,confirmation,GRANT_WINDOW_MS,compatibilityAllowed,qualifyAdminTransition,readAdminReview,adminReviewMatchesGrant,INITIAL_RELEASE_BASE,canOpenDeployment} from './_release-grant-policy.mjs';
import {salesAuthorization,runtimeSalesGates,deployedReleaseCertification} from './_sales-control.mjs';
import {readLaunchHistoryRecord} from './_launch-history.mjs';
import {verifiedLaunchReport} from './_final-launch-report.mjs';
import {commissioningReport} from './_commissioning-control.mjs';
import {readPurchaseDeferral,readPurchaseWatch} from './_purchase-deferral.mjs';
import {watchAllowsSales} from './_purchase-deferral-policy.mjs';
import {getEvent} from './_events.mjs';
import {rawEnv} from './_env.mjs';
import {currentTicketOffer} from './_payments.mjs';
import {writeAudit} from './_audit.mjs';
const EVENT='aureva-2026';
const fail=code=>{throw Error(code);};
async function incumbent(read,fetcher=fetch){
  const site=await read('/sites/'+SITE_ID);
  const id=site?.published_deploy?.id;
  if(site?.id!==SITE_ID||!validDeploy(id))fail('INCUMBENT_ID_UNAVAILABLE');
  const d=await read('/deploys/'+id);
  if(d.id!==id||d.site_id!==SITE_ID||d.context!=='production'||d.branch!=='main'||d.state!=='ready'||d.locked!==true||!validSha(d.commit_ref))fail('INCUMBENT_NOT_PINNED');
  const response=await fetcher(CANONICAL+'/api/events?eventId='+EVENT,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok||(await response.json())?.event?.ticketSalesOpen!==true)fail('INCUMBENT_NOT_VERIFIED_OPEN');
  const pricing=await fetcher(CANONICAL+'/api/public/pricing?event=aureva',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
  const offer=pricing.ok?await pricing.json():null;
  if(offer?.salesOpen!==true||offer.event?.eventId!==EVENT||offer.event.ticketSalesOpen!==true||
     offer.currency!=='usd'||offer.current?.phase!==1||offer.current.priceCents!==5500)fail('FIRST_LIGHT_NOT_VERIFIED');
  return {deployId:id,sha:d.commit_ref};
}
export function orderReportPermitted(report,auth,approval,watch,now=Date.now()){
  if(!report?.auditReady||!report.inventory?.ready||report.inventory.capacity!==200||report.counts?.activeSandboxAdmissions!==0||report.sourceFailures?.length)return false;
  if(report.ready===true&&report.orderVerified===true&&report.operationalEvidence===true&&report.findingCount===0)return true;
  // A real customer's verified watch is retained, not treated as an exact
  // paid physical-device rehearsal. The original owner deferral remains bound
  // to its original opening operation and original deadline.
  return Boolean(auth?.purchaseDeferralId&&watch&&watchAllowsSales(auth,approval,watch,now)&&report.findingCount===1&&report.findings?.length===1&&report.findings[0].code==='CONTROLLED_LIVE_ORDER_NOT_VERIFIED');
}
export async function collectReleasePreflight(){
  const i=runtimeIdentity();
  if(i?.published!==false)fail('UNPUBLISHED_PRODUCTION_CANDIDATE_REQUIRED');
  const read=netlifyReader(rawEnv('WILDONES_NETLIFY_RELEASE_READ_TOKEN'));
  const prior=await incumbent(read);
  if(prior.deployId===i.deployId||prior.sha===i.sha)fail('CANDIDATE_NOT_DISTINCT');
  const exact=await findCandidate(read,i.sha);
  if(exact.published_at||exact.id!==i.deployId||(await verifyTarget(fetch,exact)).published!==false)fail('CANDIDATE_IDENTITY_CHANGED');
  const diffResponse=await fetch('https://api.github.com/repos/AstroTat808/enterwildones/compare/'+prior.sha+'...'+i.sha,{headers:{Accept:'application/vnd.github+json','User-Agent':'enterwildones-release-preflight'},redirect:'error',signal:AbortSignal.timeout(10000)});
  const reviewedTree=prior.sha===INITIAL_RELEASE_BASE?rawEnv('RELEASE_164_REVIEWED_TREE'):'';
  if(prior.sha===INITIAL_RELEASE_BASE&&!validSha(reviewedTree))fail('BOOTSTRAP_INDEPENDENT_TREE_REVIEW_REQUIRED');
  if(!diffResponse.ok)fail('CHANGESET_COMPATIBILITY_NOT_QUALIFIED');
  const comparison=await diffResponse.json();
  const proof={incumbentSha:prior.sha,deployId:prior.deployId,candidateSha:i.sha,candidateDeployId:i.deployId,reviewedTree};
  const ordinary=compatibilityAllowed(comparison,prior.sha,proof);
  const adminReviewDigest=ordinary?null:qualifyAdminTransition(comparison,{...proof,rawReview:await readAdminReview(i.sha)});
  if(!ordinary&&!adminReviewDigest)fail('CHANGESET_COMPATIBILITY_NOT_QUALIFIED');
  const auth=await salesAuthorization();
  if(!auth?.open||auth.eventId!==EVENT||auth.releaseVerified!==true)fail('LIVE_AUTHORIZATION_MISSING');
  if(prior.sha!==auth.buildSha){
    const previous=await verifiedGrant({deployId:prior.deployId});
    if(previous?.candidate?.sha!==prior.sha||previous?.anchor?.digest!==anchorDigest(auth))fail('INCUMBENT_GRANT_UNVERIFIED');
  }
  const [certificate,requested,verified,release,gate,report,approval,watch,serving]=await Promise.all([
    readLaunchHistoryRecord('commissioning_certificate',auth.certificateId),
    readLaunchHistoryRecord('sales_open_requested',auth.operationId),
    readLaunchHistoryRecord('sales_open_verified',auth.operationId),
    deployedReleaseCertification({deployId:i.deployId}),
    runtimeSalesGates(auth,getEvent(EVENT)),commissioningReport(getEvent(EVENT)),
    readPurchaseDeferral({sha:auth.buildSha}),readPurchaseWatch(auth),
    certification(githubRead,prior.sha)
  ]);
  if(serving?.ready!==true||serving.sha!==prior.sha||serving.event!=='push')fail('LIVE_CERTIFICATION_UNVERIFIED');
  verifiedLaunchReport({authorization:auth,certificate,requested,verified,runtimeOpen:true});
  if(release?.ready!==true||release.sha!==i.sha||release.deployId!==i.deployId)fail('EXACT_CANDIDATE_RELEASE_CERTIFICATION_PENDING');
  if(gate.ticketSalesOpen!==true||currentTicketOffer(EVENT)?.priceCents!==5500)fail('CANDIDATE_RUNTIME_OR_FIRST_LIGHT_GATE_BLOCKED');
  if(!orderReportPermitted(report,auth,approval,watch))fail('CANDIDATE_ORDER_INVENTORY_OR_RECONCILIATION_BLOCKED');
  const configDigest=runtimeConfigFingerprint();
  if(!configDigest)fail('CANDIDATE_CONFIGURATION_DIGEST_UNAVAILABLE');
  // Recheck external and shared-store state after gathering evidence.
  const [again,main]=await Promise.all([incumbent(read),githubRead('git/ref/heads/main')]);
  if(main?.object?.sha!==i.sha)fail('CANDIDATE_NOT_CURRENT_MAIN');
  if(again.sha!==prior.sha||again.deployId!==prior.deployId||anchorDigest(await salesAuthorization())!==anchorDigest(auth)||runtimeConfigFingerprint()!==configDigest)fail('INCUMBENT_OR_CONFIG_CHANGED');
  if(reviewedTree&&rawEnv('RELEASE_164_REVIEWED_TREE')!==reviewedTree)fail('BOOTSTRAP_REVIEW_CHANGED');
  if(adminReviewDigest&&qualifyAdminTransition(comparison,{...proof,rawReview:await readAdminReview(i.sha)})!==adminReviewDigest)fail('ADMIN_TRANSITION_REVIEW_CHANGED');
  return {i,auth,prior,release,configDigest,report,watch,reviewedTree,adminReviewDigest};
}
export async function authorizePreparedRelease(input){
  const current=runtimeIdentity();
  if(!current||input!==confirmation(current))fail('EXACT_OWNER_CONFIRMATION_REQUIRED');
  const p=await collectReleasePreflight();
  if(input!==confirmation(p.i)||p.i.deployId!==current.deployId)fail('CANDIDATE_IDENTITY_CHANGED');
  const now=Date.now();
  const grant={schema:1,eventId:EVENT,candidate:{sha:p.i.sha,deployId:p.i.deployId,configDigest:p.configDigest},incumbent:p.prior,reviewedTree:p.reviewedTree||null,...(p.adminReviewDigest?{adminReviewDigest:p.adminReviewDigest}:{}),certificationDigest:digest(p.release),anchor:{operationId:p.auth.operationId,buildSha:p.auth.buildSha,digest:anchorDigest(p.auth)},scope:p.auth.salesScope||'full',campaignAuthorizationInherited:false,certificateDigest:p.auth.certificateDigest,releaseEvidenceDigest:digest({release:p.release,reportGeneratedAt:p.report.generatedAt,inventory:p.report.inventory,watchStatus:p.watch?.status||null}),ownerConfirmation:input,grantedAt:new Date(now).toISOString(),publishBy:new Date(now+GRANT_WINDOW_MS).toISOString()};
  if(p.adminReviewDigest&&!adminReviewMatchesGrant(await readAdminReview(p.i.sha),grant,Date.now()))fail('ADMIN_TRANSITION_REVIEW_CHANGED_OR_EXPIRING');
  await writeAudit({eventId:EVENT,action:'release.handoff_requested',actor:'admin',targetType:'deploy',targetId:p.i.deployId,detail:{sha:p.i.sha,incumbent:p.prior.deployId,anchor:p.auth.operationId,grantDigest:digest(grant)},strict:true});
  const saved=await prepareGrant(grant,p.auth,p.i);
  const lease=await currentPreparationLease(p.auth);
  if(!canOpenDeployment(p,saved,lease))fail('REFRESH_EXACT_GRANT_AND_LEASE');
  return saved;
}

// Read the archived grant and active lease after rechecking all live evidence.
// No redirect target, deploy ID or approval state is accepted from a browser.
export async function preparedForReview(p){
  const [grant,lease]=await Promise.all([verifiedGrant(p.i),currentPreparationLease(p.auth)]);
  if(!grant)return null;
  if(!canOpenDeployment(p,grant,lease))fail('REFRESH_EXACT_GRANT_AND_LEASE');
  return grant;
}
export async function reviewPreparedDeployment(expectedDigest){
  const p=await collectReleasePreflight();
  const grant=await preparedForReview(p);
  if(!grant||digest(grant)!==expectedDigest)fail('REFRESH_EXACT_GRANT_AND_LEASE');
  return p.i;
}
