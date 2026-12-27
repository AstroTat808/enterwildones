import test from 'node:test';
import assert from 'node:assert/strict';
import {maintenanceActive,maintenanceBuild,maintenanceTarget,verifyMaintenancePause,MAINTENANCE_UNTIL} from '../netlify/functions/_maintenance-release.mjs';
import {SITE_ID} from '../netlify/functions/_release-target.mjs';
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
