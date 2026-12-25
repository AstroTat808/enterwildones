import {activeReleaseGrant} from './_release-grant.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {blobStore} from './_blob-store.mjs';
import {appendLaunchHistory} from './_launch-history.mjs';
import {archiveEvidence,verifyEvidence} from './_worm-archive.mjs';
import {writeAudit} from './_audit.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
import {eligibleForDeferral,currentApproval,MAX_DEFERRAL_MS,validApproval} from './_purchase-deferral-policy.mjs';
const EVENT='aureva-2026',STORE='wildones-purchase-deferral',key=EVENT+'/approval';
const production=()=>globalThis.Netlify?.context?.deploy?.context==='production'&&/^[a-f0-9]{40}$/.test(PUBLISHED_BUILD_SHA);
const db=()=>blobStore(STORE);
const scope=id=>'purchase-deferral/'+EVENT+'/'+id;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function readPurchaseDeferral({sha=PUBLISHED_BUILD_SHA}={}){
  if(!production())return null;
  const record=await db().get(key,{type:'json',consistency:'strong'});
  if(!record)return null;
  const {archiveDigest,...approval}=record;
  if(!validApproval(approval,sha)||archiveDigest!==digest(approval)||!await verifyEvidence(scope(approval.id),archiveDigest))return null;
  return approval;
}
export async function approvePurchaseDeferral({event,report,release}){
  if(!production()||event?.eventId!==EVENT||event.ticketSalesOpen||release?.ready!==true||release.sha!==PUBLISHED_BUILD_SHA||!eligibleForDeferral(report))throw Error('Deferral preconditions not met.');
  const old=await db().getWithMetadata(key,{type:'json',consistency:'strong'});
  if(old&&!old.etag)throw Error('Approval version unavailable.');
  if(currentApproval(await readPurchaseDeferral(),PUBLISHED_BUILD_SHA))throw Error('A current approval already exists.');
  const now=Date.now(),approval={id:randomUUID(),eventId:EVENT,buildSha:PUBLISHED_BUILD_SHA,policy:'first-real-order-v1',actor:'authenticated_admin',reason:'Owner elects not to perform a dedicated paid rehearsal.',approvedAt:new Date(now).toISOString(),expiresAt:new Date(Math.min(now+MAX_DEFERRAL_MS,Date.parse(event.startsAt))).toISOString()};
  if(!currentApproval(approval,PUBLISHED_BUILD_SHA,now))throw Error('Launch window expired.');
  const receipt=await archiveEvidence(scope(approval.id),approval);
  if(receipt.digest!==digest(approval)||!await verifyEvidence(scope(approval.id),receipt.digest))throw Error('Approval archive unavailable.');
  await appendLaunchHistory('purchase_deferral_approved',approval,{id:approval.id,archive:true});
  await writeAudit({eventId:EVENT,action:'commissioning.purchase_deferral_approved',actor:'admin',targetType:'event',targetId:EVENT,detail:{id:approval.id,buildSha:approval.buildSha,expiresAt:approval.expiresAt},strict:true});
  const result=await db().setJSON(key,{...approval,archiveDigest:receipt.digest},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});
  if(result?.modified!==true||(await readPurchaseDeferral())?.id!==approval.id)throw Error('Approval not verified.');
  return approval;
}
const watchKey=auth=>EVENT+'/watch/'+auth.operationId;
export async function readPurchaseWatch(auth){
  if(!production()||!auth?.purchaseDeferralId)return null;
  if(!/^[a-f0-9-]{36}$/.test(auth.operationId||''))throw Error('Invalid authorization ID.');
  const state=await db().get(watchKey(auth),{type:'json',consistency:'strong'});
  if(!state)return null;
  if(state.status==='verified'){
    const {evidenceDigest,...body}=state;
    if(evidenceDigest!==digest(body)||!await verifyEvidence(scope(auth.operationId),evidenceDigest))throw Error('First-order evidence archive not verified.');
  }
  return state;
}
export async function recordPurchaseWatch(auth,result){
  if(!production()||auth?.open!==true||(auth.buildSha!==PUBLISHED_BUILD_SHA&&!await activeReleaseGrant(auth))||!auth.purchaseDeferralId)throw Error('Current deferral authorization required.');
  const key=watchKey(auth),prior=await db().getWithMetadata(key,{type:'json',consistency:'strong'});
  if(prior&&(!prior.etag||prior.data?.authorizationId!==auth.operationId))throw Error('Watch state conflict.');
  if(prior?.data?.status==='verified'||prior?.data?.status==='blocked')return prior.data;
  if(!['awaiting_first_order','verified','blocked'].includes(result.status))throw Error('Unknown watch result.');
  const body={authorizationId:auth.operationId,deferralId:auth.purchaseDeferralId,buildSha:auth.buildSha,status:result.status,checkedAt:new Date().toISOString(),code:result.code||null,ticketId:result.ticketId||null,amountCents:result.amountCents??null,selectedAddons:result.selectedAddons||[]};
  let next=body;
  if(result.status==='verified'){
    const receipt=await archiveEvidence(scope(auth.operationId),body);
    if(receipt.digest!==digest(body)||!await verifyEvidence(scope(auth.operationId),receipt.digest))throw Error('Order evidence archive unavailable.');
    next={...body,evidenceDigest:receipt.digest};
  }
  if(result.status!=='awaiting_first_order')await appendLaunchHistory(result.status==='verified'?'purchase_deferral_verified':'purchase_deferral_blocked',next,{id:auth.operationId,archive:true});
  const saved=await db().setJSON(key,next,prior?{onlyIfMatch:prior.etag}:{onlyIfNew:true});
  if(saved?.modified!==true)throw Error('Watch changed concurrently.');
  return next;
}
