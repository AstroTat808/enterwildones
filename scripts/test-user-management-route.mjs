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
 './_blob-store.mjs':`export const blobStore=name=>({list:()=> (async function*(){yield {blobs:name==='users'? [{key:'usr_fixture'}]:[]};})(),get:async()=>name==='users'?globalThis.fixtureUser:null,getWithMetadata:async()=>name==='wildones-loyalty-v1'?null:({data:globalThis.fixtureUser,etag:'revision'}),setJSON:async(id,row,opts)=>{globalThis.fixtureWrite.push({name,id,row,opts});return {modified:true};}});`,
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
test('directory renders equivalent desktop rows and labeled mobile cards',async()=>{
 const html=await (await get()).text();
 assert.match(html,/<div class="table user-directory-table">/);
 assert.match(html,/<ul class="user-directory-cards" role="list" aria-label="Guest directory">/);
 assert.match(html,/<li class="user-directory-card">/);
 for(const label of ['Contact','Instagram','Loyalty / 100','Lifetime value','Attendance'])assert.ok(html.includes('<dt>'+label+'</dt>'),label);
 assert.equal((html.match(/href="\/admin\/users\?user=usr_fixture">View profile<\/a>/g)||[]).length,2);
 assert.doesNotMatch(html,/<script>alert/);
});
test('guest profile provides quick navigation and accessible mobile record cards without weakening confirmation',async()=>{
 const r=await get('?user=usr_fixture');assert.equal(r.status,200);const html=await r.text();
 assert.match(html, /class="guest-profile-hero"/);
 assert.match(html, /aria-label="Guest profile sections"/);
 for(const id of ['contact','service','notes','tickets','payments','security','duplicates','activity']){
  assert.ok(html.includes('href="#guest-'+id+'"'),id);
  assert.ok(html.includes('id="guest-'+id+'"'),id);
 }
 assert.match(html, /class="guest-contact"/);
 assert.match(html, /class="table guest-record-table"/);
 assert.match(html, /class="guest-record-cards"/);
 assert.match(html, /pattern="UPDATE PROFILE" required/);
 assert.match(html, /pattern="SAVE GUEST"/);
 assert.doesNotMatch(html, /<script>alert/);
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

test('exclusive window enforces boundaries, live score, identity and staff blocks',async()=>{
 const user=globalThis.fixtureUser,session={userId:user.userId,email:user.email};
 const event={eventId:'fixture',ticketSalesOpen:true},now=Date.now(),general=now+3600000;
 const config='WILDONES_FIXTURE_GENERAL_SALE_AT';
 const data=globalThis.rewardFixtures={payments:[{userId:user.userId,paymentId:'cs_live_fixture',currency:'usd',amountTotal:40000,status:'paid',paidAt:new Date(now-1000).toISOString()}],tickets:[],checkins:[]};
 const mock={
  './_passport-auth.mjs':'export const readVerifiedPassportSession=async()=>null',
  './_blob-store.mjs':`export const blobStore=name=>({list:async function*(){yield {blobs:[]};yield {blobs:(globalThis.rewardFixtures[name]||[]).map((_,i)=>({key:String(i)}))}},get:async key=>globalThis.rewardFixtures[name]?.[key]||null})`,
  './_stores.mjs':stubs['./_stores.mjs'],
  './_events.mjs':`export const listEvents=()=>['a','b'].map(eventId=>({eventId,startsAt:'2026-01-01',endsAt:'2026-01-02'}))`
 };
 const hook=registerHooks({resolve(spec,context,next){if(context.parentURL?.endsWith('/_champion-access.mjs')&&Object.hasOwn(mock,spec))return {url:'data:text/javascript,'+encodeURIComponent(mock[spec]),shortCircuit:true};return next(spec,context)}});
 try{
  const {salePhase,windowAllowed}=await import('../netlify/functions/_champion-access.mjs');
  assert.equal(salePhase(event).phase,'ordinary');
  process.env[config]='invalid';
  assert.equal(await windowAllowed(null,event,user,session),false);
  process.env[config]=new Date(general).toISOString().replace(/\.\d+Z$/,'Z');
  const at=Date.parse(process.env[config]);
  assert.equal(salePhase(event,at-86400001).phase,'waiting');
  assert.equal(salePhase(event,at-86400000).phase,'champion');
  assert.equal(salePhase(event,at).phase,'ordinary');
  assert.equal(salePhase(event,at-36*3600000,{hours:48,access:'Regular'}).phase,'champion');
  assert.equal(salePhase(event,at-3600000,null).phase,'invalid');
  assert.equal(await windowAllowed(null,event,user,session),false);
  for(const eventId of ['a','b']){
   const ticket={eventId,ticketId:eventId,userId:user.userId,checkedInAt:'2026-01-01T01:00:00Z',ticketSource:'comp',status:'checked_in'};
   data.tickets.push(ticket);data.checkins.push(ticket);
  }
  assert.equal(await windowAllowed(null,event,user,session),true);
  assert.equal(await windowAllowed(null,event,user),false);
  assert.equal(await windowAllowed(null,event,user,{...session,userId:'other'}),false);
  data['wildones-crm-v1']={['staff/'+user.userId]:{blocked:true}};
  assert.equal(await windowAllowed(null,event,user,session),false);
  delete data['wildones-crm-v1'];
  data.payments[0].amountRefunded=40000;
  assert.equal(await windowAllowed(null,event,user,session),false);
 }finally{hook.deregister();delete process.env[config];delete globalThis.rewardFixtures}
});

test('dashboard requires a valid session, CSRF, ordered thresholds and current version',async()=>{
 assert.equal((await get('?rewards=1','')).status,401);
 const view=await get('?rewards=1');
 assert.equal(view.status,200);
 assert.match(await view.text(),/Minimum eligible tier/);
 const form={csrf,action:'rewards',Engaged:'10',Regular:'40',Champion:'85',access:'Regular',hours:'48',email:'off',version:'',reason:'Festival pilot',confirm:'SAVE REWARDS',perkRegular:'Meet the artists'};
 const before=globalThis.fixtureWrite.length;
 for(const [patch,status] of [[{csrf:''},403],[{hours:'0'},400],[{Champion:'40'},400],[{confirm:''},400],[{version:'outdated'},409]]){
  assert.equal((await post({...form,...patch})).status,status);
 }
 assert.equal(globalThis.fixtureWrite.length,before);
 assert.equal((await post(form)).status,200);
 const {opts,row}=globalThis.fixtureWrite.at(-1);
 assert.equal(opts.onlyIfNew,true);
 assert.equal(row.email,false);
 assert.equal(row.hours,48);
 assert.equal(row.benefits.Regular,'Meet the artists');
 assert.equal(row.history[0].previous.Champion,75);
});

test('notification worker seeds quietly, checks opt-outs, sends only once and requires presale eligibility',async()=>{
 const {rules,defaults}=await import('../netlify/functions/_reward-rules.mjs');
 const policy=rules({...defaults,email:true}),user=globalThis.fixtureUser;
 const p={id:user.userId,email:user.email,status:'active',applications:[{marketingOptIn:true,email:user.email}],history:[],duplicates:[],payments:[],tickets:[],loyalty:{tier:'Regular',presale:false}};
 const db=new Map([['wildones-loyalty-v1/settings',policy]]);
 const f=globalThis.noticeTest={p,user,db,mail:[],events:[{eventId:'fixture',name:'Test realm',startsAt:'2099-01-01'}],active:false,snapshot:{policy,profiles:[p],missing:[],blocked:new Set()}};
 const mocks={
  './admin-users.mjs':'export const snapshot=async()=>f.snapshot',
  './_env.mjs':'export const env=()=>"test"',
  './_stores.mjs':'export const STORES={ticketIndexes:"tickets"},eventKey=(id,key)=>id+key',
  './_blob-store.mjs':`export const blobStore=name=>({get:async key=>f.db.get(name+'/'+key),setJSON:async(key,v,opts)=>{const k=name+'/'+key;if(opts?.onlyIfNew&&f.db.has(k))return {modified:false};f.db.set(k,v);return {modified:true}}})`,
  './_events.mjs':'export const listEvents=()=>f.events',
  './_sales-control.mjs':'export const runtimeEvent=async e=>e',
  './_password-store.mjs':'export const accountSecurityEnabled=()=>true,accountAllowed=async()=>true',
  './_passport-auth.mjs':'export const loginUser=async()=>f.user',
  './_email-service.mjs':'export const trackedEmail=async m=>{f.mail.push(m);return {sent:true}}',
  './_champion-access.mjs':'export const salePhase=()=>({phase:f.active?"champion":"ordinary"}),guestLoyalty=async()=>({score:f.p.loyalty,eligible:f.p.loyalty.presale})',
  './_checkout-access.mjs':'export const findRedeemedInvitationForUser=async()=>f.invite',
  './_community.mjs':'export const communityEnabled=()=>false,currentMembership=async()=>null,communityInvitationAllowed=async()=>true',
  './_cycle-rewards.mjs':'export const claimedEndorsement=async()=>null'
 };
 const hook=registerHooks({resolve(spec,ctx,next){
  if(ctx.parentURL?.endsWith('/loyalty-notifications.mjs')&&Object.hasOwn(mocks,spec))return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('const f=globalThis.noticeTest;'+mocks[spec])};
  return next(spec,ctx);
 }});
 try{
  const {default:run}=await import('../netlify/functions/loyalty-notifications.mjs');
  await run();assert.equal(f.mail.length,0);
  p.loyalty={tier:'Champion',presale:true};
  p.applications[0].marketingOptIn=false;await run();assert.equal(f.mail.length,0);
  p.applications[0].marketingOptIn=true;await Promise.all([run(),run()]);
  assert.equal(f.mail.length,1);assert.match(f.mail[0].subject,/Champion/);
  for(const key of db.keys())if(key.includes('/daily/'))db.delete(key);
  f.active=true;await run();assert.equal(f.mail.length,1);
  f.invite={status:'redeemed'};await run();await run();
  assert.equal(f.mail.length,2);assert.match(f.mail[1].subject,/early access/);
 }finally{hook.deregister();delete globalThis.noticeTest}
});

test('Passport benefit endpoint checks identity and inventory, preserves waiver and paid add-ons',async()=>{
 const {batchKey,claimKey}=await import('../netlify/functions/_benefits.mjs');
 const id='guest',eventId='realm',user={userId:id,email:'a@example.test',status:'active'};
 const f=globalThis.benefitFixture={db:new Map(),user,session:user,allocations:0,full:true};
 const store=(n,k,v)=>f.db.set(n+'/'+k,v);
 const loyalty='wildones-loyalty-v1';
 store('users',id,user);
 const invite={userId:id,invitationId:'i',eventId,applicationId:'a',status:'redeemed'};
 store('invitations','realm/i',invite);
 store('applications','realm/a',{eventId,userId:id,status:'approved'});
 for(const kind of ['admission','merch','vip'])store(loyalty,batchKey(eventId,kind),{eventId,kind,winners:[id]});
 const mocks={
 './_blob-store.mjs':`export const blobStore=n=>({get:async k=>f.db.get(n+'/'+k),getWithMetadata:async k=>({etag:'v',data:f.db.get(n+'/'+k)}),delete:async k=>f.db.delete(n+'/'+k),setJSON:async(k,v,opts)=>{if(opts?.onlyIfNew&&f.db.has(n+'/'+k))return {modified:false};f.db.set(n+'/'+k,v);return {modified:true}}})`,
 './_stores.mjs':'export const STORES={users:"users",tickets:"tickets",ticketIndexes:"indexes",applications:"applications",invitations:"invitations"},eventKey=(e,k)=>e+"/"+k',
 './_passport-auth.mjs':'export const readVerifiedPassportSession=async()=>f.session',
 './_password-store.mjs':'export const accountAllowed=async()=>true',
 './_security.mjs':'export const sameOrigin=()=>true',
 './_response.mjs':'export const json=(o,status=200)=>Response.json(o,{status}),readBody=req=>req.json()',
 './_events.mjs':'export const getEvent=eventId=>({eventId,startsAt:"2099-01-01",endsAt:"2099-01-02",ticketSalesOpen:true})',
 './_sales-control.mjs':'export const runtimeEvent=async e=>e',
 './_champion-access.mjs':'export const windowAllowed=async()=>true',
 './_checkout-access.mjs':'export const findRedeemedInvitationForUser=async()=>f.db.get("invitations/realm/i")',
 './_community.mjs':'export const communityInvitationAllowed=async()=>true',
 './_admission-inventory.mjs':'export const issueCompAdmission=async()=>{if(f.full)throw {code:"SOLD_OUT"};f.allocations++;return {alreadyIssued:false}}',
 './_ticket-token.mjs':'export const makeTicketId=()=>"ticket"',
 './_audit.mjs':'export const writeAudit=async()=>{}'
 };
 const hook=registerHooks({resolve(spec,ctx,next){
  if(ctx.parentURL?.endsWith('/passport-benefit.mjs')&&Object.hasOwn(mocks,spec))return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('const f=globalThis.benefitFixture;'+mocks[spec])};
  return next(spec,ctx);
 }});
 try{
  const {default:handler}=await import('../netlify/functions/passport-benefit.mjs');
  const run=async kind=>(await handler(new Request('https://enterwildones.com/api/passport/benefit',{method:'POST',body:JSON.stringify({kind,eventId,userId:'other'})}))).status;
  f.session=null;assert.equal(await run('admission'),401);f.session=user;
  assert.equal(await run('vip'),409);
  assert.equal(await run('admission'),409);assert.equal(f.allocations,0);
  f.full=false;
  assert.deepEqual((await Promise.all([run('admission'),run('admission')])).sort(),[200,409]);
  assert.equal(f.allocations,1);
  const ticket=f.db.get('tickets/realm/ticket');
  assert.equal(ticket.waiverSignedAt,null);assert.equal(ticket.ticketSource,'comp');assert.equal(ticket.userId,id);
  assert.equal(await run('vip'),200);assert.equal(f.db.get('tickets/realm/ticket').loyaltyVip,true);
  assert.equal(f.db.get('tickets/realm/ticket').passType,undefined);
  assert.equal(await run('merch'),200);assert.equal(await run('merch'),409);
  assert.equal(f.db.get(loyalty+'/'+claimKey(eventId,'merch',id)).status,'pickup');
 }finally{hook.deregister();delete globalThis.benefitFixture}
});
