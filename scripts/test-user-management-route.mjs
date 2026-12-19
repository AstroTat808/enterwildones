import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHmac} from 'node:crypto';
// Independent route fixture: no production credentials, databases, emails or mutations.
globalThis.Netlify={context:{deploy:{context:'production'}}};
globalThis.fixtureUser={userId:'usr_fixture',fullName:'<script>alert(1)</script>',preferredName:'Ada',email:'ada@example.test',phone:'8085550123',status:'active'};
globalThis.fixtureWrite=[];
const stubs={
 './_email-service.mjs':'export const trackedEmail=async()=>{throw Error("no live mail")};',
 '@neondatabase/serverless':'export const neon=()=>async()=>[];',
 './_admin-auth.mjs':'export const verifyAdminSession=(s)=>s==="fixture";',
 './_security.mjs':'export const parseCookies=r=>({wildones_admin:r.headers.get("cookie")||""});',
 './_blob-store.mjs':`export const blobStore=name=>({list:()=> (async function*(){yield {blobs:name==='users'? [{key:'usr_fixture'}]:[]};})(),get:async()=>name==='users'?globalThis.fixtureUser:null,getWithMetadata:async()=>({data:globalThis.fixtureUser,etag:'revision'}),setJSON:async(id,row,opts)=>{globalThis.fixtureWrite.push({name,id,row,opts});return {modified:true};}});`,
 './_stores.mjs':`import {createHash} from 'node:crypto';export const STORES=Object.fromEntries(['users','applications','invitations','tickets','payments','entitlements','waivers','checkins','redemptions','emailDeliveries','audit'].map(k=>[k,k]));export const sha256=v=>createHash('sha256').update(v).digest('hex');`,
 './_env.mjs':'export const env=()=>"";',
 './_events.mjs':'export const listEvents=()=>[];',
 './_community.mjs':'export const LEGACY_STORE="legacy";',
 './admin-request-archive.mjs':'export const readArchive=async()=>({records:[],digest:"fixture"});',
 './_audit.mjs':'export const writeAudit=async()=>({});',
 './_password-store.mjs':'export const accountSecurityEnabled=()=>false,accountHistory=async()=>[],adminAccountAction=async()=>{throw Error("disabled")};',
 './_passport-merge-review.mjs':'export const reviewMerge=async()=>({transferAvailable:false});'
};
registerHooks({resolve(spec,context,next){if(context.parentURL?.endsWith('/admin-users.mjs')&&Object.hasOwn(stubs,spec))return {url:'data:text/javascript,'+encodeURIComponent(stubs[spec]),shortCircuit:true};return next(spec,context);}});
const {default:handler}=await import('../netlify/functions/admin-users.mjs');
const url='https://enterwildones.com/admin/users';
const csrf=createHmac('sha256','fixture').update('wildones:user-management:v1').digest('hex');
const get=(path='',cookie='fixture')=>handler(new Request(url+path,{headers:{cookie}}));
const post=(values,origin='https://enterwildones.com')=>handler(new Request(url,{method:'POST',headers:{cookie:'fixture',origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(values)}));
test('authorization, no-store and production only',async()=>{
 assert.equal((await get('','')).status,401);
 globalThis.Netlify.context.deploy.context='deploy-preview';assert.equal((await get()).status,403);globalThis.Netlify.context.deploy.context='production';
 const response=await get();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.match(response.headers.get('content-security-policy'), /script-src https:\/\/enterwildones\.com\/assets\/js\/admin-sidebar\.js https:\/\/enterwildones\.com\/assets\/js\/crm-studio\.js;/);assert.doesNotMatch(response.headers.get('content-security-policy'),/unsafe-eval/);assert.match(await response.text(),/&lt;script&gt;alert/);
});
test('profile, protected edit and export are authenticated and versioned',async()=>{
 const r=await get('?user=usr_fixture');assert.equal(r.status,200);const html=await r.text();assert.match(html,/Update|UPDATE PROFILE/);assert.doesNotMatch(html,/<script>alert/);
 assert.equal((await post({action:'edit',csrf:'wrong'})).status,403);
 assert.equal((await post({action:'edit',csrf,user:'usr_fixture'},'https://evil.test')).status,403);
 const base={action:'edit',csrf,user:'usr_fixture',fullName:'Ada Example',preferredName:'Ada',confirm:'UPDATE PROFILE',reason:'Verified correction'};
 assert.equal((await post({...base,etag:'stale'})).status,409);
 assert.equal(globalThis.fixtureWrite.length,0);
 assert.equal((await post({...base,etag:'revision'})).status,200);
 assert.equal(globalThis.fixtureWrite.length,1);assert.equal(globalThis.fixtureWrite[0].row.email,'ada@example.test');assert.deepEqual(globalThis.fixtureWrite[0].opts,{onlyIfMatch:'revision'});
 const csv=await post({csrf,action:'export'});assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);assert.match(await csv.text(),/ada@example.test/);
});
