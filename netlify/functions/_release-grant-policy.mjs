import {createHash,createHmac} from 'node:crypto';
import {SITE_ID,validSha,validDeploy} from './_release-target.mjs';
const digestRE=/^[a-f0-9]{64}$/;
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
export const anchorDigest=auth=>digest(stable(auth));
export const configFingerprint=(values,key)=>key?createHmac('sha256',key).update(JSON.stringify(stable(values))).digest('hex'):null;
export const GRANT_WINDOW_MS=5*60*1000;
export const confirmation=i=>'AUTHORIZE RELEASE '+i.sha+' '+i.deployId;
export function grantMatches(grant,{auth,i,config,now=Date.now(),activation=null}={}){
  if(!auth||!i||i.siteId!==SITE_ID||i.context!=='production'||!validSha(i.sha)||!validDeploy(i.deployId)||auth.open!==true||auth.eventId!=='aureva-2026'||auth.releaseVerified!==true||!validSha(auth.buildSha)||i.sha===auth.buildSha)return false;
  if(grant?.schema!==1||grant.eventId!==auth.eventId||grant.ownerConfirmation!==confirmation(i)||grant.candidate?.sha!==i.sha||grant.candidate.deployId!==i.deployId||!digestRE.test(config||'')||grant.candidate.configDigest!==config||grant.anchor?.digest!==anchorDigest(auth)||grant.anchor.operationId!==auth.operationId||grant.anchor.buildSha!==auth.buildSha||grant.scope!==(auth.salesScope||'full')||grant.campaignAuthorizationInherited!==false||!digestRE.test(grant.releaseEvidenceDigest||'')||!digestRE.test(grant.certificateDigest||'')||grant.certificateDigest!==auth.certificateDigest)return false;
  if(grant.adminReviewDigest!==undefined&&(typeof grant.adminReviewDigest!=='string'||!digestRE.test(grant.adminReviewDigest)||grant.incumbent?.sha===INITIAL_RELEASE_BASE))return false;
  if(grant.incumbent?.sha===INITIAL_RELEASE_BASE&&
     (grant.incumbent.deployId!==INITIAL_DEPLOY||typeof grant.reviewedTree!=='string'||!validSha(grant.reviewedTree)))return false;
  const at=Date.parse(grant.grantedAt),until=Date.parse(grant.publishBy);
  if(!Number.isFinite(at)||!Number.isFinite(until)||at>now||until<=at||until-at>GRANT_WINDOW_MS)return false;
  if(activation){
    const when=Date.parse(activation.activatedAt);
    return i.published===true&&activation.grantDigest===digest(grant)&&activation.anchorDigest===anchorDigest(auth)&&Number.isFinite(when)&&when>=at&&when<=until&&when<=now;
  }
  return now<=until;
}
// An unpublished candidate can never exercise the grant, even with exact evidence.
export function canActivate(i,grant,observation){
  return i?.published===true&&grantMatches(grant,{...observation,i});
}
// Conservative first version: presentation/configuration-neutral changes
// only. New checkout, payment, schema or workflow changes require separate
// compatibility qualification. The reviewed bootstrap adapter itself is allowed
// only against the known legacy production anchor.
const BOOTSTRAP_SHA='dd487ca14bcb0e1cbe66121efa7acb802e4329bb';
const bootstrapFiles=new Set([
 'netlify/functions/_sales-control.mjs','netlify/functions/_purchase-deferral.mjs','netlify/functions/_sales-exception.mjs','netlify/functions/aureva-first-order-watch.mjs',
 'netlify/functions/create-checkout.mjs','netlify/functions/create-addon-checkout.mjs','netlify/functions/stripe-webhook.mjs',
 'netlify/functions/_release-target.mjs','netlify/functions/_release-grant-policy.mjs','netlify/functions/_release-grant.mjs','netlify/functions/_release-preflight.mjs','netlify/functions/admin-release-handoff.mjs','netlify/functions/release-identity.mjs','netlify/edge-functions/release-candidate-isolation.ts',
 '.github/workflows/production-visual-qa.yml','scripts/resolve-release-target.mjs','scripts/audit_logo_integrity.py','package.json','scripts/validate-production-commissioning.mjs','netlify/functions/admin-community-launch.mjs','netlify/functions/_admin-navigation.mjs','netlify/functions/admin-deployments.mjs','netlify/functions/_deployment-center.mjs','site/assets/js/admin-deployments.js','scripts/validate-admin-navigation.mjs','scripts/rehearse-vip-upgrades.mjs','scripts/rehearse-aureva-email-journey.mjs','scripts/validate-branded-invites.mjs','scripts/validate-launch-history.mjs'
]);
const presentationFiles=new Set([
 'netlify/functions/_mail-templates.mjs','netlify/functions/_community-sales-status.mjs','netlify/functions/admin-community.mjs','netlify/functions/admin-launch-history.mjs',
 'netlify/functions/_aureva-invitation.mjs','site/assets/js/admin-community.js',
 'site/apply.html','site/invite.html','site/passport-check-email.html','site/ticket-addons.html'
]);
// One-time #164 transition. The shape pin covers sorted [path, status] pairs.
// A separate, operator-controlled pin covers the WHOLE reviewed Git tree,
// including the policy, workflows, file modes and all payment code.
export const INITIAL_RELEASE_BASE='677655901d0d2f09d6a2db72dbe0f6239b1b294b';
const INITIAL_DEPLOY='6b292d3044752f9431586fc0';
const INITIAL_SCOPE='5e17720f5b4243f5a9a825890c676042c3401e2b7f2bc630889955ee3538f036';
export function reviewedBootstrap(comparison,{incumbentSha,deployId,candidateSha,reviewedTree}={}){
  if(incumbentSha!==INITIAL_RELEASE_BASE||deployId!==INITIAL_DEPLOY||
     typeof reviewedTree!=='string'||!validSha(reviewedTree)||typeof candidateSha!=='string'||
     !validSha(candidateSha)||candidateSha===incumbentSha)return false;
  const commits=comparison?.commits,files=comparison?.files;
  if(comparison?.status!=='ahead'||comparison.base_commit?.sha!==incumbentSha||
     comparison.merge_base_commit?.sha!==incumbentSha||comparison.behind_by!==0||
     !Array.isArray(commits)||!commits.length||commits.length!==comparison.total_commits||
     comparison.ahead_by!==commits.length||commits.at(-1)?.sha!==candidateSha||
     commits.at(-1)?.commit?.tree?.sha!==reviewedTree||!Array.isArray(files)||files.length!==60)return false;
  if(files.some(f=>typeof f?.filename!=='string'||typeof f.sha!=='string'||!validSha(f.sha)||
      !['added','modified'].includes(f.status)||f.previous_filename))return false;
  const scope=files.map(f=>[f.filename,f.status]).sort(([a],[b])=>a<b?-1:a>b?1:0);
  return digest(scope)===INITIAL_SCOPE;
}
export function compatibilityAllowed(comparison,incumbentSha,proof={}){
  if(incumbentSha===INITIAL_RELEASE_BASE)return reviewedBootstrap(comparison,{...proof,incumbentSha});
  if(!validSha(incumbentSha)||comparison?.status!=='ahead'||comparison.merge_base_commit?.sha!==incumbentSha||!Array.isArray(comparison.files)||comparison.files.length===0||comparison.files.length>=300)return false;
  return comparison.files.every(f=>['added','modified'].includes(f.status)&&typeof f.filename==='string'&&(
    presentationFiles.has(f.filename)||/^site\/assets\/images\/realms\/(aureva|halora|sunveil|nocturne)-email\.png$/.test(f.filename)||/^docs\/[a-z0-9_-]+\.md$/.test(f.filename)||
    /^scripts\/test-[a-z0-9_-]+\.mjs$/.test(f.filename)||f.filename==='scripts/release-handoff-policy.mjs'||
    incumbentSha===BOOTSTRAP_SHA&&bootstrapFiles.has(f.filename)));
}


// Separate, operator-controlled exact-tree review, not a wildcard allowlist.
// The first policy upgrade is constrained to the independently reviewed
// #189 incumbent and the exact policy-only file set. Later transitions may
// contain only the named read-only Deployment Center modules and their tests.
const ADMIN_POLICY_BASE='c19753f61d115f7bf1b752e4710387d533bc33cf';
const ADMIN_POLICY_DEPLOY='6b34e6fc336c936db8f50562';
const adminPolicyBootstrapFiles=new Set([
 'netlify/functions/_release-grant-policy.mjs','netlify/functions/_release-preflight.mjs',
 'netlify/functions/_release-grant.mjs','netlify/functions/_deployment-center.mjs',
 'scripts/test-release-runtime-infrastructure.mjs',
 'docs/admin-release-continuity.md'
]);
const adminReadOnlyFiles=new Set([
 'netlify/functions/_deployment-center.mjs','netlify/functions/admin-deployments.mjs',
 'netlify/functions/_release-recovery.mjs','site/assets/js/admin-deployments.js',
 'scripts/test-deployment-center.mjs','scripts/test-release-recovery.mjs'
]);
const REVIEW_PREFIX='WILDONES_ADMIN_RELEASE_REVIEW_V1\n';
// GitHub account ID is stable across login renames. The repository is public.
const REVIEW_OWNER_ID=229397066;
const REVIEW_FIELDS=['schema','kind','incumbentSha','incumbentDeployId','candidateSha','candidateDeployId','candidateTree',
 'scopeDigest','reviewedAt','expiresAt'].sort();
function parseAdminReview(comment,now){
  try{
    if(!comment||!Number.isSafeInteger(comment.id)||comment.id<=0||
       comment.user?.id!==REVIEW_OWNER_ID||comment.user?.type!=='User'||comment.author_association!=='OWNER'||
       comment.path!=null||comment.position!=null||typeof comment.body!=='string'||
       !comment.body.startsWith(REVIEW_PREFIX)||comment.body.length>2048||!Number.isFinite(now))return null;
    const posted=Date.parse(comment.created_at);
    if(!Number.isFinite(posted)||posted>now||comment.created_at!==comment.updated_at)return null;
    const r=JSON.parse(comment.body.slice(REVIEW_PREFIX.length));
    if(!r||JSON.stringify(Object.keys(r).sort())!==JSON.stringify(REVIEW_FIELDS)||r.schema!==1||
       !['policy-bootstrap','admin-read-only'].includes(r.kind)||
       typeof r.incumbentSha!=='string'||typeof r.incumbentDeployId!=='string'||typeof r.candidateSha!=='string'||
       typeof r.candidateDeployId!=='string'||typeof r.candidateTree!=='string'||typeof r.scopeDigest!=='string'||
       typeof r.reviewedAt!=='string'||typeof r.expiresAt!=='string'||
       !validSha(r.incumbentSha)||!validDeploy(r.incumbentDeployId)||!validSha(r.candidateSha)||
       r.candidateSha===r.incumbentSha||comment.commit_id!==r.candidateSha||!validDeploy(r.candidateDeployId)||
       r.candidateDeployId===r.incumbentDeployId||!validSha(r.candidateTree)||!digestRE.test(r.scopeDigest))return null;
    const at=Date.parse(r.reviewedAt),until=Date.parse(r.expiresAt);
    if(!Number.isFinite(at)||!Number.isFinite(until)||at>now||now>=until||
       new Date(at).toISOString()!==r.reviewedAt||new Date(until).toISOString()!==r.expiresAt||
       until-at>24*60*60*1000||until<=at||at>posted+999||posted-at>5*60*1000||posted>=until)return null;
    if(r.kind==='policy-bootstrap'&&(r.incumbentSha!==ADMIN_POLICY_BASE||r.incumbentDeployId!==ADMIN_POLICY_DEPLOY))return null;
    if(r.kind==='admin-read-only'&&(r.incumbentSha===ADMIN_POLICY_BASE||r.incumbentSha===INITIAL_RELEASE_BASE))return null;
    return {...r,commentId:comment.id};
  }catch{return null;}
}
// Fresh, read-only lookup. A full page is ambiguous, so do not qualify it.
// Only the repository owner's own immutable commit-level review is eligible.
export async function readAdminReview(candidateSha,fetcher=fetch){
  if(!validSha(candidateSha))return null;
  try{
    const response=await fetcher('https://api.github.com/repos/AstroTat808/enterwildones/commits/'+candidateSha+'/comments?per_page=100',{
      method:'GET',headers:{Accept:'application/vnd.github+json','User-Agent':'enterwildones-release-review'},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)
    });
    if(!response.ok||/rel="next"/.test(response.headers.get('link')||''))return null;
    const rows=await response.json();
    if(!Array.isArray(rows)||rows.length>=100)return null;
    const comments=rows.filter(c=>c?.user?.id===REVIEW_OWNER_ID&&typeof c.body==='string'&&c.body.startsWith(REVIEW_PREFIX));
    if(comments.length!==1||comments[0].commit_id!==candidateSha||!parseAdminReview(comments[0],Date.now()))return null;
    return comments[0];
  }catch{return null;}
}
export function adminScopeDigest(files){
  if(!Array.isArray(files)||!files.length||files.length>20)return null;
  const seen=new Set();
  const rows=[];
  for(const f of files){
    if(!f||typeof f.filename!=='string'||typeof f.sha!=='string'||!validSha(f.sha)||!['added','modified'].includes(f.status)||
       f.previous_filename||seen.has(f.filename))return null;
    seen.add(f.filename);rows.push([f.filename,f.status,f.sha]);
  }
  rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  return digest(rows);
}
// The pin must come from the independently controlled runtime review channel;
// neither CI nor the candidate constructs it. A pin is not a release grant.
export function qualifyAdminTransition(comparison,{rawReview,incumbentSha,deployId,candidateSha,candidateDeployId,now=Date.now()}={}){
  const r=parseAdminReview(rawReview,now);
  if(!r||r.incumbentSha!==incumbentSha||r.incumbentDeployId!==deployId||r.candidateSha!==candidateSha||r.candidateDeployId!==candidateDeployId)return null;
  const commits=comparison?.commits,files=comparison?.files;
  if(comparison?.status!=='ahead'||comparison.base_commit?.sha!==incumbentSha||
     comparison.merge_base_commit?.sha!==incumbentSha||comparison.behind_by!==0||
     !Number.isSafeInteger(comparison.total_commits)||!Array.isArray(commits)||!commits.length||
     comparison.total_commits!==commits.length||comparison.ahead_by!==commits.length||
     commits.at(-1)?.sha!==candidateSha||commits.at(-1)?.commit?.tree?.sha!==r.candidateTree||
     adminScopeDigest(files)!==r.scopeDigest)return null;
  const allowed=r.kind==='policy-bootstrap'?adminPolicyBootstrapFiles:adminReadOnlyFiles;
  if(files.some(f=>!allowed.has(f.filename)))return null;
  if(r.kind==='policy-bootstrap'&&(files.length!==allowed.size||files.some(f=>f.status!==(f.filename==='docs/admin-release-continuity.md'?'added':'modified'))))return null;
  // Require a real runtime change, not test-only changes presented as an admin release.
  if(r.kind==='admin-read-only'&&!files.some(f=>f.filename.startsWith('netlify/functions/')||f.filename==='site/assets/js/admin-deployments.js'))return null;
  return digest(stable(r));
}
export function adminReviewMatchesGrant(rawReview,grant,now=Date.now()){
  const r=parseAdminReview(rawReview,now);
  return Boolean(r&&grant?.adminReviewDigest===digest(stable(r))&&
    r.incumbentSha===grant.incumbent?.sha&&r.incumbentDeployId===grant.incumbent?.deployId&&
    r.candidateSha===grant.candidate?.sha&&r.candidateDeployId===grant.candidate?.deployId&&Number.isFinite(Date.parse(grant.publishBy))&&
    Date.parse(grant.publishBy)<=Date.parse(r.expiresAt));
}

// A review link is a navigation aid. It never confers Netlify permissions.
export function canOpenDeployment({i,prior,auth,configDigest,reviewedTree,adminReviewDigest,release},grant,lease,now=Date.now()){
  if(!i||i.published!==false||!prior||!validSha(prior.sha)||!validDeploy(prior.deployId)||
     prior.sha===i.sha||prior.deployId===i.deployId||grant?.incumbent?.sha!==prior.sha||
     grant.incumbent.deployId!==prior.deployId||grant.reviewedTree!==(reviewedTree||null)||(grant.adminReviewDigest??null)!==(adminReviewDigest??null)||
     !grantMatches(grant,{auth,i,config:configDigest,now})||Date.parse(grant.publishBy)<=now)return false;
  return Boolean(release?.ready===true&&release.sha===i.sha&&release.deployId===i.deployId&&
    grant.certificationDigest===digest(release)&&lease?.deployId===i.deployId&&
    lease.grantDigest===digest(grant)&&lease.anchorDigest===anchorDigest(auth)&&lease.publishBy===grant.publishBy);
}
