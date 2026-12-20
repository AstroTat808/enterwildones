import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHmac,createCipheriv,randomBytes} from 'node:crypto';
import {gzipSync} from 'node:zlib';

const stores=new Map();
globalThis.__requestFixtureStore=name=>{
  if(!stores.has(name)) stores.set(name,new Map());
  const map=stores.get(name);
  return {
    async get(key){return structuredClone(map.get(key)??null);},
    async setJSON(key,row,options){
      assert.equal(options.onlyIfNew,true);
      if(map.has(key)) return {modified:false};
      map.set(key,structuredClone(row));
      return {modified:true};
    }
  };
};
registerHooks({resolve(name,ctx,next){
  if(name!=='@netlify/blobs') return next(name,ctx);
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
    'export const getStore=globalThis.__requestFixtureStore, getDeployStore=getStore;')};
}});
globalThis.fetch=async()=>{throw Error('No external services in rehearsal');};
globalThis.Netlify={context:{deploy:{context:'production'}}};
const secret='request-archive-fixture-only-'.repeat(2);
Object.assign(process.env,{WILDONES_ADMIN_SESSION_SECRET:'admin-fixture-'.repeat(4),
  WILDONES_LEGACY_MIGRATION_SECRET:secret,WILDONES_LEGACY_IMPORT_ENABLED:'true'});
const {default:handler,openRequestExport}=await import('../netlify/functions/admin-request-archive.mjs');
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
const {STORES}=await import('../netlify/functions/_stores.mjs');
const origin='https://enterwildones.com', session=createAdminSession(), schema='wildones.nocturne-2026.requests.v1';
const rows=Array.from({length:27},(_,i)=>({
  sourceId:'synthetic-'+i,status:['pending','shortlist','approved','declined'][i%4],
  reviewedAt:null,createdAt:'2026-09-01T00:00:00Z',fullName:'Test Guest '+i,preferredName:'',
  email:(i===1?0:i)+'@example.invalid',phone:'808555'+String(i).padStart(4,'0'),
  location:'',instagram:'',referral:'',community:'',whyNocturne:'',groupNames:'',
  conductAck:true,selectionAck:true,privacyAck:true,marketingOptIn:i%2===0
}));
function seal(records,exportedAt=new Date().toISOString()) {
  const doc={schema,sourceEvent:'nocturne-2026-09-06',exportedAt,count:records.length,records};
  const key=purpose=>createHmac('sha256',secret).update(schema+'/'+purpose).digest();
  const iv=randomBytes(12),enc=createCipheriv('aes-256-gcm',key('encryption'),iv);
  enc.setAAD(Buffer.from(schema));
  const c=Buffer.concat([enc.update(gzipSync(JSON.stringify(doc))),enc.final()]);
  const payload=Buffer.concat([iv,enc.getAuthTag(),c]).toString('base64url');
  return {schema,payload,signature:createHmac('sha256',key('signature')).update(payload).digest('hex')};
}
async function post(body,auth=session,site=origin) {
  const req=new Request(origin+'/api/admin/request-archive',{method:'POST',body:JSON.stringify(body),
    headers:{origin:site,'content-type':'application/json',cookie:'wildones_admin='+auth}});
  const r=await handler(req);
  return {code:r.status,...await r.json()};
}
const envelope=seal(rows);
test('reject tampering, stale snapshots, duplicate source IDs and extra fields',()=>{
  for(const e of [{...envelope,payload:envelope.payload+'x'},seal(rows,'2025-01-01T00:00:00Z'),
    seal([rows[0],rows[0]]),seal([{...rows[1],ticketId:'not allowed'}]),seal([])])
    assert.throws(()=>openRequestExport(e,secret));
});
test('session, origin, production and import flags remain required',async()=>{
  const body={action:'dry-run',envelope};
  assert.equal((await post(body,'')).code,403);
  assert.equal((await post(body,session,'https://other.invalid')).code,403);
  globalThis.Netlify.context.deploy.context='deploy-preview';
  assert.equal((await post(body)).code,403);
  globalThis.Netlify.context.deploy.context='production';
  process.env.WILDONES_LEGACY_IMPORT_ENABLED='false';
  assert.equal((await post(body)).code,403);
  process.env.WILDONES_LEGACY_IMPORT_ENABLED='true';
});
test('full dry review required, create once, verify all records and never modify identities',async()=>{
  const a=await post({action:'dry-run',offset:0,envelope});
  assert.equal(a.code,200);
  assert.deepEqual(a.counts,{pending:7,shortlist:7,approved:7,declined:6});
  assert.equal(a.contacts.sharedContact,2);
  assert.equal(a.nextOffset,25);
  assert.equal(JSON.stringify(a).includes('@example.invalid'),false);
  const b=await post({action:'dry-run',offset:25,envelope});
  assert.equal(b.nextOffset,null);
  const apply={action:'apply',confirm:a.digest,envelope,proofs:[a.proof,b.proof]};
  assert.equal((await post({...apply,proofs:[a.proof]})).code,409);
  assert.equal((await post({...apply,proofs:[b.proof,a.proof]})).code,409);
  assert.equal((await post(apply,createAdminSession())).code,409);
  assert.equal((await post({...apply,confirm:'wrong'})).code,409);
  assert.equal((await post({action:'browse'})).total,0);
  assert.ok([...stores.values()].every(map=>!map.size));
  assert.equal((await post(apply)).state,'imported');
  assert.equal((await post(apply)).state,'already_imported');
  assert.equal((await post({...apply,envelope:seal(rows.slice(1))})).code,409);
  process.env.WILDONES_LEGACY_IMPORT_ENABLED='false';
  const first=await post({action:'browse'}),last=await post({action:'browse',offset:first.nextOffset});
  assert.deepEqual([...first.records,...last.records],rows);
  assert.equal((await post({action:'browse',query:'declined'})).matches,6);
  assert.equal((await post({action:'browse'},'')).code,403);
  assert.deepEqual([...stores].filter(([,s])=>s.size).map(([k])=>k).sort(),[STORES.audit,'wildones-historical-requests'].sort());
  assert.equal(stores.get(STORES.audit).size,1);
  assert.equal(JSON.stringify([...stores.get(STORES.audit).values()]).includes('@example.invalid'),false);
});
