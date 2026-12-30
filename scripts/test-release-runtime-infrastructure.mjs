import test from 'node:test';
import assert from 'node:assert/strict';
import {identity,selectCandidate,netlifyReader,findCandidate,verifyTarget,permalink,SITE_ID} from '../netlify/functions/_release-target.mjs';
import {anchorDigest,configFingerprint,digest,grantMatches,canActivate,confirmation,compatibilityAllowed} from '../netlify/functions/_release-grant-policy.mjs';
import {readFileSync} from 'node:fs';
const original='dd487ca14bcb0e1cbe66121efa7acb802e4329bb',sha='a'.repeat(40),deployId='2'.repeat(24);
const auth={eventId:'aureva-2026',open:true,buildSha:original,operationId:'operation',certificateDigest:'c'.repeat(64),releaseVerified:true,salesScope:'sales-only',purchaseDeferralId:'original-deferral'};
const i={siteId:SITE_ID,deployId,sha,context:'production',published:false};
const now=Date.parse('2026-12-21T05:00:00Z'),config=configFingerprint({A:'secret',B:'same'},'key');
const grant={schema:1,eventId:auth.eventId,candidate:{sha,deployId,configDigest:config},anchor:{digest:anchorDigest(auth),buildSha:original,operationId:auth.operationId},ownerConfirmation:confirmation(i),scope:'sales-only',certificateDigest:auth.certificateDigest,releaseEvidenceDigest:'d'.repeat(64),campaignAuthorizationInherited:false,grantedAt:new Date(now).toISOString(),publishBy:new Date(now+300000).toISOString()};
const observation={auth,i,config,now};
const row={id:deployId,site_id:SITE_ID,branch:'main',context:'production',state:'ready',commit_ref:sha};
test('exact identity is required; provider published boolean cannot be guessed',()=>{
 assert.deepEqual(identity({site:{id:SITE_ID},deploy:{id:deployId,context:'production',published:false}},sha),i);
 for(const d of [{id:deployId,context:'production'},{id:deployId,context:'deploy-preview',published:false},{id:'bad',context:'production',published:false}])assert.equal(identity({site:{id:SITE_ID},deploy:d},sha),null);
 assert.equal(identity({site:{id:'wrong'},deploy:{id:deployId,context:'production',published:false}},sha),null);
});
test('provider resolver rejects missing, duplicate, wrong context and wrong SHA',()=>{
 assert.equal(selectCandidate([row],sha),row);
 for(const list of [[],[row,row],[{...row,context:'deploy-preview'}],[{...row,commit_ref:original}],[{...row,site_id:'other'}]])assert.throws(()=>selectCandidate(list,sha));
});
test('provider client uses GET only, fixed host, no redirect, and exact permalink',async()=>{
 const read=netlifyReader('test-only',async(url,o)=>{assert.match(url,/^https:\/\/api\.netlify\.com\/api\/v1\/sites\//);assert.equal(o.method,'GET');assert.equal(o.redirect,'error');return Response.json([row]);});
 assert.equal((await findCandidate(read,sha)).id,deployId);
 await assert.rejects(read('/deploys/'+deployId+'/restore'));
 assert.equal((await verifyTarget(async(url,o)=>{assert.equal(url,permalink(deployId)+'/api/release-identity');assert.equal(o.redirect,'error');return Response.json(i);},row)).sha,sha);
 await assert.rejects(verifyTarget(async()=>Response.json({...i,sha:original}),row));
});
test('grant is bound to exact candidate, original operation, original certificate and config',()=>{
 assert.ok(grantMatches(grant,observation));
 for(const patch of [{auth:{...auth,open:false}},{auth:{...auth,operationId:'new'}},{auth:{...auth,purchaseDeferralId:'replacement'}},{i:{...i,deployId:'3'.repeat(24)}},{i:{...i,sha:original}},{config:'e'.repeat(64)},{now:now+300001}])assert.equal(grantMatches(grant,{...observation,...patch}),false);
 for(const patch of [{scope:'full'},{campaignAuthorizationInherited:true},{certificateDigest:'f'.repeat(64)},{ownerConfirmation:'yes'}])assert.equal(grantMatches({...grant,...patch},observation),false);
});
test('published activation can persist beyond cutover window, but no late activation or closed/reopened anchor',()=>{
 assert.equal(canActivate(i,grant,observation),false);
 const published={...i,published:true},activation={grantDigest:digest(grant),anchorDigest:anchorDigest(auth),activatedAt:new Date(now+1000).toISOString()};
 assert.equal(canActivate(published,grant,{...observation,now:now+1001,activation}),true);
 assert.equal(canActivate(published,grant,{...observation,now:now+600000,activation}),true);
 assert.equal(canActivate(published,grant,{...observation,now:now+600000}),false);
 assert.equal(canActivate(published,grant,{...observation,now:now+600000,activation:{...activation,activatedAt:new Date(now+300001).toISOString()}}),false);
 assert.equal(canActivate(published,grant,{...observation,now:now+600000,activation,auth:{...auth,operationId:'new'}}),false);
});
test('secret-preserving config digest is deterministic and changes on drift',()=>{
 assert.equal(config,configFingerprint({B:'same',A:'secret'},'key'));
 assert.notEqual(config,configFingerprint({A:'changed',B:'same'},'key'));
 assert.equal(configFingerprint({},''),null);
});
test('unknown schemas, payments, deletions and unrelated history block handoff',()=>{
 const diff=(file,status='modified')=>({status:'ahead',merge_base_commit:{sha:original},files:[{filename:file,status}]});
 assert.equal(compatibilityAllowed(diff('netlify/functions/_sales-control.mjs'),original),true);
 for(const file of ['migrations/unsafe.sql','netlify/functions/_payments.mjs','netlify.toml','unknown'])assert.equal(compatibilityAllowed(diff(file),original),false);
 assert.equal(compatibilityAllowed(diff('netlify/functions/_sales-control.mjs','removed'),original),false);
 assert.equal(compatibilityAllowed(diff('netlify/functions/_sales-control.mjs'),sha),false);
});
test('source boundaries retain shared anchor and watch, never publish or send',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const grantSource=read('netlify/functions/_release-grant.mjs'),control=read('netlify/functions/_sales-control.mjs'),watch=read('netlify/functions/aureva-first-order-watch.mjs'),preflight=read('netlify/functions/_release-preflight.mjs');
 assert.match(grantSource,/onlyIfNew:true/);
 assert.match(grantSource,/verifyEvidence\(scope\(i\),archiveDigest\)/);
 assert.match(control,/state\.buildSha===PUBLISHED_BUILD_SHA/);
 assert.match(control,/activeReleaseGrant\(state\)/);
 assert.match(watch,/readPurchaseDeferral\(\{sha:auth.buildSha\}\)/);
 assert.match(watch,/recordPurchaseWatch\(auth,result\)/);
 assert.match(preflight,/INCUMBENT_NOT_PINNED/);
 assert.match(preflight,/verifiedLaunchReport/);
 assert.match(preflight,/EXACT_CANDIDATE_RELEASE_CERTIFICATION_PENDING/);
 assert.ok(!/\/restore|\/unlock|\/lock|sendEmail|persistSalesAuthorization\(/.test(preflight));
});

test('provider reader restricts URL and query shape before sending a credential',async()=>{
 const site='/sites/'+SITE_ID, calls=[];
 const read=netlifyReader('synthetic',async (url,o)=>{
   calls.push(url);
   assert.equal(o.cache,'no-store');
   return Response.json(url.endsWith(site)?{id:SITE_ID,published_deploy:{id:deployId}}:row);
 });
 for(const path of ['/sites/another','/deploys/'+deployId,site+'/deploys?branch=dev',site+'/deploys?production=true&branch=main&state=ready&per_page=100&page=11'])
   await assert.rejects(read(path),/INVALID_PROVIDER_PATH/);
 assert.equal(calls.length,0);
 await read(site);
 await assert.rejects(read('/deploys/'+'4'.repeat(24)),/INVALID_PROVIDER_PATH/);
 assert.equal((await read('/deploys/'+deployId)).id,deployId);
 assert.equal(calls.length,2);
 const other=netlifyReader('synthetic',async()=>Response.json([{...row,site_id:'foreign'}]));
 await assert.rejects(findCandidate(other,sha),/PROVIDER_LIST_INVALID/);
 assert.throws(()=>netlifyReader('  '),/TOKEN_MISSING/);
});

// Literal fixture kept independent of the policy digest. '+' added, '~' modified.
const bootstrapPaths=`~.github/workflows/production-visual-qa.yml
+docs/zero-downtime-certification.md
~netlify.toml
+netlify/edge-functions/release-candidate-isolation.ts
~netlify/functions/_admin-navigation.mjs
~netlify/functions/_aureva-invitation.mjs
+netlify/functions/_community-sales-status.mjs
+netlify/functions/_deployment-center.mjs
+netlify/functions/_deployment-safety.mjs
~netlify/functions/_mail-templates.mjs
~netlify/functions/_purchase-deferral.mjs
+netlify/functions/_release-grant-policy.mjs
+netlify/functions/_release-grant.mjs
+netlify/functions/_release-preflight.mjs
+netlify/functions/_release-target.mjs
~netlify/functions/_sales-control.mjs
~netlify/functions/_sales-exception.mjs
~netlify/functions/admin-community-launch.mjs
~netlify/functions/admin-community.mjs
+netlify/functions/admin-deployments.mjs
~netlify/functions/admin-launch-history.mjs
+netlify/functions/admin-release-handoff.mjs
~netlify/functions/aureva-first-order-watch.mjs
~netlify/functions/create-addon-checkout.mjs
~netlify/functions/create-checkout.mjs
+netlify/functions/release-identity.mjs
~netlify/functions/stripe-webhook.mjs
~package.json
+qualification/netlify-release-metadata/README.md
+qualification/netlify-release-metadata/extension.yaml
+qualification/netlify-release-metadata/src/endpoints/release-metadata.ts
+qualification/netlify-release-metadata/src/index.ts
+qualification/netlify-release-metadata/src/metadata.mjs
+qualification/netlify-release-metadata/test/metadata.test.mjs
~scripts/audit_logo_integrity.py
+scripts/production-publication-guard.mjs
~scripts/rehearse-aureva-email-journey.mjs
~scripts/rehearse-vip-upgrades.mjs
+scripts/release-handoff-policy.mjs
+scripts/resolve-release-target.mjs
~scripts/test-aureva-invitation.mjs
+scripts/test-community-sales-status.mjs
+scripts/test-deployment-center.mjs
+scripts/test-deployment-safety.mjs
~scripts/test-luxury-mail.mjs
+scripts/test-production-publication-guard.mjs
+scripts/test-release-handoff-policy.mjs
+scripts/test-release-runtime-infrastructure.mjs
~scripts/validate-branded-invites.mjs
~scripts/validate-home-access.mjs
~scripts/validate-launch-history.mjs
~site/assets/css/home-regression-fixes.css
~site/assets/css/home.css
+site/assets/images/realms/aureva-email.png
+site/assets/images/realms/halora-email.png
+site/assets/images/realms/nocturne-email.png
+site/assets/images/realms/sunveil-email.png
~site/assets/js/admin-community.js
+site/assets/js/admin-deployments.js
~site/assets/js/app.js`;
test('only the exact reviewed tree on the pinned live deploy can qualify the #164 transition',()=>{
 const base='677655901d0d2f09d6a2db72dbe0f6239b1b294b',tree='8'.repeat(40);
 const proof={deployId:'6b292d3044752f9431586fc0',candidateSha:sha,reviewedTree:tree};
 const diff={status:'ahead',base_commit:{sha:base},merge_base_commit:{sha:base},
   ahead_by:1,behind_by:0,total_commits:1,commits:[{sha,commit:{tree:{sha:tree}}}],
   files:bootstrapPaths.split('\n').map(line=>({filename:line.slice(1),status:line[0]==='+'?'added':'modified',sha:'1'.repeat(40)}))};
 assert.equal(compatibilityAllowed(diff,base),false);
 assert.equal(compatibilityAllowed(diff,base,proof),true);
 for(const patch of [{deployId},{reviewedTree:''},{reviewedTree:original},{candidateSha:original}]){
   assert.equal(compatibilityAllowed(diff,base,{...proof,...patch}),false);
 }
 for(const patch of [{behind_by:1},{total_commits:2},{merge_base_commit:{sha:original}},
   {commits:[{sha,commit:{tree:{sha:original}}}]},{files:diff.files.slice(1)},
   {files:[...diff.files,diff.files[0]]},{files:[null,...diff.files.slice(1)]}]){
   assert.equal(compatibilityAllowed({...diff,...patch},base,proof),false);
 }
 for(const patch of [{filename:'netlify/functions/_payments.mjs'},{status:'removed'},{status:'added'},{previous_filename:'unexpected'}]){
   const files=[{...diff.files[0],...patch},...diff.files.slice(1)];
   assert.equal(compatibilityAllowed({...diff,files},base,proof),false);
 }
 const initial={...grant,incumbent:{sha:base,deployId:proof.deployId},reviewedTree:tree};
 assert.equal(grantMatches(initial,observation),true);
 assert.equal(grantMatches({...initial,reviewedTree:null},observation),false);
});

import {canOpenDeployment} from '../netlify/functions/_release-grant-policy.mjs';
test('owner review requires matching live deployment, exact archived grant, attestation and active lease',()=>{
 const prior={sha:original,deployId:'9'.repeat(24)};
 const release={ready:true,sha,deployId,qaRunId:7};
 const p={i,prior,auth,configDigest:config,release};
 const prepared={...grant,incumbent:prior,certificationDigest:digest(release),reviewedTree:null};
 const lease={deployId,grantDigest:digest(prepared),anchorDigest:anchorDigest(auth),publishBy:prepared.publishBy};
 assert.equal(canOpenDeployment(p,prepared,lease,now),true);
 for(const change of [{i:{...i,published:true}},{prior:{...prior,sha}},{prior:{...prior,deployId}},
   {auth:{...auth,open:false}},{configDigest:'f'.repeat(64)},{reviewedTree:sha},
   {release:{...release,qaRunId:8}},{release:{...release,ready:false}}]){
   assert.equal(canOpenDeployment({...p,...change},prepared,lease,now),false);
 }
 for(const change of [null,{...lease,deployId:prior.deployId},{...lease,grantDigest:'stale'},{...lease,publishBy:'invalid'}])
   assert.equal(canOpenDeployment(p,prepared,change,now),false);
 assert.equal(canOpenDeployment(p,prepared,lease,Date.parse(grant.publishBy)),false);
 assert.equal(canOpenDeployment(p,null,lease,now),false);
});

// Exercise the actual edge handler and actual pricing function, not a fixture
// that pretends a blocked route succeeded. No production services are contacted.
import candidateIsolation from '../netlify/edge-functions/release-candidate-isolation.ts';
import publicPricing from '../netlify/functions/public-pricing.mjs';
import {withOverrides} from '../netlify/functions/_env.mjs';

const candidateOrigin='https://'+deployId+'--enterwildones.netlify.app';
const pricingPath='/api/public/pricing';
const testPriceEnv={
 WILDONES_AUREVA_2026_TICKET_PHASE1_NAME:'FIRST LIGHT RELEASE',
 WILDONES_AUREVA_2026_TICKET_PHASE1_PRICE_CENTS:'5500',
 WILDONES_AUREVA_2026_TICKET_PHASE1_ENDS_AT:'2027-01-10T00:00:00-10:00',
 WILDONES_AUREVA_2026_TICKET_PHASE2_NAME:'FULL RADIANCE',
 WILDONES_AUREVA_2026_TICKET_PHASE2_PRICE_CENTS:'6500',
 WILDONES_AUREVA_2026_TICKET_PHASE2_ENDS_AT:'2027-01-17T00:00:00-10:00',
 WILDONES_AUREVA_2026_TICKET_PHASE3_NAME:'ZENITH',
 WILDONES_AUREVA_2026_TICKET_PHASE3_PRICE_CENTS:'7500',
 WILDONES_AUREVA_2026_DRINK_PACKAGE_PRICE_CENTS:'7500',
 WILDONES_AUREVA_2026_DRINK_PACKAGE_CREDITS:'6',
 WILDONES_AUREVA_2026_LATE_STAY_PRICE_CENTS:'2500',
 WILDONES_AUREVA_2026_LATE_STAY_DEPARTURE_TIME:'10:00 AM'
};

test('exact candidate AUREVA pricing GET reaches the actual read-only handler and sales remain closed',async t=>{
 const prior=Object.getOwnPropertyDescriptor(globalThis,'Netlify');
 t.after(()=>{if(prior)Object.defineProperty(globalThis,'Netlify',prior);else delete globalThis.Netlify;});
 Object.defineProperty(globalThis,'Netlify',{configurable:true,writable:true,value:{context:{deploy:{context:'production',published:false}}}});
 const outbound=t.mock.method(globalThis,'fetch',()=>assert.fail('candidate pricing must not contact an external service'));
 for(const query of ['event=aureva','eventId=aureva-2026']){
  const request=new Request(candidateOrigin+pricingPath+'?'+query);
  let calls=0;
  const response=await withOverrides(testPriceEnv,()=>candidateIsolation(request,{next:async()=>{calls++;return publicPricing(request);}}));
  assert.equal(response.status,200);
  assert.equal(calls,1);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.match(response.headers.get('content-type'),/application\/json/);
  const result=await response.json();
  assert.equal(result.event.eventId,'aureva-2026');
  assert.equal(result.event.ticketSalesOpen,false);
  assert.equal(result.salesOpen,false);
  assert.equal(result.scheduleComplete,true);
  assert.deepEqual(result.phases.map(p=>p.priceCents),[5500,6500,7500]);
  assert.equal(result.addons.find(a=>a.addonType==='drink_package').credits,6);
  assert.equal(result.vip.priceCents,result.current.priceCents+10000);
 }
 assert.equal(outbound.mock.callCount(),0,'candidate pricing must not contact external services, even if errors are caught');
});

test('candidate price exception rejects mutations, ambiguous selectors, other routes and direct function aliases',async()=>{
 const deny=async(path,method='GET')=>{
  const r=await candidateIsolation(new Request(candidateOrigin+path,{method}),{next:()=>assert.fail('blocked candidate request reached downstream: '+method+' '+path)});
  assert.equal(r.status,403,method+' '+path);
  assert.equal(r.headers.get('cache-control'),'no-store');
 };
 for(const method of ['HEAD','POST','PUT','PATCH','DELETE','OPTIONS'])await deny(pricingPath+'?event=aureva',method);
 for(const query of ['', '?event=halora','?eventId=nocturne-2026','?event=aureva&event=halora','?event=aureva&eventId=halora-2027','?eventId=aureva-2026&extra=1','?slug=aureva'])await deny(pricingPath+query);
 for(const path of ['/api/public/pricing/','/api/public/pricing/extra','/.netlify/functions/public-pricing?event=aureva','/api/create-checkout','/api/create-addon-checkout','/api/stripe-webhook','/api/admin/readiness','/api/admin/overview','/api/public-ticket-access','/passport/verify','/passport/verify?token=synthetic','/ticket/private','/ticket?token=synthetic'])await deny(path);
 for(const path of ['/api/create-checkout','/api/stripe-webhook','/api/public-ticket-access'])await deny(path,'POST');
});

test('existing candidate read and protected route behavior and canonical passthrough remain unchanged',async()=>{
 const next=async()=>new Response('downstream');
 for(const path of ['/','/api/release-identity','/api/events?slug=aureva','/api/app-config?event=aureva','/events/aureva']){
  assert.equal(await (await candidateIsolation(new Request(candidateOrigin+path),{next})).text(),'downstream');
 }
 for(const path of ['/api/admin/auth','/admin/release-handoff']){
  assert.equal(await (await candidateIsolation(new Request(candidateOrigin+path,{method:'POST'}),{next})).text(),'downstream');
 }
 for(const method of ['GET','POST']){
  assert.equal(await (await candidateIsolation(new Request('https://enterwildones.com'+pricingPath+'?event=aureva',{method}),{next})).text(),'downstream');
 }
});

// Exact reviewed admin transition policy: independent review is a second
// condition; a green source diff or a candidate-generated value is not enough.
import {adminScopeDigest,qualifyAdminTransition,adminReviewMatchesGrant,readAdminReview} from '../netlify/functions/_release-grant-policy.mjs';
const adminBase='c19753f61d115f7bf1b752e4710387d533bc33cf',adminDeploy='6b34e6fc336c936db8f50562';
const bootstrapAdminPaths=[
 'netlify/functions/_release-grant-policy.mjs','netlify/functions/_release-preflight.mjs',
 'netlify/functions/_release-grant.mjs','netlify/functions/_deployment-center.mjs',
 'scripts/test-release-runtime-infrastructure.mjs',
 'docs/admin-release-continuity.md'
];
function adminFixture(kind='admin-read-only'){
 const prior=kind==='policy-bootstrap'?adminBase:'e'.repeat(40),id=kind==='policy-bootstrap'?adminDeploy:'e'.repeat(24);
 const tree='f'.repeat(40);
 const paths=kind==='policy-bootstrap'?bootstrapAdminPaths:['netlify/functions/_deployment-center.mjs','netlify/functions/admin-deployments.mjs','site/assets/js/admin-deployments.js','scripts/test-deployment-center.mjs'];
 const files=paths.map((filename,j)=>({filename,status:filename==='docs/admin-release-continuity.md'?'added':'modified',sha:(j+1).toString(16).repeat(40)}));
 const diff={status:'ahead',base_commit:{sha:prior},merge_base_commit:{sha:prior},ahead_by:1,behind_by:0,total_commits:1,commits:[{sha,commit:{tree:{sha:tree}}}],files};
 const review={schema:1,kind,incumbentSha:prior,incumbentDeployId:id,candidateSha:sha,candidateDeployId:deployId,candidateTree:tree,scopeDigest:adminScopeDigest(files),reviewedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+600000).toISOString()};
 const proof={incumbentSha:prior,deployId:id,candidateSha:sha,candidateDeployId:deployId,now};
 return {diff,review,proof};
}
const ownerComment=(review,patch={})=>({id:99,commit_id:sha,user:{id:229397066,type:"User"},author_association:"OWNER",path:null,position:null,created_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString(),body:"WILDONES_ADMIN_RELEASE_REVIEW_V1\n"+JSON.stringify(review),...patch});
const qualify=(x,rawReview=ownerComment(x.review))=>qualifyAdminTransition(x.diff,{...x.proof,rawReview});
test('admin review requires independently supplied exact tree, exact incumbent and scope',()=>{
 for(const kind of ['policy-bootstrap','admin-read-only']){
  const x=adminFixture(kind);
  assert.equal(compatibilityAllowed(x.diff,x.proof.incumbentSha),false);
  assert.match(qualify(x),/^[a-f0-9]{64}$/);
  assert.equal(qualify(x,''),null);
  assert.equal(qualify(x,'{}'),null);
  assert.equal(qualify(x,'not-json'),null);
  assert.equal(qualify(x,ownerComment({...x.review,unreviewed:true})),null);
  for(const [k,v] of Object.entries({incumbentSha:original,incumbentDeployId:deployId,candidateSha:original,candidateTree:original,scopeDigest:'a'.repeat(64),expiresAt:new Date(now).toISOString(),reviewedAt:new Date(now+1).toISOString()})){
   assert.equal(qualify(x,ownerComment({...x.review,[k]:v})),null,k);
  }
  assert.equal(qualify(x,ownerComment({...x.review,expiresAt:new Date(now+25*60*60*1000).toISOString()})),null);
  assert.equal(qualify(x,ownerComment({...x.review,candidateTree:[x.review.candidateTree]})),null);
  assert.equal(qualify({...x,proof:{...x.proof,deployId}}),null);
  assert.equal(qualify({...x,proof:{...x.proof,candidateSha:original}}),null);
  for(const patch of [{behind_by:1},{total_commits:2},{ahead_by:2},{base_commit:{sha:original}},{merge_base_commit:{sha:original}},
    {commits:[{sha:original,commit:{tree:{sha:x.review.candidateTree}}}]},{files:x.diff.files.slice(1)},
    {files:[...x.diff.files,x.diff.files[0]]},{files:[{...x.diff.files[0],sha:original},...x.diff.files.slice(1)]}]){
    assert.equal(qualify({...x,diff:{...x.diff,...patch}}),null,JSON.stringify(patch));
  }
 }
});
test('review cannot qualify a payment, auth, workflow, configuration or destructive change',()=>{
 const x=adminFixture();
 for(const filename of ['netlify/functions/_sales-control.mjs','netlify/functions/_release-grant-policy.mjs','netlify/functions/_payments.mjs','netlify/functions/create-checkout.mjs','netlify/functions/stripe-webhook.mjs','netlify/functions/_admin-auth.mjs','.github/workflows/release-certification.yml','netlify.toml','package.json','migrations/unsafe.sql']){
  const files=[...x.diff.files,{filename,status:'modified',sha:original}];
  const y={...x,diff:{...x.diff,files},review:{...x.review,scopeDigest:adminScopeDigest(files)}};
  assert.equal(qualify(y),null,filename);
 }
 for(const patch of [{status:'removed'},{status:'renamed'},{previous_filename:'prior'},{sha:[original]}]){
  const files=[{...x.diff.files[0],...patch},...x.diff.files.slice(1)];
  assert.equal(adminScopeDigest(files),null);
  assert.equal(qualify({...x,diff:{...x.diff,files}}),null);
 }
 const b=adminFixture('policy-bootstrap');
 const files=b.diff.files.slice(1);
 assert.equal(qualify({...b,diff:{...b.diff,files},review:{...b.review,scopeDigest:adminScopeDigest(files)}}),null);
 // Subsequent releases cannot self-qualify policy updates.
 const future={...b,proof:{...b.proof,incumbentSha:x.proof.incumbentSha,deployId:x.proof.deployId}};
 assert.equal(qualify(future),null);
});
test('new administrative review is bound to the archived grant and expires before first activation',()=>{
 const x=adminFixture(),reviewDigest=qualify(x),raw=ownerComment(x.review);
 const prior={sha:x.proof.incumbentSha,deployId:x.proof.deployId};
 const release={ready:true,sha,deployId,qaRunId:7};
 const p={i,prior,auth,configDigest:config,release,adminReviewDigest:reviewDigest};
 const prepared={...grant,incumbent:prior,certificationDigest:digest(release),reviewedTree:null,adminReviewDigest:reviewDigest};
 const lease={deployId,grantDigest:digest(prepared),anchorDigest:anchorDigest(auth),publishBy:prepared.publishBy};
 assert.equal(adminReviewMatchesGrant(raw,prepared,now),true);
 assert.equal(canOpenDeployment(p,prepared,lease,now),true);
 assert.equal(canOpenDeployment({...p,adminReviewDigest:null},prepared,lease,now),false);
 assert.equal(adminReviewMatchesGrant('',prepared,now),false);
 assert.equal(adminReviewMatchesGrant(raw,{...prepared,publishBy:new Date(now+700000).toISOString()},now),false);
 assert.equal(adminReviewMatchesGrant(raw,{...prepared,incumbent:{...prior,deployId}},now),false);
 assert.equal(adminReviewMatchesGrant(raw,{...prepared,candidate:{...prepared.candidate,sha:original}},now),false);
 assert.equal(adminReviewMatchesGrant(raw,{...prepared,adminReviewDigest:'f'.repeat(64)},now),false);
 assert.equal(adminReviewMatchesGrant(raw,prepared,now+600000),false);
 assert.equal(grantMatches({...prepared,adminReviewDigest:[reviewDigest]},observation),false);
 assert.equal(grantMatches({...prepared,campaignAuthorizationInherited:true},observation),false);
 assert.equal(canActivate(i,prepared,observation),false);
});
test('source uses the review at preflight, preparation and first activation without writing it',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const grantSource=read('netlify/functions/_release-grant.mjs'),preflight=read('netlify/functions/_release-preflight.mjs'),dash=read('netlify/functions/_deployment-center.mjs');
 assert.equal((grantSource.match(/adminReviewMatchesGrant\(await readAdminReview\(i.sha\),grant/g)||[]).length,2);
 assert.match(preflight,/adminReviewDigest&&qualifyAdminTransition/);
 assert.match(preflight,/ADMIN_TRANSITION_REVIEW_CHANGED_OR_EXPIRING/);
 assert.match(dash,/qualifyAdminTransition\(comparison/);
 assert.doesNotMatch(preflight,/\/restore|\/unlock|persistSalesAuthorization\(/);
});

test('runtime review reader is read-only, owner-bound, unique, exact and fails closed',async()=>{
 const x=adminFixture(), current=Date.now();
 const review={...x.review,reviewedAt:new Date(current-1000).toISOString(),expiresAt:new Date(current+600000).toISOString()};
 const stamp=new Date(current).toISOString();
 const comment=ownerComment(review,{created_at:stamp,updated_at:stamp});
 const response=(rows, status=200, headers={})=>async(url,options)=>{
  assert.equal(url,'https://api.github.com/repos/AstroTat808/enterwildones/commits/'+sha+'/comments?per_page=100');
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
  assert.equal(options.headers.Authorization,undefined);
  return new Response(JSON.stringify(rows),{status,headers});
 };
 assert.deepEqual(await readAdminReview(sha,response([comment])),comment);
 assert.equal(await readAdminReview(sha,response([])),null);
 for(const patch of [{user:{id:1,type:'User'}},{author_association:'COLLABORATOR'},{commit_id:original},{path:'file'},{updated_at:new Date(current+1).toISOString()},{body:'bad'}]){
  assert.equal(await readAdminReview(sha,response([{...comment,...patch}])),null);
 }
 assert.equal(await readAdminReview(sha,response([comment,{...comment,id:100}])),null);
 assert.equal(await readAdminReview(sha,response(Array(100).fill({}))),null);
 assert.equal(await readAdminReview(sha,response([comment],200,{link:'<https://example.com>; rel="next"'})),null);
 assert.equal(await readAdminReview(sha,response({},429)),null);
 assert.equal(await readAdminReview(sha,async()=>{throw Error('offline')}),null);
 assert.equal(qualify(x,ownerComment({...x.review,candidateDeployId:'d'.repeat(24)})),null);
 assert.notEqual(qualify(x,ownerComment(x.review,{id:100})),qualify(x));
});
