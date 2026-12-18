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
globalThis.Netlify={context:{deploy:{context:'production'}}};
const {default:handler}=await import('../netlify/functions/admin-settings.mjs');
const {default:pricing}=await import('../netlify/functions/public-pricing.mjs');
const origin='https://enterwildones.com',url=origin+'/admin/settings';
for(const key of catalog.keys()) if(!editable(key))process.env[key]='sensitive-test-marker';
const cookie='wildones_admin='+createAdminSession();
const headers={cookie,origin,'content-type':'application/json','x-settings':'reviewed'};
const write=(revision,changes,h=headers)=>handler(new Request(url,{method:'POST',headers:h,body:JSON.stringify({revision,changes})}));
const get=()=>handler(new Request(url,{headers}));
assert.equal((await handler(new Request(url))).status,401);
assert.equal((await write(0,{}, {...headers,origin:'https://elsewhere.invalid'})).status,403);
assert.equal((await write(0,{STRIPE_SECRET_KEY:'ignored'})).status,422);
const html=await (await get()).text();
assert(!html.includes('sensitive-test-marker'));
for(const key of catalog.keys())assert(html.includes(key),key);
for(const key of readFileSync('.env.example','utf8').match(/^[A-Z0-9_]+(?==)/gm))if(!key.endsWith("_"))assert(catalog.has(key),key);
const dir='netlify/functions/';
for(const file of readdirSync(dir).filter(f=>f.endsWith('.mjs')&&!f.includes('settings'))){
  const source=readFileSync(dir+file,'utf8');
  for(const [,key] of source.matchAll(/env\(['"](WILDONES_[A-Z_0-9]+)['"]/g))if(!key.endsWith("_"))assert(catalog.has(key),key);
}
const key='WILDONES_HALORA_2027_TICKET_PRICE_CENTS';
process.env[key]='1200';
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
assert(!JSON.stringify(record.data.history).includes('Private test street'));
assert.equal((await write(0,patch)).status,409);
assert.equal((await write(1,{[key]:null})).status,200);
assert.equal(await prices(),1200);
assert.deepEqual(await Promise.all(['1','2'].map(x=>withOverrides({[key]:x},async()=>{await Promise.resolve();return env(key);}))),['1','2']);
record.data.values.STRIPE_SECRET_KEY='forbidden';
assert.equal((await get()).status,503);
globalThis.Netlify.context.deploy.context='deploy-preview';
assert.equal((await get()).status,403);
console.log('Settings catalog, auth, secret isolation, conditional writes, pricing, resets and request isolation passed.');
