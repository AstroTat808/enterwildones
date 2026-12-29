import test from 'node:test';
import assert from 'node:assert/strict';
import {identity,selectCandidate,netlifyReader,findCandidate,verifyTarget,permalink,SITE_ID} from '../netlify/functions/_release-target.mjs';
import {anchorDigest,configFingerprint,digest,grantMatches,canActivate,confirmation,compatibilityAllowed} from '../netlify/functions/_release-grant-policy.mjs';
import {readFileSync} from 'node:fs';
import isolateCandidate from '../netlify/edge-functions/release-candidate-isolation.ts';
import publicPricing from '../netlify/functions/public-pricing.mjs';
import {withOverrides} from '../netlify/functions/_env.mjs';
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

// Exercise the actual edge handler, not a duplicate of its allowlist. Public
// pricing is required by the AUREVA page reached from the homepage.
test('candidate isolation permits only the public pricing GET and preserves protected routes',async()=>{
 const origin='https://'+deployId+'--enterwildones.netlify.app';
 let forwarded=0;
 const next=async()=>{forwarded++;return new Response('forwarded');};
 for(const path of ['/','/events/aureva','/api/events','/api/app-config','/api/release-identity','/api/public/pricing?event=aureva','/api/public/pricing?eventId=aureva-2026']){
  const response=await isolateCandidate(new Request(origin+path),{next});
  assert.equal(response.status,200,path);
 }
 assert.equal(forwarded,7);
 for(const [method,path] of [
  ['POST','/api/public/pricing'],['PUT','/api/public/pricing'],['PATCH','/api/public/pricing'],['DELETE','/api/public/pricing'],['HEAD','/api/public/pricing'],
  ['GET','/api/public/pricing/extra'],['GET','/api/public-ticket-access'],['POST','/api/create-checkout'],['POST','/api/stripe/webhook'],
  ['GET','/.netlify/functions/public-pricing'],['GET','/api/admin/overview'],['GET','/ticket?token=synthetic'],['GET','/passport/verify?token=synthetic']
 ]){
  const response=await isolateCandidate(new Request(origin+path,{method}),{next});
  assert.equal(response.status,403,method+' '+path);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
 assert.equal(forwarded,7,'blocked requests never reach a function');
 // Noncandidate requests must continue to follow existing live-domain routing.
 const canonical=await isolateCandidate(new Request('https://enterwildones.com/api/public/pricing?event=aureva'),{next});
 assert.equal(canonical.status,200);
});

test('unpublished candidate serves real pricing contract without opening sales or using live services',async()=>{
 const previous=globalThis.Netlify;
 const previousFetch=globalThis.fetch;
 globalThis.Netlify={context:{deploy:{context:'production',published:false}},env:{get:()=>undefined}};
 let externalCalls=0;
 globalThis.fetch=()=>{externalCalls++;throw Error('Unexpected external call during candidate pricing test');};
 const prefix='WILDONES_AUREVA_2026_';
 const values=Object.fromEntries(Object.entries({
  TICKET_PHASE1_NAME:'FIRST LIGHT RELEASE',TICKET_PHASE1_PRICE_CENTS:'5500',TICKET_PHASE1_ENDS_AT:'2027-01-10T00:00:00-10:00',
  TICKET_PHASE2_NAME:'FULL RADIANCE',TICKET_PHASE2_PRICE_CENTS:'6500',TICKET_PHASE2_ENDS_AT:'2027-01-17T00:00:00-10:00',
  TICKET_PHASE3_NAME:'ZENITH',TICKET_PHASE3_PRICE_CENTS:'7500',DRINK_PACKAGE_PRICE_CENTS:'7500',DRINK_PACKAGE_CREDITS:'6',
  LATE_STAY_PRICE_CENTS:'2500',LATE_STAY_DEPARTURE_TIME:'10:00 AM'
 }).map(([k,v])=>[prefix+k,v]));
 try{
  await withOverrides(values,async()=>{
   const request=new Request('https://'+deployId+'--enterwildones.netlify.app/api/public/pricing?event=aureva');
   const response=await isolateCandidate(request,{next:()=>publicPricing(request)});
   assert.equal(response.status,200);
   assert.match(response.headers.get('Content-Type'),/application\/json/);
   assert.match(response.headers.get('Cache-Control'),/no-store/);
   const body=await response.json();
   assert.equal(body.event.eventId,'aureva-2026');
   assert.equal(body.event.ticketSalesOpen,false);
   assert.equal(body.salesOpen,false);
   assert.equal(body.scheduleComplete,true);
   assert.deepEqual(body.phases.map(p=>p.priceCents),[5500,6500,7500]);
   assert.equal(body.vip.priceCents,body.current.priceCents+10000);
   assert.equal(externalCalls,0,'candidate pricing must not contact external services');
  });
 }finally{
  if(previous===undefined)delete globalThis.Netlify;else globalThis.Netlify=previous;
  globalThis.fetch=previousFetch;
 }
});
