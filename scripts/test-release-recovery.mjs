import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryAssessment} from '../netlify/functions/_release-recovery.mjs';
import {readReleaseEvidence} from '../site/assets/js/release-recovery.mjs';
const sha = 'a'.repeat(40), deployId = 'b'.repeat(24);
const base = () => ({
  provider: {available: true, current: {id: deployId, sha, locked: true, current: true, state: 'ready'}},
  identityConfirmed: true, sales: 'closed',
  live: {available: true, sha, event: 'push', ready: true, attested: true, workflows: [], releaseJobs: [], hosted: []}
});
test('only exact locked, attested production can be healthy; closure is allowed', () => {
  const data = base();
  assert.equal(recoveryAssessment(data).state, 'healthy');
  for (const change of [
    {identityConfirmed: false}, {sales: 'unknown'}, {provider: {available: false}},
    {provider: {...data.provider,current: {...data.provider.current,locked: false}}},
    {live: {...data.live,attested: false}}, {live: {...data.live,sha: 'c'.repeat(40)}},
    {live: {...data.live,event: 'pull_request'}}
  ]) {
    const result = recoveryAssessment({...data,...change});
    assert.notEqual(result.state,'healthy');
    assert.equal(result.publicationAuthorized,false);
  }
});
test('failed exact live checks surface even when a misleading ready flag is true', () => {
  const data = base();
  data.live.hosted = [{name:'WebKit',status:'failed',jobId:123,runId:456}];
  const result = recoveryAssessment(data);
  assert.equal(result.state,'failed');
  assert.deepEqual(result.checks,[{name:'WebKit',jobId:123,runId:456}]);
  assert.equal(result.publicationAuthorized,false);
});
test('candidate failure cannot invalidate or authorize the locked incumbent', () => {
  const data = base();
  data.mainSha = 'd'.repeat(40);
  data.main = {available:true,sha:data.mainSha,event:'push',workflows:[{status:'failed'}]};
  assert.equal(recoveryAssessment(data).state,'candidate_failed');
  assert.equal(recoveryAssessment(data).publicationAuthorized,false);
});
test('a transient gateway response retries just once using GET', async () => {
  const calls = [];
  let retries = 0;
  const response = await readReleaseEvidence('/admin/deployments?format=json',{
    onRetry:()=>retries++,
    fetcher:async (url,options)=>{calls.push({url,options});return {status:502};}
  });
  assert.equal(response.status,502);
  assert.equal(retries,1);
  assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.options.method==='GET'&&call.options.cache==='no-store'));
});
test('authorization, budget, service-unavailable and successful response never retry', async () => {
  for (const status of [200,401,403,409,429,500,503]) {
    let count=0;
    await readReleaseEvidence('/admin/deployments?format=json',{fetcher:async()=>{count++;return {status};}});
    assert.equal(count,1);
  }
});
test('aborted request never retries', async () => {
  const controller=new AbortController();
  controller.abort();
  let count=0;
  await readReleaseEvidence('/admin/deployments?format=json',{signal:controller.signal,fetcher:async()=>{count++;return {status:504};}});
  assert.equal(count,1);
});

test('temporary gateway failure may recover, with fresh evidence on the second read', async () => {
  let calls=0;
  const result=await readReleaseEvidence('/admin/deployments?format=json',{
    fetcher:async()=>({status:++calls===1?504:200})
  });
  assert.equal(result.status,200);
  assert.equal(calls,2);
});
