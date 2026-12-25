import assert from 'node:assert/strict';
import {test} from 'node:test';
import {metadataEndpoint,SITE_ID,TEAM_ID} from '../src/metadata.mjs';
const id='a'.repeat(24), sha='b'.repeat(40);
const context={teamId:TEAM_ID,siteId:SITE_ID,auth:{netlifyToken:'synthetic-test-only-token'}};
const req=(query='operation=incumbent',method='GET')=>new Request('https://extension.invalid/.netlify/functions/release-metadata?'+query,{method});
const site={id:SITE_ID,account_id:TEAM_ID,published_deploy:{id},secret:'sensitive provider field'};
const deploy={id,site_id:SITE_ID,commit_ref:sha,context:'production',branch:'main',state:'ready',locked:true,secret:'sensitive provider field'};
function fixture(...responses){
  const calls=[];
  return {calls,fetcher:async(url,options)=>{calls.push({url,options});
    if(!responses.length)throw new Error('unexpected request');
    const item=responses.shift();
    if(item instanceof Error)throw item;
    return Response.json(item);
  }};
}
test('incumbent uses only three GETs against the fixed provider and projects metadata',async()=>{
  const f=fixture(site,deploy,site);
  const r=await metadataEndpoint(req(),context,f.fetcher);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  const body=await r.json();
  assert.equal(body.qualificationOnly,true);
  assert.deepEqual(body.site,{id:SITE_ID,published_deploy:{id}});
  assert.deepEqual(body.deploy,{id,site_id:SITE_ID,commit_ref:sha,context:'production',branch:'main',state:'ready',locked:true});
  assert.deepEqual(f.calls.map(x=>x.url),['https://api.netlify.com/api/v1/sites/'+SITE_ID,'https://api.netlify.com/api/v1/deploys/'+id,'https://api.netlify.com/api/v1/sites/'+SITE_ID]);
  for(const call of f.calls){
    assert.equal(call.options.method,'GET');
    assert.equal(call.options.redirect,'error');
    assert.equal(call.options.cache,'no-store');
    assert.equal(call.options.headers.Authorization,'Bearer synthetic-test-only-token');
  }
  assert.doesNotMatch(JSON.stringify(body),/synthetic-test-only-token|sensitive provider field/);
});
test('no writes, and no provider request without exact authenticated site/team context',async()=>{
  for(const [r,c,expected] of [
    [req('operation=incumbent','POST'),context,405],
    [req(),{},403],
    [req(),{...context,siteId:'another-project'},403],
    [req(),{...context,teamId:'another-team'},403],
    [req(),{...context,accountId:'another-team'},403],
    [req(),{...context,auth:{}},403]
  ]){
    const f=fixture();
    assert.equal((await metadataEndpoint(r,c,f.fetcher)).status,expected);
    assert.equal(f.calls.length,0);
  }
});
test('unknown/duplicate inputs, arbitrary URL and deploy ID cannot target provider paths',async()=>{
  for(const query of ['operation=publish','operation=incumbent&operation=incumbent','operation=incumbent&siteId=another','operation=incumbent&url=https://example.invalid','operation=incumbent&deployId='+id,'operation=ready-page&page=11','operation=ready-page&page=1&page=2','operation=ready-page&page=1%2F..']){
    const f=fixture();
    assert.equal((await metadataEndpoint(req(query),context,f.fetcher)).status,400);
    assert.equal(f.calls.length,0);
  }
});
test('unknown/false lock, wrong site, wrong SHA and wrong context all fail closed',async()=>{
  for(const bad of [{...deploy,locked:null},{...deploy,locked:false},{...deploy,site_id:'other-site'},{...deploy,commit_ref:'main'},{...deploy,branch:'other'},{...deploy,context:'deploy-preview'},{...deploy,state:'building'}]){
    const f=fixture(site,bad,site);
    const r=await metadataEndpoint(req(),context,f.fetcher);assert.equal(r.status,409);
  }
});
test('publication pointer drift fails closed',async()=>{
  const f=fixture(site,deploy,{...site,published_deploy:{id:'c'.repeat(24)}});
  const r=await metadataEndpoint(req(),context,f.fetcher);
  assert.equal(r.status,409);assert.equal((await r.json()).code,'PUBLISHED_POINTER_CHANGED');
});
test('ready pagination preserves duplicate rows, marks full pages incomplete and never loads another site',async()=>{
  const f=fixture([deploy,deploy],Array.from({length:100},()=>deploy));
  const a=await (await metadataEndpoint(req('operation=ready-page&page=1'),context,f.fetcher)).json();
  assert.equal(a.complete,true);assert.equal(a.deploys.length,2);
  const b=await (await metadataEndpoint(req('operation=ready-page&page=10'),context,f.fetcher)).json();
  assert.equal(b.complete,false);assert.equal(b.deploys.length,100);
  assert.match(f.calls[0].url,new RegExp('/sites/'+SITE_ID+'/deploys\\?production=true&branch=main&state=ready&per_page=100&page=1$'));
});
test('malformed page including a foreign deployment is not quietly filtered',async()=>{
  for(const bad of [null,[{...deploy,site_id:'another-site'}],Array.from({length:101},()=>deploy)]){
    const f=fixture(bad);
    assert.equal((await metadataEndpoint(req('operation=ready-page&page=1'),context,f.fetcher)).status,409);
  }
});
test('provider failure does not expose bearer token or error payload',async()=>{
  const f=fixture(new Error('token synthetic-test-only-token'));
  const r=await metadataEndpoint(req(),context,f.fetcher);
  assert.equal(r.status,409);
  assert.deepEqual(await r.json(),{code:'PROVIDER_READ_UNAVAILABLE'});
});
