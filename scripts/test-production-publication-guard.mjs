import assert from 'node:assert/strict';
import test from 'node:test';
import {guardedBuild,verifyPublicationLock} from './production-publication-guard.mjs';
import {SITE_ID} from '../netlify/functions/_release-target.mjs';
const id='a'.repeat(24),old='b'.repeat(40),sha='c'.repeat(40);
const identity={context:'production',siteId:SITE_ID,branch:'main',sha};
const site={id:SITE_ID,published_deploy:{id}};
const current={id,site_id:SITE_ID,state:'ready',context:'production',branch:'main',commit_ref:old,locked:true};
function fixture({first=site,deploy=current,last=site}={}){
  const calls=[];
  return {calls,read:async path=>{
    calls.push(path);
    if(path==='/sites/'+SITE_ID)return calls.length===1?first:last;
    if(path==='/deploys/'+id)return deploy;
    throw Error('unexpected provider request');
  }};
}
test('verified locked ready production incumbent; only exact read requests',async()=>{
 const f=fixture();
 assert.deepEqual(await verifyPublicationLock(f.read,identity),{deployId:id,incumbentSha:old,buildSha:sha});
 assert.deepEqual(f.calls,['/sites/'+SITE_ID,'/deploys/'+id,'/sites/'+SITE_ID]);
});
for(const locked of [false,null,undefined,'true']){
 test('refuses non-boolean or missing lock '+String(locked),async()=>{
   const f=fixture({deploy:{...current,locked}});
   await assert.rejects(verifyPublicationLock(f.read,identity),/PRODUCTION_AUTO_PUBLICATION_NOT_LOCKED/);
 });
}
test('refuses missing or wrong incumbent',async()=>{
 for(const first of [{id:SITE_ID},{...site,id:'different'}]){
  await assert.rejects(verifyPublicationLock(fixture({first}).read,identity),/PUBLISHED_INCUMBENT_UNVERIFIED/);
 }
 for(const patch of [{id:'d'.repeat(24)},{site_id:'different'},{state:'building'},{context:'deploy-preview'},{branch:'feature'},{commit_ref:'wrong'}]){
  await assert.rejects(verifyPublicationLock(fixture({deploy:{...current,...patch}}).read,identity),/PUBLISHED_INCUMBENT_UNVERIFIED/);
 }
});
test('a changed publication pointer invalidates the observation',async()=>{
 await assert.rejects(verifyPublicationLock(fixture({last:{...site,published_deploy:{id:'d'.repeat(24)}}}).read,identity),/PUBLISHED_INCUMBENT_CHANGED/);
});
test('bad build identity makes zero provider calls',async()=>{
 for(const patch of [{context:'deploy-preview'},{siteId:'different'},{branch:'feature'},{sha:''}]){
  const f=fixture();
  await assert.rejects(verifyPublicationLock(f.read,{...identity,...patch}),/PRODUCTION_BUILD_IDENTITY_UNVERIFIED/);
  assert.equal(f.calls.length,0);
 }
});
test('provider unavailable remains blocked',async()=>{
 await assert.rejects(verifyPublicationLock(async()=>{throw Error('provider unavailable')},identity),/provider unavailable/);
});


test('guarded build checks the same locked incumbent before and afterward',async()=>{
 let built=false;
 const read=async path=>path.endsWith(SITE_ID)?site:current;
 assert.equal((await guardedBuild(read,identity,async()=>{built=true;})).deployId,id);
 assert.equal(built,true);
});
test('unlocked pre-build refuses to run the build',async()=>{
 let built=false;
 await assert.rejects(guardedBuild(fixture({deploy:{...current,locked:false}}).read,identity,async()=>{built=true;}));
 assert.equal(built,false);
});
test('unlock during build blocks the result',async()=>{
 let built=false;
 const read=async path=>path.endsWith(SITE_ID)?site:{...current,locked:!built};
 await assert.rejects(guardedBuild(read,identity,async()=>{built=true;}),/PRODUCTION_AUTO_PUBLICATION_NOT_LOCKED/);
});
test('changed but locked incumbent during build blocks the result',async()=>{
 let built=false;
 const newer='d'.repeat(24);
 const read=async path=>path.endsWith(SITE_ID)?{...site,published_deploy:{id:built?newer:id}}:{...current,id:built?newer:id};
 await assert.rejects(guardedBuild(read,identity,async()=>{built=true;}),/PUBLISHED_INCUMBENT_CHANGED_DURING_BUILD/);
});
test('a failing build cannot produce a success result',async()=>{
 await assert.rejects(guardedBuild(fixture().read,identity,async()=>{throw Error('build failed');}),/build failed/);
});
