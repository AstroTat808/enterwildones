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
