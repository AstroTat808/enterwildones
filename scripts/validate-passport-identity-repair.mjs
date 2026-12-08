import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const mock='export const getStore=name=>globalThis.__identityStore(name); export const getDeployStore=getStore;';
registerHooks({resolve(specifier,context,next){if(specifier==='@netlify/blobs')return{url:'data:text/javascript,'+encodeURIComponent(mock),shortCircuit:true};return next(specifier,context);}});
const maps=new Map(),writes=[];
const mapFor=name=>{if(!maps.has(name))maps.set(name,new Map());return maps.get(name);};
let failRead=false,failAudit=false,race=false;
globalThis.__identityStore=name=>({
  async get(key,opts){if(failRead&&name==='wildones-users')throw Error('synthetic storage failure');return mapFor(name).has(key)?structuredClone(mapFor(name).get(key)):null;},
  async setJSON(key,value,opts={}){if(name==='wildones-audit'&&failAudit)throw Error('synthetic audit failure');if(name==='wildones-user-indexes'&&race){race=false;mapFor(name).set(key,{userId:'usr_'+'b'.repeat(32)});}if(opts.onlyIfNew&&mapFor(name).has(key))return{modified:false};writes.push({name,key,opts});mapFor(name).set(key,structuredClone(value));return{modified:true};}
});
globalThis.Netlify={context:{deploy:{context:'production'}}};
process.env.WILDONES_ADMIN_KEY='synthetic-admin-key';
process.env.WILDONES_ADMIN_SESSION_SECRET='synthetic-admin-session-secret';
const {STORES,emailIndexKey,eventKey,phoneIndexKey,sha256}=await import('../netlify/functions/_stores.mjs');
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
const {findUserByEmail}=await import('../netlify/functions/_passport-auth.mjs');
const {inspectPassportIdentity}=await import('../netlify/functions/_passport-identity-repair.mjs');
const {default:handler}=await import('../netlify/functions/admin-passport-identity.mjs');
const email='guest@example.invalid',id='usr_'+sha256(email).slice(0,32),phone='8085550101',eventId='aureva-2026',appId='app_'+sha256(eventId+'|'+email).slice(0,32);
const user={userId:id,email,phone,status:'active',fullName:'Synthetic guest'};
const app={applicationId:appId,eventId,userId:id,email,phone,status:'approved'};
const users=mapFor(STORES.users),indexes=mapFor(STORES.userIndexes),apps=mapFor(STORES.applications);
const tickets=mapFor(STORES.tickets),payments=mapFor(STORES.payments);
users.set(id,user);indexes.set(phoneIndexKey(phone),{userId:id});apps.set(eventKey(eventId,appId),app);
tickets.set('unchanged-ticket',{userId:id,status:'paid'});payments.set('unchanged-payment',{userId:id,status:'paid'});
const protectedSnapshot=()=>JSON.stringify([users,apps,tickets,payments].map(m=>[...m]));
const original=protectedSnapshot();
const base='https://enterwildones.com',path='/admin/passport-identity';
const session=createAdminSession(),body={action:'repair',email,expectedUserId:id,confirmation:'REPAIR EMAIL INDEX'};
const req=(data,options={})=>new Request((options.url||base)+path,{
  method:data?'POST':'GET',headers:{...(options.anon?{}:{cookie:'wildones_admin='+encodeURIComponent(session)}),...(data?{'Content-Type':'application/json',origin:options.origin??base}:{}),...options.headers},...(data?{body:JSON.stringify(data)}:{})
});
assert.equal((await handler(req(null,{anon:true}))).status,401);
assert.equal((await handler(req(body,{anon:true}))).status,401);
assert.equal((await handler(req(body,{origin:'https://foreign.example'}))).status,403);
assert.equal((await handler(req(body,{url:'https://deploy-preview.example'}))).status,403);
globalThis.Netlify.context.deploy.context='deploy-preview';
assert.equal((await handler(req(body))).status,403);
globalThis.Netlify.context.deploy.context='production';
assert.equal((await handler(req({...body,confirmation:'wrong'}))).status,403);
assert.equal((await handler(req({...body,expectedUserId:'usr_'+'a'.repeat(32)}))).status,409);
assert.equal(indexes.has(emailIndexKey(email)),false);
const diagnostic=await handler(req({action:'diagnose',email}));assert.equal(diagnostic.status,200);
const html=await diagnostic.text();assert.match(html,/missing_email_index/);assert.match(html,/Restore existing email index/);assert.ok(!html.includes(phone));assert.equal(indexes.has(emailIndexKey(email)),false);
assert.equal(await findUserByEmail(email),null);
failRead=true;assert.equal((await handler(req(body))).status,503);
// The public lookup must reach the user store to exercise its read failure.
indexes.set(emailIndexKey(email),{userId:id});await assert.rejects(()=>findUserByEmail(email));indexes.delete(emailIndexKey(email));failRead=false;
failAudit=true;assert.equal((await handler(req(body))).status,503);assert.equal(indexes.has(emailIndexKey(email)),false);failAudit=false;
indexes.set(phoneIndexKey(phone),{userId:'usr_'+'a'.repeat(32)});assert.equal((await handler(req(body))).status,409);indexes.set(phoneIndexKey(phone),{userId:id});
apps.set(eventKey(eventId,appId),{...app,userId:'usr_'+'a'.repeat(32)});assert.equal((await handler(req(body))).status,409);apps.set(eventKey(eventId,appId),app);
users.set(id,{...user,status:'disabled'});assert.equal((await handler(req(body))).status,409);users.set(id,user);
apps.delete(eventKey(eventId,appId));assert.equal((await handler(req(body))).status,409);apps.set(eventKey(eventId,appId),app);
race=true;assert.equal((await handler(req(body))).status,409);assert.equal(indexes.get(emailIndexKey(email)).userId,'usr_'+'b'.repeat(32));
assert.equal((await handler(req(body))).status,409);assert.equal(indexes.get(emailIndexKey(email)).userId,'usr_'+'b'.repeat(32));
indexes.delete(emailIndexKey(email));
const restored=await handler(req(body));assert.equal(restored.status,200);assert.match(await restored.text(),/Email index restored and verified/);
assert.equal(indexes.get(emailIndexKey(email)).userId,id);
assert.equal((await inspectPassportIdentity(email)).status,'email_index_healthy');
assert.deepEqual(await findUserByEmail(email),user);
assert.equal((await handler(req(body))).status,409,'Never overwrite even a healthy index');
assert.equal(protectedSnapshot(),original,'Historical user, application, ticket and payment records must not change');
assert.ok(writes.filter(w=>w.name!==STORES.audit).every(w=>w.name===STORES.userIndexes&&w.key===emailIndexKey(email)&&w.opts.onlyIfNew===true));
const audit=[...mapFor(STORES.audit).values()];assert.ok(audit.some(x=>x.action==='passport.identity_repair_requested'));assert.ok(audit.some(x=>x.action==='passport.identity_repair_verified'));assert.ok(!JSON.stringify(audit).includes(email));
console.log('Passport identity recovery: production and admin boundaries, same-origin confirmation, fail-closed conflicts, conditional writes, durable audit and historical preservation validated.');
