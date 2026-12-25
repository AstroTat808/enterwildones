import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {randomUUID,createHmac} from 'node:crypto';

test('Synthetic guest journey from CRM to Passport rewards, waiver gate, check-in and pickup',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-04-01T12:00:00Z')});
 const db=new Map(),origin='https://enterwildones.com',eventId='sunveil-2027';
 const key=name=>name+'/';
 function store(name){
  const prefix=key(name);
  return {
   list:({prefix:part='',paginate}={})=>{
    const blobs=[...db.keys()].filter(k=>k.startsWith(prefix+part)).map(k=>({key:k.slice(prefix.length)}));
    return paginate?[{blobs}]:{blobs};
   },
   get:async k=>structuredClone(db.get(prefix+k)?.data??null),
   getWithMetadata:async k=>structuredClone(db.get(prefix+k)??null),
   setJSON:async(k,data,{onlyIfNew,onlyIfMatch}={})=>{
    const old=db.get(prefix+k);
    if(onlyIfNew&&old||onlyIfMatch&&onlyIfMatch!==old?.etag)return {modified:false};
    db.set(prefix+k,{data:structuredClone(data),etag:randomUUID()});return {modified:true};
   }
  };
 }
 const settings=Object.fromEntries(['ADMIN_SESSION','CHECKIN_SESSION','PASSPORT_SESSION','TICKET_ACCESS'].map(k=>['WILDONES_'+k+'_SECRET',randomUUID()]));
 const fixture=globalThis.journey={store,settings,waiver:false,gate:false,seats:0};
 globalThis.Netlify={context:{deploy:{context:'production'}}};
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline rehearsal cannot use external services')});
 const mocks={
  './admin-readiness.mjs':'export async function launchSummary(){f.reads++;return f.summary}',
  './_env.mjs':'export const env=(name,fallback="")=>f.settings[name]??fallback',
  './_blob-store.mjs':'export const blobStore=f.store',
  '@neondatabase/serverless':'export class Pool{};export const neon=()=>async()=>[]',
  './_email-service.mjs':'export const trackedEmail=()=>{throw Error("Mail prohibited")}',
  './admin-request-archive.mjs':'export const readArchive=async()=>({records:[]})',
  './_audit.mjs':'export const writeAudit=async()=>{}',
  './_passport-merge-review.mjs':'export const reviewMerge=async()=>({})',
  './_password-store.mjs':'export const accountSecurityEnabled=()=>true,passwordsEnabled=()=>false,credentialState=async()=>({version:0}),accountAllowed=async u=>u.status==="active",accountHistory=async()=>[],adminAccountAction=()=>{}',
  './_passport-login-evidence.mjs':'export const recordVerifiedPassportLoad=async()=>{}',
  './_passport-cohort.mjs':'export const pilotStep=async()=>{}',
  './_cycle-rewards.mjs':'export const rewardState=async()=>null,claimedEndorsement=async()=>null',
  './_community.mjs':'export const LEGACY_STORE="wildones-legacy-community",communityEnabled=()=>true,legacyFor=async()=>null,legacyRecognitionFor=async()=>null,communityInvitationAllowed=async()=>true',
  './_sales-control.mjs':'export const runtimeEvent=async e=>({...e,ticketSalesOpen:true})',
  './_admission-inventory.mjs':'export const issueCompAdmission=async()=>({alreadyIssued:f.seats++>0})',
  './_waiver-evidence.mjs':'export const waiverGate=async()=>({ready:f.waiver,baseSigned:f.waiver})',
  './_google-wallet.mjs':'export const googleWalletConfig=()=>({enabled:false})',
  './_wallet-activity.mjs':'export const recordWalletActivity=async()=>{}',
  './_sales-exception.mjs':'export const admissionReadiness=async()=>f.gate',
  './_payments.mjs':'export const loadApplication=(e,id)=>f.store("wildones-applications").get(e+"/"+id),loadTicket=(e,id)=>f.store("wildones-tickets").get(e+"/"+id)'
 };
 const hook=registerHooks({resolve(spec,ctx,next){
  if(Object.hasOwn(mocks,spec))return {url:'data:text/javascript,'+encodeURIComponent('const f=globalThis.journey;'+mocks[spec]),shortCircuit:true};
  return next(spec,ctx);
 }});
 t.after(()=>{hook.deregister();delete globalThis.journey;delete globalThis.Netlify});
 const mod=name=>import('../netlify/functions/'+name+'.mjs');
 const {STORES}=await mod('_stores'),{listEvents}=await mod('_events');
 const {default:admin}=await mod('admin-users'),{default:passport}=await mod('passport');
 const {default:claim}=await mod('passport-benefit'),{default:gate}=await mod('check-in');
 const a={userId:'guestA',email:'a@example.test',fullName:'Fixture A',status:'active'};
 const b={...a,userId:'guestB',email:'b@example.test',fullName:'Fixture B'};
 for(const u of [a,b])await store(STORES.users).setJSON(u.userId,u);
 const id=a.userId;
 for(const e of listEvents({includeHidden:true}).slice(0,2)){
  const row={eventId:e.eventId,ticketId:'t'+e.eventId,userId:id,checkedInAt:e.startsAt,status:'checked_in',ticketSource:'comp'};
  for(const name of [STORES.checkins,STORES.tickets])await store(name).setJSON(e.eventId+'/'+row.ticketId,row);
 }
 await store(STORES.payments).setJSON('halora-2027/cs_live_synthetic',{eventId:'halora-2027',paymentId:'cs_live_synthetic',userId:id,currency:'usd',status:'paid',amountTotal:40000,paidAt:'2027-03-20T20:00:00Z'});
 const app={applicationId:'app',eventId,userId:id,email:a.email,fullName:a.fullName,status:'approved'};
 await store(STORES.applications).setJSON(eventId+'/app',app);
 await store(STORES.invitations).setJSON(eventId+'/invite',{...app,invitationId:'invite',status:'redeemed',maxTickets:1});
 const session=(await mod('_admin-auth')).createAdminSession();
 const csrf=createHmac('sha256',session).update('wildones:user-management:v1').digest('hex');
 const request=(path,cookie,body)=>new Request(origin+path,{method:body?'POST':'GET',headers:{cookie,origin,'sec-fetch-site':'same-origin','content-type':body instanceof URLSearchParams?'application/x-www-form-urlencoded':'application/json'},body:body instanceof URLSearchParams?body:JSON.stringify(body)});
 const post=async fields=>{
  const res=await admin(request('/admin/users','wildones_admin='+session,new URLSearchParams({csrf,...fields})));
  const html=await res.text();assert.equal(res.status,200,html.slice(-360));return html;
 };
 assert.match(await post({action:'crm',user:id,tags:'regular',revision:'',note:'Staff-only fixture'}),/Saved privately/);
 const auth=await mod('_passport-auth'),cookie=u=>auth.passportCookie(auth.createPassportSession(u)).split(';')[0];
 // Exercise the real protected GET, including the missing-evidence path.
 const dashboard='/admin/users?launch=1',adminCookie='wildones_admin='+session;
 fixture.reads=0;
 const saved=structuredClone(db);
 for(const viewer of ['',cookie(a)]){
  assert.equal((await admin(request(dashboard,viewer))).status,401);
 }
 globalThis.Netlify.context.deploy.context='deploy-preview';
 assert.equal((await admin(request(dashboard,adminCookie))).status,403);
 globalThis.Netlify.context.deploy.context='production';
 assert.equal(fixture.reads,0);
 const unknown=await admin(request(dashboard,adminCookie));
 assert.equal(unknown.status,200);
 assert.match(await unknown.text(),/Release<strong>Unknown/);
 fixture.summary={release:{ready:false,sha:'offline-fixture'},salesOpen:false,
   gates:[{label:'Entry evidence',status:'deferred',detail:'Offline only'}],
   operations:{decisions:{eventDay:{go:false,summary:'Evidence missing'}}}};
 const report=await admin(request(dashboard,adminCookie));
 assert.equal(report.status,200);
 assert.match(report.headers.get('cache-control'),/no-store/);
 const html=await report.text();
 assert.match(html,/Release<strong>Pending/);
 assert.match(html,/Entry evidence/);
 assert.match(html,/Event admission<strong>Blocked/);
 assert.match(html,/Passport identity/);
 assert.doesNotMatch(html,/Fixture [AB]|@example[.]test|Staff-only fixture|cs_live_synthetic|<form\b/i);
 assert.equal(fixture.reads,2);
 assert.deepEqual(db,saved);
 const view=async u=>(await passport(request('/api/passport',cookie(u)))).json();
 const before=await view(a);
 assert.equal(before.loyalty.tier,'Champion');assert.ok(before.awards.some(x=>x.tier==='Champion'));
 assert.ok(!JSON.stringify(before).includes('Staff-only fixture'));
 const issue=async kind=>{
  const form={eventId,kind,item:kind==='merch'?'Pin':'',limit:1,min:2};
  const preview=await post({...form,action:'previewAwards'});
  const version=preview.match(/name="version" value="([^"]+)"/)?.[1];assert.ok(version,preview.slice(-310));
  await post({...form,action:'publishAwards',version,confirm:'ISSUE REWARDS',reason:'Offline synthetic test'});
 };
 const redeem=(u,kind)=>claim(request('/api/passport/benefit',cookie(u),{eventId,kind}));
 await issue('admission');await issue('merch');
 assert.equal((await view(b)).benefits.length,0);assert.equal((await redeem(b,'admission')).status,403);
 assert.deepEqual((await Promise.all([redeem(a,'admission'),redeem(a,'admission')])).map(r=>r.status).sort(),[200,409]);
 assert.equal(fixture.seats,1);
 await issue('vip');
 for(const kind of ['vip','merch'])assert.equal((await redeem(a,kind)).status,200);
 const {claimKey}=await mod('_benefits'),{rewardStore}=await mod('_reward-rules');
 const pickup=await store(rewardStore).getWithMetadata(claimKey(eventId,'merch',id));
 await post({action:'pickup',user:id,kind:'merch',eventId,version:pickup.etag,confirm:'PICKED UP'});
 const wallet=await view(a);
 assert.equal(wallet.benefits.filter(x=>x.status==='redeemed').length,3);
 const ticket=wallet.realms.find(r=>r.event.eventId===eventId).ticket;
 const {createCheckinSession,checkinCookie}=await mod('_checkin-auth');
 const {makeScanToken}=await mod('_ticket-token');
 t.mock.timers.setTime(Date.parse('2027-06-19T15:30:00-10:00'));
 const token=makeScanToken({eventId,ticketId:ticket.ticketId,userId:id});
 const scan=async()=> (await gate(request('/api/check-in',checkinCookie(createCheckinSession(eventId)).split(';')[0],{token}))).json();
 assert.equal((await scan()).result,'waiver_required');
 fixture.waiver=true;assert.equal((await scan()).result,'retry');
 fixture.gate=true;const result=await scan();assert.equal(result.result,'valid');assert.match(result.staffAlert,/VIP/);
 assert.equal((await scan()).result,'already_used');
 assert.equal((await view(a)).cycle.completed,3);
});

test('Launch dashboard keeps deferred items visible and fails closed on missing evidence',async()=>{
 const {launchDashboard}=await import('../netlify/functions/_launch-dashboard.mjs');
 const unavailable=launchDashboard(null,null,null,[]);
 assert.match(unavailable,/Launch evidence/);assert.match(unavailable,/Unknown/);
 const state={release:{ready:true,sha:'abc'},salesOpen:true,operations:{decisions:{eventDay:{go:false,summary:'Door scan needed'}}},gates:[
  {label:'Door scan',status:'deferred',detail:'<script>test</script>',href:'https://untrusted.example'},
  {label:'Production QA',status:'passed',href:'/admin/launch'},
  {label:'Apple Wallet',status:'optional',href:'/admin/wallet'}]};
 const html=launchDashboard(state,{missing:[],profiles:[],ambiguous:0,policy:{email:false}},[],[{name:'AUREVA',open:true}]);
 assert.match(html,/Ticket sales<strong>Open/);assert.match(html,/Event admission<strong>Blocked/);
 assert.match(html,/deferred/);assert.match(html,/Needs attention · 2/);
 assert.doesNotMatch(html,/untrusted.example|<script>/);
 assert.match(html,/Verified · 4/);
});
