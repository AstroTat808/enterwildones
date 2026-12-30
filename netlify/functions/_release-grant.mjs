import {rawEnv} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {archiveEvidence,verifyEvidence} from './_worm-archive.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
import {identity} from './_release-target.mjs';
import {anchorDigest,configFingerprint,digest,grantMatches,canActivate,readAdminReview,adminReviewMatchesGrant,INITIAL_RELEASE_BASE} from './_release-grant-policy.mjs';
const STORE='wildones-release-handoffs',AUTH='wildones-sales-authorization',KEY='aureva-2026/first-light';
const store=()=>blobStore(STORE);
const authNow=()=>blobStore(AUTH).get(KEY,{type:'json',consistency:'strong'});
const get=(s,k)=>s.get(k,{type:'json',consistency:'strong'});
const scope=i=>'release-handoff/'+i.deployId;
export const runtimeIdentity=()=>identity(globalThis.Netlify?.context,PUBLISHED_BUILD_SHA);
export function runtimeConfigFingerprint(){
  // Never return configuration values. HMAC binds the grant to runtime settings
  // and excludes only the independent provider credential and deploy metadata.
  const fromProvider=globalThis.Netlify?.env?.toObject?.();
  const names=[...new Set([...Object.keys(process.env),...Object.keys(fromProvider||{})])].filter(k=>/^(WILDONES_|STRIPE_|RESEND_|DATABASE_URL$)/.test(k)&&k!=='WILDONES_NETLIFY_RELEASE_READ_TOKEN').sort();
  return configFingerprint(Object.fromEntries(names.map(k=>[k,rawEnv(k)])),rawEnv('WILDONES_ADMIN_SESSION_SECRET'));
}
export async function verifiedGrant(i){
  if(!i)return null;
  const record=await get(store(),'grant/'+i.deployId);
  if(!record)return null;
  const {archiveDigest,...grant}=record;
  if(archiveDigest!==digest(grant)||!await verifyEvidence(scope(i),archiveDigest))return null;
  return grant;
}
export async function prepareGrant(grant,auth,i){
  if(i?.published!==false||!grantMatches(grant,{auth,i,config:runtimeConfigFingerprint()}))throw Error('CANDIDATE_GRANT_INVALID');
  if(grant.incumbent?.sha===INITIAL_RELEASE_BASE&&grant.reviewedTree!==rawEnv('RELEASE_164_REVIEWED_TREE'))throw Error('BOOTSTRAP_REVIEW_CHANGED');
  if(grant.adminReviewDigest&&!adminReviewMatchesGrant(await readAdminReview(i.sha),grant))throw Error('ADMIN_TRANSITION_REVIEW_CHANGED');
  const current=await authNow();
  if(anchorDigest(current)!==anchorDigest(auth))throw Error('LIVE_AUTHORIZATION_CHANGED');
  const receipt=await archiveEvidence(scope(i),grant);
  if(receipt.digest!==digest(grant)||!await verifyEvidence(scope(i),receipt.digest))throw Error('GRANT_ARCHIVE_NOT_VERIFIED');
  if(anchorDigest(await authNow())!==anchorDigest(auth))throw Error('LIVE_AUTHORIZATION_CHANGED');
  // Serialize grant preparation across different candidate deploys for the
  // same opening operation. Never acquire a production/provider publishing lock.
  const s=store(),leaseKey='lease/'+auth.operationId;
  const prior=await s.getWithMetadata(leaseKey,{type:'json',consistency:'strong'});
  if(prior&&(!prior.etag||!Number.isFinite(Date.parse(prior.data?.publishBy))||Date.parse(prior.data.publishBy)>=Date.now()))throw Error('ANOTHER_RELEASE_GRANT_WINDOW_ACTIVE');
  const lease={deployId:i.deployId,anchorDigest:anchorDigest(auth),grantDigest:digest(grant),publishBy:grant.publishBy};
  const acquired=await s.setJSON(leaseKey,lease,prior?{onlyIfMatch:prior.etag}:{onlyIfNew:true});
  if(acquired?.modified!==true)throw Error('RELEASE_PREPARATION_LEASE_CONFLICT');
  const saved=await s.setJSON('grant/'+i.deployId,{...grant,archiveDigest:receipt.digest},{onlyIfNew:true});
  if(saved?.modified!==true)throw Error('GRANT_ALREADY_EXISTS_USE_NEW_CANDIDATE');
  const actual=await verifiedGrant(i);
  if(digest(actual)!==digest(grant)||anchorDigest(await authNow())!==anchorDigest(auth))throw Error('GRANT_READBACK_OR_AUTHORIZATION_CHANGED');
  return actual;
}
export async function activeReleaseGrant(auth){
  try{
    const i=runtimeIdentity();
    if(i?.published!==true)return false;
    const grant=await verifiedGrant(i);
    const s=store(),key='activation/'+i.deployId;
    let activation=await get(s,key);
    const config=runtimeConfigFingerprint();
    if(!canActivate(i,grant,{auth,config,activation}))return false;
    if(anchorDigest(await authNow())!==anchorDigest(auth))return false;
    if(!activation){
      // Review is required until first activation. Later retirement of the
      // one-time pin must never close sales on an already activated release.
      if(grant.incumbent?.sha===INITIAL_RELEASE_BASE&&grant.reviewedTree!==rawEnv('RELEASE_164_REVIEWED_TREE'))return false;
      if(grant.adminReviewDigest&&!adminReviewMatchesGrant(await readAdminReview(i.sha),grant))return false;
      const lease=await get(s,'lease/'+auth.operationId);
      if(lease?.deployId!==i.deployId||lease.grantDigest!==digest(grant)||lease.anchorDigest!==anchorDigest(auth)||Date.parse(lease.publishBy)<Date.now())return false;
      const marker={grantDigest:digest(grant),anchorDigest:anchorDigest(auth),activatedAt:new Date().toISOString()};
      if(!canActivate(i,grant,{auth,config,activation:marker}))return false;
      await s.setJSON(key,marker,{onlyIfNew:true});
      activation=await get(s,key);
    }
    return Boolean(activation&&canActivate(i,grant,{auth,config,activation})&&anchorDigest(await authNow())===anchorDigest(auth));
  }catch{return false;}
}

export async function currentPreparationLease(auth){
  if(!auth?.operationId||anchorDigest(await authNow())!==anchorDigest(auth))throw Error('LIVE_AUTHORIZATION_CHANGED');
  return get(store(),'lease/'+auth.operationId);
}
