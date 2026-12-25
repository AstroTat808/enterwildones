import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {communitySalesStatus} from '../netlify/functions/_community-sales-status.mjs';
import {getEvent} from '../netlify/functions/_events.mjs';
import {launchBlockers} from '../netlify/functions/_community-launch-policy.mjs';
const event=getEvent('aureva-2026');
test('static false and runtime true show verified open',async()=>{
 assert.equal(event.ticketSalesOpen,false);
 const result=await communitySalesStatus(event,async e=>({...e,ticketSalesOpen:true}));
 assert.deepEqual(result,{salesOpen:true,salesStatus:'open'});
});
test('missing, stale, wrong-event and unavailable runtime never become open',async()=>{
 for(const resolve of [async()=>null,async()=>({eventId:'halora-2027',ticketSalesOpen:true}),async()=>({...event,ticketSalesOpen:false}),async()=>{throw Error('storage unavailable');}]){
  assert.deepEqual(await communitySalesStatus(event,resolve),{salesOpen:false,salesStatus:'closed_or_unverified'});
 }
 assert.equal((await communitySalesStatus({...event,ticketSalesOpen:true},async()=>null)).salesOpen,false);
});
test('live sales alone cannot authorize founding campaign',async()=>{
 const sales=await communitySalesStatus(event,async e=>({...e,ticketSalesOpen:true}));
 const blockers=launchBlockers({salesOpen:sales.salesOpen,community:false,rewards:false,accountSecurity:false});
 assert.ok(blockers.some(b=>b.includes('Exact published')));
 assert.ok(blockers.some(b=>b.includes('Community, rewards')));
 assert.ok(blockers.some(b=>b.includes('launch readiness')));
 assert.ok(blockers.some(b=>b.includes('No verified eligible')));
});
test('both actual call sites read runtimeEvent and do not fall back to static flags',()=>{
 for(const path of ['admin-community.mjs','admin-community-launch.mjs']){
  const source=readFileSync(new URL('../netlify/functions/'+path,import.meta.url),'utf8');
  assert.match(source,/communitySalesStatus\(getEvent\([^)]*\),runtimeEvent\)/);
  assert.doesNotMatch(source,/getEvent\([^)]*\)\??\.ticketSalesOpen/);
 }
 const source=readFileSync(new URL('../netlify/functions/admin-community-launch.mjs',import.meta.url),'utf8');
 assert.match(source,/env\('COMMIT_REF'\)===PUBLISHED_BUILD_SHA/);
 assert.match(source,/salesOpen:sales.salesOpen/);
 assert.match(source,/launchReady:ready.launchReady===true/);
 const summary=readFileSync(new URL('../netlify/functions/admin-community.mjs',import.meta.url),'utf8');
 assert.match(summary,/campaignSendingEnabled:false/);
});
