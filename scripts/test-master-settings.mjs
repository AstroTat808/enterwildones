import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,readdirSync} from 'node:fs';
import {catalog,editable} from '../netlify/functions/_settings-catalog.mjs';
import {createAdminSession} from '../netlify/functions/_admin-auth.mjs';
import {env,withOverrides} from '../netlify/functions/_env.mjs';
import {validate} from '../netlify/functions/_settings-validation.mjs';

let record=null;
globalThis.fixture={
  getWithMetadata:async()=>structuredClone(record),
  setJSON:async(key,data,condition)=>{
    if(record?record.etag!==condition.onlyIfMatch:!condition.onlyIfNew)return {modified:false};
    record={etag:String(data.revision),data};return {modified:true};
  }
};
registerHooks({resolve(n,c,next){
  return n==='@netlify/blobs'?{shortCircuit:true,url:'data:text/javascript,export const getStore=()=>globalThis.fixture,getDeployStore=getStore'}:next(n,c);
}});
const synthetic=Object.create(null);
globalThis.Netlify={env:{get:key=>synthetic[key]??''},context:{deploy:{context:'production'}}};
const {default:locked,settingsHandler}=await import('../netlify/functions/admin-settings.mjs');
const handler=settingsHandler({commissioned:true});
const {configuredHandler}=await import('../netlify/functions/_settings-runtime.mjs');
const {default:publicPricing}=await import('../netlify/functions/public-pricing.mjs');
const pricing=configuredHandler(publicPricing);
const origin='https://enterwildones.com',url=origin+'/admin/settings';
for(const key of catalog.keys()) if(!editable(key))synthetic[key]='sensitive-test-marker';
const cookie='wildones_admin='+createAdminSession();
const headers={cookie,origin,'content-type':'application/json','x-settings':'reviewed'};
const write=(revision,changes,h=headers)=>handler(new Request(url,{method:'POST',headers:h,body:JSON.stringify({revision,changes})}));
const get=()=>handler(new Request(url,{headers}));
assert.equal((await handler(new Request(url))).status,401);
assert.equal((await write(0,{}, {...headers,origin:'https://elsewhere.invalid'})).status,403);
assert.equal((await write(0,{STRIPE_SECRET_KEY:'ignored'})).status,422);
assert.equal((await write(0,{WILDONES_EMAIL_AUTOMATION_ENABLED:'true'})).status,422);
const readonly=await locked(new Request(url+'?commissioned=true',{headers}));
assert.equal(readonly.status,200);
assert.match(readonly.headers.get('cache-control'),/no-store/);
const catalogPage=await readonly.text();
assert.match(catalogPage,/Runtime changes are locked/);
assert.doesNotMatch(catalogPage,/data-key=|id="save"|sensitive-test-marker/);
assert.equal((await locked(new Request(url,{headers,method:'POST',body:'{"commissioned":true}'}))).status,403);
assert.equal(record,null);
for(const suffix of ['INVITATION_CERTIFICATE_SHA','MARKETING_POSTAL_ADDRESS','CRM_CHECKOUT','CRM_INVITATION','CRM_BIRTHDAY']){
  const name='WILDONES_'+suffix;
  assert(catalog.has(name)&&!editable(name),name);
  assert.equal((await write(0,{[name]:'true'})).status,422);
  assert(!catalogPage.includes('data-key="'+name+'"'));
}
const html=await (await get()).text();
assert(!html.includes('sensitive-test-marker'));
assert(!html.includes('data-key="WILDONES_EMAIL_AUTOMATION_ENABLED"'));
assert(html.includes('href="/admin/settings"') && html.includes('admin-sidebar.js'));
for(const key of catalog.keys())assert(html.includes(key),key);
for(const key of readFileSync('.env.example','utf8').match(/^[A-Z0-9_]+(?==)/gm))if(!key.endsWith("_"))assert(catalog.has(key),key);
const dir='netlify/functions/';
for(const file of readdirSync(dir).filter(f=>f.endsWith('.mjs')&&!f.includes('settings'))){
  const source=readFileSync(dir+file,'utf8');
  for(const [,key] of source.matchAll(/env\(['"](WILDONES_[A-Z_0-9]+)['"]/g))if(!key.endsWith("_"))assert(catalog.has(key),key);
}
const key='WILDONES_HALORA_2027_TICKET_PRICE_CENTS';
synthetic[key]='1200';
for(const bad of [{[key]:'-25'},{WILDONES_AUREVA_2026_TICKET_CAPACITY:'201'},
  {WILDONES_EMAIL_FROM:'x@example.org\nBcc: a@example.org'},{WILDONES_HALORA_2027_TICKET_PHASE1_NAME:'orphan'},
  {WILDONES_EMAIL_AUTOMATION_ENABLED:'yes'},{WILDONES_HALORA_2027_VENUE_NAME:'<script>'}]){
  assert.equal((await write(0,bad)).status,422);
}
assert.equal(typeof validate({WILDONES_HALORA_2027_TICKET_CAPACITY:'120'},{WILDONES_HALORA_2027_TICKET_CAPACITY:'100'}),'string');
const prices=async()=> (await (await pricing(new Request(origin+'/api/public/pricing?eventId=halora-2027'))).json()).current.priceCents;
assert.equal(await prices(),1200);
const patch={[key]:'4000',WILDONES_HELP_EMAIL:'test@example.org',WILDONES_HALORA_2027_VENUE_ADDRESS:'Private test street'};
assert.deepEqual((await Promise.all([write(0,patch),write(0,patch)])).map(r=>r.status).sort(),[200,409]);
assert.equal(await prices(),4000);
const rawPrice=()=>publicPricing(new Request(origin+'/api/public/pricing?eventId=halora-2027'));
assert.equal((await (await rawPrice()).json()).current.priceCents,1200);
const prior=structuredClone(record);
for(const tamper of [r=>r.data.history=[],r=>r.data.history[0].revision++,r=>r.data.history[0].fields.push('STRIPE_SECRET_KEY'),r=>r.data.history[0].at='bad',r=>r.etag=null]){
  tamper(record);
  assert.equal((await get()).status,503);
  record=structuredClone(prior);
}
const reader=globalThis.fixture.getWithMetadata;
globalThis.fixture.getWithMetadata=async()=>{throw Error('synthetic outage')};
assert.equal((await get()).status,503);
assert.equal((await write(1,{[key]:'3100'})).status,503);
assert.equal((await locked(new Request(url,{headers}))).status,200);
assert.equal((await rawPrice()).status,200);
assert.equal((await pricing(new Request(origin+'/api/public/pricing?eventId=halora-2027'))).status,503);
globalThis.fixture.getWithMetadata=reader;
assert(!JSON.stringify(record.data.history).includes('Private test street'));
assert.equal((await write(0,patch)).status,409);
assert.equal((await write(1,{[key]:null})).status,200);
assert.equal(await prices(),1200);
assert.deepEqual(await Promise.all(['1','2'].map(x=>withOverrides({[key]:x},async()=>{await Promise.resolve();return env(key);}))),['1','2']);
record.data.values.WILDONES_AUREVA_2026_TICKET_PHASE1_PRICE_CENTS='1';
assert.equal((await get()).status,503);
delete record.data.values.WILDONES_AUREVA_2026_TICKET_PHASE1_PRICE_CENTS;
record.data.values.STRIPE_SECRET_KEY='forbidden';
assert.equal((await get()).status,503);
globalThis.Netlify.context.deploy.context='deploy-preview';
assert.equal((await get()).status,403);
console.log('Settings catalog, auth, secret isolation, conditional writes, pricing, resets and request isolation passed.');
