import test from 'node:test';
import assert from 'node:assert/strict';
import {maintenanceActive,maintenanceBuild,maintenanceTarget,maintenanceProviderTarget,verifyMaintenancePause,MAINTENANCE_UNTIL} from '../netlify/functions/_maintenance-release.mjs';
import {SITE_ID} from '../netlify/functions/_release-target.mjs';
import {verifyPublicationLock} from './production-publication-guard.mjs';
const now=Date.parse(MAINTENANCE_UNTIL)-86400000,clock=()=>now,sha='a'.repeat(40),id='b'.repeat(24);
const identity={context:'production',siteId:SITE_ID,branch:'main',sha};
const closed={salesOpen:false,event:{eventId:'aureva-2026',ticketSalesOpen:false}};
test('positive closure only; contradictory, missing, open or other event never passes',async()=>{
 for(const d of [{}, {...closed,salesOpen:true},{...closed,event:{...closed.event,ticketSalesOpen:true}},{...closed,event:{...closed.event,eventId:'other'}}, {...closed,salesOpen:'false'}])
  await assert.rejects(verifyMaintenancePause(async()=>Response.json(d),now));
 assert.equal(await verifyMaintenancePause(async(url,opts)=>{
  assert.equal(url,'https://enterwildones.com/api/public/pricing?event=aureva');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error'); assert.equal(opts.headers,undefined);return Response.json(closed);
 },now),true);
 assert.equal(maintenanceActive(Date.parse(MAINTENANCE_UNTIL)),false);
 await assert.rejects(verifyMaintenancePause(()=>assert.fail(),Date.parse(MAINTENANCE_UNTIL)));
});
test('guard checks closure both before and after build; never grants publication',async()=>{
 let reads=0,built=0;
 const fetcher=async()=>{reads++;return Response.json(closed)};
 const data=await maintenanceBuild(identity,async()=>built++,{fetcher,clock});
 assert.equal(reads,2);assert.equal(built,1);assert.equal(data.publicationAuthorized,false);
 await assert.rejects(maintenanceBuild({...identity,branch:'feature'},()=>assert.fail(),{fetcher,clock}));
 await assert.rejects(maintenanceBuild(identity,()=>assert.fail(),{fetcher:async()=>Response.json({}),clock}));
 let first=true;
 await assert.rejects(maintenanceBuild(identity,async()=>{first=false},{fetcher:async()=>Response.json(first?closed:{...closed,salesOpen:true}),clock}));
});
test('candidate requires exact trusted app result and runtime identity',async()=>{
 const observe=async()=>({sha,sales:'closed',app:{status:'verified',deployId:id}});
 const verify=async()=>({sha,deployId:id,siteId:SITE_ID,context:'production',published:false});
 assert.equal((await maintenanceTarget({sha,observe,verify,clock})).deployId,id);
 for(const patch of [{sha:'c'.repeat(40)},{sales:'open'},{sales:'unknown'},{app:{status:'blocked'}},{app:{status:'unknown'}}])
  await assert.rejects(maintenanceTarget({sha,observe:async()=>({...await observe(),...patch}),verify:()=>assert.fail(),clock}));
 await assert.rejects(maintenanceTarget({sha,observe,verify:async()=>({...await verify(),context:'deploy-preview'}),clock}));
});

const liveId='c'.repeat(24),liveSha='d'.repeat(40);
const providerFixture=({locked=true,changed=false,published=false,duplicate=false,open=false,wrongRuntime=false}={})=>{
 let pointers=0;
 const candidate={id,site_id:SITE_ID,branch:'main',context:'production',state:'ready',commit_ref:sha};
 const read=async path=>{
  if(path==='/sites/'+SITE_ID){
   pointers++;
   return {id:SITE_ID,published_deploy:{id:changed&&pointers>2?id:liveId}};
  }
  if(path==='/deploys/'+liveId||path==='/deploys/'+id)
   return {...candidate,id:path.endsWith(liveId)?liveId:id,commit_ref:path.endsWith(liveId)?liveSha:sha,locked};
  if(path.startsWith('/sites/'+SITE_ID+'/deploys?'))return duplicate?[candidate,candidate]:[candidate];
  assert.fail('unexpected provider path '+path);
 };
 const fetcher=async url=>url.includes('/api/public/pricing')
  ?Response.json(open?{...closed,salesOpen:true}:closed)
  :Response.json({sha:wrongRuntime?liveSha:sha,deployId:id,siteId:SITE_ID,context:'production',published});
 return {read,fetcher,verifyLock:verifyPublicationLock};
};
test('authenticated provider resolves an exact unpublished candidate with positively closed sales and locked incumbent',async()=>{
 const fixture=providerFixture();
 const result=await maintenanceProviderTarget({sha,...fixture,clock,pause:()=>assert.fail()});
 assert.equal(result.deployId,id);
 assert.equal(result.sha,sha);
 assert.equal(result.published,false);
});
test('provider path fails closed on changed publication, unlocked incumbent, ambiguous candidate, open sales and runtime mismatch',async()=>{
 for(const [patch,expected] of [
  [{locked:false},'PRODUCTION_AUTO_PUBLICATION_NOT_LOCKED'],
  [{changed:true},'MAINTENANCE_PUBLICATION_CHANGED'],
  [{published:true},'MAINTENANCE_PUBLICATION_IDENTITY_MISMATCH'],
  [{duplicate:true},'AMBIGUOUS_EXACT_DEPLOY'],
  [{open:true},'MAINTENANCE_REQUIRES_VERIFIED_CLOSED_SALES'],
  [{wrongRuntime:true},'EXACT_RUNTIME_IDENTITY_MISMATCH']
 ]){
  await assert.rejects(maintenanceProviderTarget({sha,...providerFixture(patch),clock,pause:()=>assert.fail()}),{message:expected});
 }
});
test('provider authentication errors are never retried or replaced by other evidence',async()=>{
 let calls=0;
 const fixture=providerFixture();
 await assert.rejects(maintenanceProviderTarget({sha,...fixture,clock,read:async()=>{calls++;throw Error('NETLIFY_READ_FAILED_401')},pause:()=>assert.fail()}),{message:'NETLIFY_READ_FAILED_401'});
 assert.equal(calls,1);
});

// Live monitoring must never resolve an unpublished maintenance candidate or
// depend on the sales switch being closed.
const {resolvePublishedQaTarget}=await import('./resolve-published-qa-target.mjs');
function scheduledFixture({locked=true,changed=false,unpublished=false,wrongCanonical=false,wrongRuntime=false,stale=false,unavailable=false}={}){
 let reads=0;
 const published={id,site_id:SITE_ID,context:'production',branch:'main',state:'ready',commit_ref:stale?liveSha:sha,locked};
 const read=async path=>{
  if(path==='/sites/'+SITE_ID){
   reads++;
   return {id:SITE_ID,published_deploy:{id:changed&&reads>2?liveId:id}};
  }
  if(path==='/deploys/'+id)return published;
  if(path==='/deploys/'+liveId)return {...published,id:liveId};
  assert.fail('Scheduled QA must not search candidate deploys: '+path);
 };
 const fetcher=async (url,opts)=>{
  assert.equal(opts.redirect,'error');
  assert.equal(opts.cache,'no-store');
  const canonical=url==='https://enterwildones.com/api/release-identity';
  assert.ok(canonical||url==='https://'+id+'--enterwildones.netlify.app/api/release-identity');
  if(canonical&&unavailable)return new Response('',{status:503});
  return Response.json({siteId:SITE_ID,context:'production',deployId:canonical&&wrongCanonical?liveId:id,
   sha:!canonical&&wrongRuntime?liveSha:sha,published:canonical||!unpublished});
 };
 return {event:'schedule',ref:'refs/heads/main',sha,read,fetcher};
}
test('scheduled QA independently attests locked exact published main, without pricing or candidate discovery',async()=>{
 const result=await resolvePublishedQaTarget(scheduledFixture());
 assert.equal(result.deployId,id);
 assert.equal(result.sha,sha);
 assert.equal(result.published,true);
});
test('scheduled QA cannot act as push, workflow_dispatch or feature-branch candidate certification',async()=>{
 for(const patch of [{event:'push'},{event:'workflow_dispatch'},{event:'pull_request'},{ref:'refs/heads/feature'},{sha:'bad'}])
  await assert.rejects(resolvePublishedQaTarget({...scheduledFixture(),...patch,read:()=>assert.fail()}),{message:'SCHEDULED_QA_IDENTITY_UNVERIFIED'});
});
test('scheduled QA rejects unlocked, stale, changed, unpublished, mismatched or unavailable evidence',async()=>{
 for(const [patch,message] of [
  [{locked:false},'PRODUCTION_AUTO_PUBLICATION_NOT_LOCKED'],
  [{stale:true},'SCHEDULED_QA_PUBLISHED_SHA_MISMATCH'],
  [{changed:true},'SCHEDULED_QA_PUBLICATION_CHANGED'],
  [{unpublished:true},'SCHEDULED_QA_RUNTIME_NOT_PUBLISHED'],
  [{wrongCanonical:true},'SCHEDULED_QA_CANONICAL_IDENTITY_MISMATCH'],
  [{wrongRuntime:true},'EXACT_RUNTIME_IDENTITY_MISMATCH'],
  [{unavailable:true},'SCHEDULED_QA_CANONICAL_IDENTITY_UNAVAILABLE']
 ])await assert.rejects(resolvePublishedQaTarget(scheduledFixture(patch)),{message});
});
test('scheduled QA fails closed on provider authorization failures',async()=>{
 await assert.rejects(resolvePublishedQaTarget({...scheduledFixture(),read:async()=>{throw Error('NETLIFY_READ_FAILED_401')},fetcher:()=>assert.fail()}),{message:'NETLIFY_READ_FAILED_401'});
});
