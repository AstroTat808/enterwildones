import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const stores=new Map();
globalThis.healthTestStore=name=>{
 if(!stores.has(name))stores.set(name,new Map());
 const m=stores.get(name);
 return {
  get:async key=>m.get(key)??null,
  list:({prefix='',paginate}={})=>{
   const blobs=[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}));
   return paginate?(async function*(){for(let i=0;i<blobs.length;i+=2)yield {blobs:blobs.slice(i,i+2)};})():Promise.resolve({blobs});
  },
  setJSON:async(key,row)=>{m.set(key,row);return {modified:true};}
 };
};
registerHooks({resolve(specifier,context,next){
 if(specifier==='@netlify/blobs')return {shortCircuit:true,url:'data:text/javascript,export const getStore=globalThis.healthTestStore,getDeployStore=getStore'};
 if(specifier==='@neondatabase/serverless')return {shortCircuit:true,url:'data:text/javascript,export const neon=()=>async()=>[],Pool=class{}'};
 return next(specifier,context);
}});
globalThis.Netlify={context:{deploy:{context:'production'}}};
process.env.WILDONES_ADMIN_SESSION_SECRET='fixture-only';
const {directory,scanHealth,campaignReport,saveDailyHealth,HEALTH_STORE}=await import('../netlify/functions/_passport-health.mjs');
const {STORES,emailIndexKey,phoneIndexKey,sha256}=await import('../netlify/functions/_stores.mjs');
const {mailKey}=await import('../netlify/functions/_passport-cohort.mjs');
const handler=(await import('../netlify/functions/admin-passport-health.mjs')).default;
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
const put=(store,key,row)=>globalThis.healthTestStore(store).setJSON(key,row);
test('directory works even with no archive, reads paginated sources and preserves original login',async()=>{
 const user={userId:'u1',fullName:'Sample Guest',status:'active',email:'old@example.invalid',phone:'8085550100'};
 const other={userId:'u2',fullName:'Second Guest',status:'active',email:'second@example.invalid',phone:user.phone};
 await put(STORES.users,'u1',user);await put(STORES.users,'u2',other);
 await put(STORES.userIndexes,emailIndexKey('new@example.invalid'),{userId:'u1',loginOnly:true});
 await put(STORES.userIndexes,emailIndexKey(other.email),{userId:'u2'});
 await put(STORES.userIndexes,phoneIndexKey(user.phone),{userId:'u1'});
 await put('wildones-login-address','u1',{email:'new@example.invalid',version:'verified'});
 await put('wildones-legacy-community','member/u1',{userId:'u1',attendance:'verified'});
 await put('wildones-request-cohort-v1','member/u2',{id:'u2',initial:true});
 const d=await directory();assert.equal(d.people.length,2);assert.equal(d.events.length,4);
 const p=d.people.find(x=>x.id==='u1');assert.equal(p.email,'new@example.invalid');
 assert.equal(p.original,user.email);assert.match(p.realms[3],/2026 migration: verified/);
 const health=await scanHealth();assert.equal(health.score,null);
 assert.equal(health.sources.archive.complete,false);
 assert.ok(health.issues.some(x=>x.reason==='duplicate_phone'));
 await saveDailyHealth(health);const saved=await globalThis.healthTestStore(HEALTH_STORE).get('daily/'+health.at.slice(0,10));
 assert.equal(saved.score,null);assert.equal(saved.issues,undefined);
});
test('campaign report does not interpret provider acceptance as delivery, or automatically release',async()=>{
 const id='u2',key=mailKey('activation',id);
 await put('wildones-request-cohort-v1','outbox/'+key,{at:'2026-01-01'});
 await put(STORES.emailDeliveries,'aureva-2026/send/'+sha256(key),{status:'accepted',providerId:'fixture'});
 const r=await campaignReport();
 assert.equal(r.authorized,false);assert.equal(r.accepted,1);assert.equal(r.delivered,0);
 assert.equal(r.rows[0].state,'accepted');
});
test('health is protected by production admin authentication',async()=>{
 const url='https://enterwildones.com/admin/passport-health';
 assert.equal((await handler(new Request(url))).status,401);
 const response=await handler(new Request(url,{headers:{cookie:'wildones_admin='+createAdminSession()}}));
 assert.equal(response.status,200);assert.match(await response.text(),/Unverified/);
 const preview=await handler(new Request('https://preview.example.invalid/admin/passport-health',{headers:{cookie:'wildones_admin='+createAdminSession()}}));
 assert.equal(preview.status,403);
});
test('genuine sign-in proof remains bound to current address, credential and full Passport load',async()=>{
 const {recordVerifiedEmailLogin,recordVerifiedPassportLoad,verifiedRecentLogin,verifiedPilotLogin,matchesLegacyPilot,LOGIN_EVIDENCE_STORE}=await import('../netlify/functions/_passport-login-evidence.mjs');
 const {identityApproval}=await import('../netlify/functions/_passport-cohort.mjs');
 const email='proof@example.invalid',id='usr_'+sha256(email).slice(0,32),user={userId:id,email,status:'active',fullName:'Proof Guest',phone:'8085550142'};
 const now=Date.now(),at=ms=>new Date(now+ms).toISOString(),address={email:'current@example.invalid',version:'version-one',changedAt:at(-60000)};
 await put(STORES.users,id,user);await put(STORES.userIndexes,emailIndexKey(address.email),{userId:id});await put('wildones-login-address',id,address);
 const pilot={id,proof:identityApproval(user),at:at(-30000)},login={id,at:at(-20000)},loaded={id,at:at(-10000)};
 assert.ok(matchesLegacyPilot(pilot,login,loaded,user,address,0,now));
 assert.ok(!matchesLegacyPilot(pilot,login,loaded,user,{...address,changedAt:at(-15000)},0,now));
 assert.ok(!matchesLegacyPilot(pilot,login,loaded,user,address,1,now));
 assert.ok(!matchesLegacyPilot(pilot,login,loaded,user,address,0,now+86400000));
 assert.ok(!matchesLegacyPilot({...pilot,proof:'invalid'},login,loaded,user,address,0,now));
 assert.equal(await recordVerifiedEmailLogin(user,{loginVersion:'wrong',tokenId:'fixture'}),null);
 assert.equal(await verifiedRecentLogin(user),false);
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),true);
 await put('wildones-login-address',id,{...address,version:'version-two',changedAt:at(-1)});
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),false);
 const proof=await recordVerifiedEmailLogin(user,{loginVersion:'version-two',tokenId:'fixture'});
 assert.ok(proof);assert.equal(await verifiedRecentLogin(user),true);
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),false);
 await recordVerifiedPassportLoad(user,{emailProof:'wrong'});
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),false);
 await recordVerifiedPassportLoad(user,{emailProof:proof});
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),true);
 assert.notEqual((await globalThis.healthTestStore(LOGIN_EVIDENCE_STORE).get(id)).proof,'fixture');
 await put('wildones-login-address',id,{...address,version:'version-three',changedAt:at(0)});
 assert.equal(await verifiedRecentLogin(user),false);
 assert.equal(await verifiedPilotLogin(user,pilot,login,loaded),false);
});
