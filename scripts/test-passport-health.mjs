import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {healthScore,WEIGHTS,campaignState,duplicateGroups} from '../netlify/functions/_passport-health-policy.mjs';
import {TRANSACTIONAL_SENDER,isAuthorizedQaSender} from '../netlify/functions/_email-sender.mjs';
import {createAdminSession,verifyAdminSession} from '../netlify/functions/_admin-auth.mjs';
const healthy=()=>Object.fromEntries(Object.keys(WEIGHTS).map(k=>[k,{complete:true,checked:10,affected:0}]));
test('weighted health score cannot display healthy with unavailable or contradictory data',()=>{
 assert.equal(healthScore(healthy()),100);
 const categories=healthy();categories.identity.affected=4;categories.migration.affected=2;
 assert.equal(healthScore(categories),86);
 categories.authentication.complete=false;assert.equal(healthScore(categories),null);
 categories.authentication.complete=true;categories.authentication.affected=11;assert.equal(healthScore(categories),null);
 assert.equal(healthScore({}),null);
});
test('duplicate groups do not confuse aliases of the same ID with different user IDs',()=>{
 const rows=[{id:'a',phone:'p'},{id:'a',phone:'p'},{id:'b',phone:'p'},{id:'c',phone:''},{id:'d',phone:''}];
 assert.deepEqual(duplicateGroups(rows,'phone'),[['a','b']]);
});
test('campaign states never make ambiguous or accepted sends retryable',()=>{
 const cases=[
  [{},'held'],[{ready:true},'eligible'],[{outbox:{}},'review'],
  [{delivery:{status:'api_failed',reason:'transport_error'}},'review'],
  [{delivery:{status:'api_failed',reason:'provider_429'}},'retry_eligible'],
  [{delivery:{status:'api_failed',reason:'provider_429'},retry:{}},'review'],
  [{delivery:{status:'accepted',providerId:'p'}},'accepted'],
  [{delivery:{status:'delivered',providerId:'p'}},'delivered'],
  [{delivery:{status:'bounced',providerId:'p'}},'failed'],
  [{activation:{at:'now'},delivery:{status:'accepted',providerId:'p'}},'activated'],
  [{suppressed:true,activation:{at:'now'},ready:true},'suppressed']
 ];
 for(const [input,expected] of cases)assert.equal(campaignState(input),expected);
});
test('all existing direct email producers select one sender; legacy address is only accepted for receipt attribution',async()=>{
 assert.equal(TRANSACTIONAL_SENDER,'Wild Ones <access@enterwildones.com>');
 assert.equal(isAuthorizedQaSender(TRANSACTIONAL_SENDER),true);
 assert.equal(isAuthorizedQaSender('Wild Ones <access@mail.enterwildones.com>'),true);
 assert.equal(isAuthorizedQaSender('access@enterwildones.com.attacker.test'),false);
 for(const file of ['_email-service.mjs','passport-request.mjs','passport-email.mjs','apply.mjs']){
  const source=await readFile(new URL('../netlify/functions/'+file,import.meta.url),'utf8');
  assert.match(source,/from:\s*TRANSACTIONAL_SENDER/);
  assert.doesNotMatch(source,/from:\s*env\('WILDONES_EMAIL_FROM'\)/);
 }
});
test('fresh administrator authentication required for protected changes',()=>{
 process.env.WILDONES_ADMIN_SESSION_SECRET='local-test-secret';
 const real=Date.now;const token=createAdminSession();
 try{
  assert.equal(verifyAdminSession(token,{maxAgeSeconds:900}),true);
  Date.now=()=>real()+901000;
  assert.equal(verifyAdminSession(token),true);
  assert.equal(verifyAdminSession(token,{maxAgeSeconds:900}),false);
 }finally{Date.now=real;delete process.env.WILDONES_ADMIN_SESSION_SECRET;}
});
