import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { LEGACY_EVENT,foundingRecognition,legacySourceClaimMatches } from '../netlify/functions/_community-policy.mjs';
import {buildPeopleTimeline} from '../netlify/functions/_people-timeline.mjs';
import {buildLifetimeSpending,guestHistoryCSV} from '../netlify/functions/_people-report.mjs';
import {buildFoundingApplePass,buildFoundingGoogleObject,foundingSerial} from '../netlify/functions/_founding-membership.mjs';
import {walletFounding} from '../netlify/functions/_community-policy.mjs';
import { buildPeopleDirectory,pagePeople } from '../netlify/functions/_people-directory.mjs';
import { createAdminSession } from '../netlify/functions/_admin-auth.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex'),digest='c'.repeat(64);
const archive={records:Array.from({length:150},(_,i)=>({sourceId:'request-'+i,fullName:'Synthetic Guest '+i,email:'guest'+i+'@example.invalid',phone:String(8085550000+i),status:i<118?'approved':i<147?'pending':'declined'})),importedAt:'2026-12-20T00:00:00Z'};
const member=i=>({userId:'user-'+i,sourceId:'request-'+i,sourceEvent:LEGACY_EVENT,exportDigest:digest,
  attendance:i<22?'verified':'not_verified',ticketId:i<22?'ticket-'+i:null,
  checkedInAt:i<22?'2026-09-07T02:00:00Z':null,revokedAt:null});
const directory={people:Array.from({length:120},(_,i)=>({id:'user-'+i,name:'Synthetic Guest '+i,status:'active',email:'guest'+i+'@example.invalid',phone:String(8085550000+i),realms:['Ticket paid','','','']})),
  events:['AUREVA','HALORA','SUNVEIL','NOCTURNE'],primary:'user-118',secondary:'user-119',
  legacy:Array.from({length:118},(_,i)=>({key:'member/user-'+i,row:member(i)}))};
const claims=directory.legacy.map(({row:r})=>({key:'source/'+hash(r.sourceId),row:{userId:r.userId,sourceId:r.sourceId,exportDigest:r.exportDigest}}));
test('all 150 historical records, 118 memberships, 22 founders, and the explicit display group reconcile without merging contacts',()=>{
  const model=buildPeopleDirectory(directory,archive,claims);
  assert.deepEqual(model.summary.decisions,{approved:118,pending:29,shortlist:0,declined:3});
  assert.equal(model.summary.applications,150);assert.equal(model.summary.passportRecords,120);
  assert.equal(model.summary.passportEntries,119);assert.equal(model.summary.directoryEntries,151);
  assert.equal(model.summary.linkedRequests,118);assert.equal(model.summary.archiveOnly,32);
  assert.equal(model.summary.memberships,118);assert.equal(model.summary.founding,22);assert.equal(model.summary.sourceExceptions,0);
  assert.equal(model.rows.flatMap(r=>r.requests).length,150);
  assert.equal(new Set(model.rows.flatMap(r=>r.requests).map(r=>r.sourceId)).size,150);
  assert.equal(model.rows.find(r=>r.key==='passport:user-118').accounts.length,2);
  assert.equal(pagePeople(model,{filter:'pending'}).total,29);
  assert.equal(pagePeople(model,{filter:'declined'}).total,3);
  assert.equal(pagePeople(model,{filter:'founding'}).total,22);
  assert.equal(pagePeople(model,{filter:'archive-only'}).total,32);
  assert.equal(pagePeople(model,{query:'request-149'}).total,1);
  assert.equal(pagePeople(model,{query:'(808) 555-0000'}).total,1);
  const first=pagePeople(model,{filter:'pending'}),second=pagePeople(model,{filter:'pending',offset:first.nextOffset});
  assert.equal(first.rows.length,25);assert.equal(second.rows.length,4);
  assert.equal(new Set([...first.rows,...second.rows].map(r=>r.key)).size,29);
});
test('a shared contact does not merge unlinked historical records; mismatched signed claims fail closed',()=>{
  const copy=structuredClone(archive);copy.records[149].email=copy.records[0].email;
  const broken=structuredClone(claims);broken[1].row.userId='user-2';
  const model=buildPeopleDirectory(directory,copy,broken);
  assert.equal(model.summary.linkedRequests,117);assert.equal(model.summary.sourceExceptions,1);
  assert.ok(model.rows.find(r=>r.key==='request:request-149').sharedContact);
  assert.ok(model.rows.find(r=>r.key==='passport:user-0').sharedContact);
  assert.equal(model.rows.find(r=>r.key==='request:request-1').requests[0].sourceId,'request-1');
  assert.ok(model.rows.find(r=>r.key==='passport:user-1').review);
  assert.equal(model.rows.find(r=>r.key==='passport:user-1').memberships.length,0);
  assert.throws(()=>buildPeopleDirectory(directory,{records:[copy.records[0],copy.records[0]]},claims));
  assert.throws(()=>pagePeople(model,{filter:'unrecognized'}));assert.throws(()=>pagePeople(model,{offset:-1}));
});
test('only an active owner with matching historical source claim and actual verified attendance receives the display-only badge',()=>{
  const r=member(0),c=claims[0].row,u={userId:r.userId,status:'active'};
  assert.equal(legacySourceClaimMatches(u.userId,r,c),true);
  assert.deepEqual(foundingRecognition(u,r,c),{founding:true,eventId:LEGACY_EVENT,checkedInAt:r.checkedInAt});
  for(const attempt of [[{...u,userId:'another'},r,c],[{...u,status:'suspended'},r,c],[u,{...r,revokedAt:'2026-12-20'},c],
   [u,{...r,attendance:'not_verified'},c],[u,{...r,checkedInAt:'2027-01-01'},c],[u,{...r,ticketId:null},c],[u,r,null],[u,r,{...c,sourceId:'wrong'}],[u,r,{...c,exportDigest:'e'.repeat(64)}]]){
    assert.equal(foundingRecognition(...attempt),null);
  }
});
test('timeline preserves chronological records, source ownership, verification and undated evidence without duplicate events',()=>{
  const model=buildPeopleDirectory(directory,archive,claims),entry=model.rows.find(r=>r.key==='passport:user-0');
  const event={eventId:'fixture-event',name:'Fixture Realm',startsAt:'2027-01-01T00:00:00Z',endsAt:'2027-01-02T00:00:00Z'};
  const t={eventId:event.eventId,userId:'user-0',ticketId:'t-1',paymentId:'cs_live_fixture',status:'checked_in',issuedAt:'2026-12-21T00:00:00Z',checkedInAt:'2027-01-01T01:00:00Z'};
  const rec=(id,row)=>({key:event.eventId+'/'+id,row:{eventId:event.eventId,userId:'user-0',...row}});
  const check=rec(t.ticketId,{ticketId:t.ticketId,checkedInAt:t.checkedInAt});
  const payment=rec(t.paymentId,{paymentId:t.paymentId,amountTotal:5500,currency:'usd',status:'paid',paidAt:'2026-12-21T00:00:00Z'});
  const data={tickets:[rec(t.ticketId,t)],checkins:[check,check],payments:[payment,payment,
     rec('cs_test_fixture',{paymentId:'cs_test_fixture',status:'refunded',amountTotal:100,currency:'usd',updatedAt:'2026-12-22T00:00:00Z'}),
     rec('cs_live_wrong',{userId:'user-1',paymentId:'cs_live_wrong',status:'paid'}),
     rec('cs_live_conflict',{paymentId:'cs_live_conflict',ticketId:'t-other',status:'paid'})],
    applications:[rec('app-1',{applicationId:'app-1',status:'approved',createdAt:'2026-12-21T00:00:00Z',decidedAt:'2026-12-24T00:00:00Z'})],
    invitations:[],
    cycleAudit:[{audit_id:'1',user_id:'user-0',cycle_id:'fixture',reward_type:'admission_credit',transition:'earned',created_at:'2027-02-01T00:00:00Z'}],
    cycleRewards:[{user_id:'user-0',cycle_id:'fixture',reward_type:'admission_credit',state:'available',earned_at:'2027-02-01T00:00:00Z'}],
    loyalty:[{userId:'user-0',kind:'milestone',tier:'Champion',earned:Date.parse('2027-03-01T00:00:00Z'),status:'earned'}]};
  data.tickets.push(rec('t-other',{ticketId:'t-other',userId:'user-1',status:'paid'}));
  const {events,exceptions}=buildPeopleTimeline(entry,data,[event]);
  assert.equal(exceptions,1);
  assert.equal(events[0].title,'Champion milestone earned');
  assert.equal(events.filter(e=>e.title==='Verified realm attendance').length,1);
  assert.equal(events.filter(e=>e.title==='Verified NOCTURNE attendance').length,1);
  assert.equal(events.filter(e=>e.title==='Purchase recorded').length,1);
  assert.equal(events.filter(e=>e.title==='Master Cycle admission credit · earned').length,1);
  assert.equal(events.find(e=>e.title==='Application decision'&&e.record==='app-1').at,'2026-12-24T00:00:00.000Z');
  assert.equal(events.find(e=>e.record==='cs_test_fixture').mode,'sandbox');
  assert.ok(events.every(e=>e.account!=='user-1'));
  assert.ok(events.slice(events.findIndex(e=>!e.at)).every(e=>e.at===null));
  const archiveOnly=model.rows.find(r=>r.key==='request:request-149');
  assert.ok(buildPeopleTimeline(archiveOnly,data,[event]).events.every(e=>e.category==='Applications'));
  assert.ok(!walletFounding(null));assert.ok(walletFounding(entry.memberships[0].recognition));
});
test('authenticated production People route is read-only, same-origin, private and paginated',async()=>{
  const fixture={directory,archive,claims};globalThis.__peopleTestFixture=fixture;
  const stubs={
    './_passport-health.mjs':'export const directory=async()=>globalThis.__peopleTestFixture.directory; export const allRecords=async()=>globalThis.__peopleTestFixture.claims;',
    './admin-request-archive.mjs':'export const readArchive=async()=>globalThis.__peopleTestFixture.archive;',
    './_community.mjs':'export const LEGACY_STORE="legacy";',
    './_blob-store.mjs':'export const blobStore=()=>({});',
    './_people-timeline-source.mjs':'export const loadPeopleTimeline=async entry=>({events:[{id:entry.key,title:"Fixture history"}],missing:[],exceptions:0});',
    './_guest-intelligence-source.mjs':'export const loadGuestIntelligence=async model=>({rows:[{name:model.rows[0].name,key:model.rows[0].key,realms:[],recognition:[]}],summary:{included:1},missing:[],rosters:{spending:[],loyalty:[],attendance:[]},generatedAt:"2026-12-21T00:00:00Z"});'
  };
  const hook=registerHooks({resolve(name,context,next){
    return context.parentURL?.endsWith('/admin-people.mjs')&&stubs[name]?{url:'data:text/javascript,'+encodeURIComponent(stubs[name]),shortCircuit:true}:next(name,context);
  }});
  const {default:handler}=await import('../netlify/functions/admin-people.mjs');
  process.env.WILDONES_ADMIN_SESSION_SECRET='local-people-test-secret';
  globalThis.Netlify={context:{deploy:{context:'production'}}};
  const url='https://enterwildones.com/admin/people',cookie='wildones_admin='+createAdminSession();
  const post=(body,headers={})=>new Request(url,{method:'POST',headers:{cookie,origin:'https://enterwildones.com','content-type':'application/json',...headers},body:JSON.stringify(body)});
  assert.equal((await handler(new Request(url))).status,401);
  assert.equal((await handler(post({},{cookie:''}))).status,401);
  assert.equal((await handler(post({},{origin:'https://other.invalid'}))).status,403);
  assert.equal((await handler(post({action:'apply'}))).status,400);
  assert.equal((await handler(new Request(url,{headers:{cookie},method:'DELETE'}))).status,405);
  const landing=await handler(new Request(url,{headers:{cookie}}));assert.equal(landing.status,200);
  assert.match(await landing.text(),/id="peopleFilter"/);
  const result=await handler(post({filter:'founding'}));assert.equal(result.status,200);
  assert.match(result.headers.get('cache-control'),/no-store/);assert.equal((await result.json()).total,22);
  assert.equal((await handler(post({action:'timeline',key:'passport:user-0'},{cookie:''}))).status,401);
  assert.equal((await handler(post({action:'timeline',key:'passport:user-0'},{origin:'https://other.invalid'}))).status,403);
  assert.equal((await handler(post({action:'timeline',key:'passport:missing'}))).status,404);
  assert.equal((await handler(post({action:'timeline',key:'passport:user-0',offset:-1}))).status,400);
  const activity=await handler(post({action:'timeline',key:'passport:user-0'}));assert.equal(activity.status,200);assert.equal((await activity.json()).total,1);
  assert.equal((await handler(post({action:'report',key:'passport:user-0'},{cookie:''}))).status,401);
  assert.equal((await handler(post({action:'report',key:'passport:user-0'},{origin:'https://other.invalid'}))).status,403);
  assert.equal((await handler(post({action:'report',key:'passport:missing'}))).status,404);
  const report=await handler(post({action:'report',key:'passport:user-0'}));
  assert.match(report.headers.get('content-type'),/^text\/csv/);assert.match(report.headers.get('cache-control'),/no-store/);
  const csv=await report.text();assert.match(csv,/Synthetic Guest 0/);assert.match(csv,/Fixture history/);assert.doesNotMatch(csv,/Synthetic Guest 1/);
  assert.equal((await handler(post({action:'intelligence'},{cookie:''}))).status,401);
  assert.equal((await handler(post({action:'intelligence'},{origin:'https://other.invalid'}))).status,403);
  assert.equal((await handler(post({action:'intelligence',key:'passport:user-0'}))).status,400);
  assert.equal((await handler(post({action:'intelligence-export'},{cookie:''}))).status,401);
  const intelligence=await handler(post({action:'intelligence'}));assert.equal(intelligence.status,200);
  assert.match(intelligence.headers.get('cache-control'),/no-store/);
  assert.equal((await intelligence.json()).summary.included,1);
  const intelligenceExport=await handler(post({action:'intelligence-export'}));assert.equal(intelligenceExport.status,200);
  assert.match(intelligenceExport.headers.get('content-type'),/^text\/csv/);
  assert.match(await intelligenceExport.text(),/Relative propensity/);
  fixture.archive=null;assert.equal((await handler(post({}))).status,503);
  globalThis.Netlify.context.deploy.context='deploy-preview';assert.equal((await handler(post({}))).status,403);
  hook.deregister();delete globalThis.__peopleTestFixture;delete globalThis.Netlify;delete process.env.WILDONES_ADMIN_SESSION_SECRET;
});

test('lifetime reporting counts canonical live receipts once and separates uncertain and historical payments',()=>{
  const row=(id,fields={})=>({key:'aureva-2026/'+id,row:{paymentId:id,eventId:'aureva-2026',userId:'user-0',purchaseType:'admission',currency:'usd',stripePaymentIntentId:'pi_'+id,status:'paid',amountTotal:15500,...fields}});
  const paid=row('cs_live_paid',{partialRefund:true,settledRefundCents:7500,amountRefunded:7500});
  const refunded=row('cs_live_refunded',{status:'refunded',settledRefundCents:15500,amountRefunded:15500});
  const addOn=row('cs_live_addon',{purchaseType:'addon',amountTotal:2500});
  const conflict=row('cs_live_conflict'),wrongOwner=row('cs_live_other',{userId:'user-1',stripePaymentIntentId:conflict.row.stripePaymentIntentId});
  const records=[paid,paid,refunded,addOn,row('cs_test_1'),row('cs_live_pending',{status:'expired'}),row('cs_live_review',{status:'disputed'}),row('cs_live_unknown',{status:'refunded'}),row('cs_live_duplicate',{status:'duplicate_refunded'}),conflict];
  const s=buildLifetimeSpending(records,[...records,wrongOwner],true);
  assert.equal(s.grossCents,33500);assert.equal(s.settledRefundCents,23000);assert.equal(s.netCents,10500);
  assert.equal(s.paidOrders,2);assert.equal(s.fullyRefundedOrders,1);
  assert.equal(s.excludedSandbox,1);assert.equal(s.excludedPending,1);assert.equal(s.excludedDuplicateRefunds,1);assert.equal(s.reviewRequired,3);
  assert.equal(s.coverage,'partial');
  const csv=guestHistoryCSV({name:'=1+1'},{spending:s,events:[{title:'@formula',record:'private fixture'}],missing:['audit'],exceptions:1});
  assert.ok(csv.includes('"\'=1+1"'));assert.ok(csv.includes('"\'@formula"'));assert.ok(csv.includes('"10500"'));assert.ok(csv.includes('"audit"'));
});
test('founding membership is stable, non-admission and cannot be created with unverified recognition',()=>{
  const recognition={founding:true,eventId:LEGACY_EVENT,checkedInAt:'2026-09-07T02:00:00Z'};
  const input={userId:'founder-fixture',recognition,passTypeIdentifier:'pass.fixture',teamIdentifier:'FIXTURE'};
  const apple=buildFoundingApplePass(input);
  const google=buildFoundingGoogleObject({issuer:'123',classId:'123.founding'},input);
  assert.equal(apple.serialNumber,foundingSerial(input.userId,recognition));
  assert.equal(google.id,'123.'+apple.serialNumber);
  assert.notEqual(apple.serialNumber,foundingSerial('other-fixture',recognition));
  assert.ok(apple.generic);assert.equal(apple.eventTicket,undefined);assert.equal(apple.barcodes,undefined);assert.equal(apple.expirationDate,undefined);
  assert.equal(google.barcode,undefined);assert.equal(google.validTimeInterval,undefined);
  assert.doesNotMatch(JSON.stringify([apple,google]),/founder-fixture|ticket\?token=/);
  for(const invalid of [null,{...recognition,founding:false},{...recognition,checkedInAt:'2027-01-01'}]){
    assert.throws(()=>buildFoundingApplePass({...input,recognition:invalid}));assert.throws(()=>buildFoundingGoogleObject({issuer:'123',classId:'123.founding'},{...input,recognition:invalid}));
  }
});
test('membership route verifies the active signed-in owner, eligibility and origin without reading or issuing admission',async()=>{
  const f=globalThis.__foundingFixture={session:{userId:'fixture-user',email:'fixture@example.invalid'},user:{userId:'fixture-user',email:'fixture@example.invalid',status:'active'},recognition:{founding:true,eventId:LEGACY_EVENT,checkedInAt:'2026-09-07T02:00:00Z'},googleCalls:0,numberCalls:0};
  const stubs={
    'node:fs/promises':'export const readFile=async()=>Buffer.from("synthetic");',
    'passkit-generator':'export class PKPass { constructor(assets){this.assets=assets;} getAsBuffer(){return this.assets["pass.json"];}}',
    './_passport-auth.mjs':'export const readVerifiedPassportSession=async()=>globalThis.__foundingFixture.session;',
    './_blob-store.mjs':'export const blobStore=name=>({get:async()=>{if(name!=="wildones-users")throw Error("Unexpected source");return globalThis.__foundingFixture.user;}});',
    './_community.mjs':'export const legacyFor=async()=>({sourceId:"fixture-source"});export const legacyRecognitionFor=async()=>globalThis.__foundingFixture.recognition;',
    '@neondatabase/serverless':'export const neon=()=>async()=>{const f=globalThis.__foundingFixture;f.numberCalls++;if(f.revokeDuringNumber)f.recognition=null;return [{number:"42"}];};',
    './_apple-wallet.mjs':'export const appleWalletCertificates=()=>({fixture:true});',
    './_google-wallet.mjs':'export const googleWalletConfig=key=>({issuer:"123",classId:"123."+key});export const issueFoundingGoogleWallet=async()=>{globalThis.__foundingFixture.googleCalls++;return "https://pay.google.com/gp/v/save/fixture";}'
  };
  const hook=registerHooks({resolve(name,context,next){
    return context.parentURL?.endsWith('/founding-membership-wallet.mjs')&&stubs[name]?{url:'data:text/javascript,'+encodeURIComponent(stubs[name]),shortCircuit:true}:next(name,context);
  }});
  try{
    const {default:handler}=await import('../netlify/functions/founding-membership-wallet.mjs');
    globalThis.Netlify={context:{deploy:{context:'production'}}};
    process.env.WILDONES_APPLE_PASS_TYPE_ID='pass.fixture';process.env.WILDONES_APPLE_TEAM_ID='FIXTURE';
    const url='https://enterwildones.com/api/wallet/founding-membership';
    const request=(body,headers={})=>new Request(url,{method:'POST',headers:{origin:'https://enterwildones.com','content-type':'application/json',...headers},body:JSON.stringify(body)});
    assert.equal((await handler(request({action:'availability'},{origin:'https://others.invalid'}))).status,403);
    assert.equal((await handler(request({action:'apple',userId:'other'}))).status,400);
    assert.equal((await handler(new Request(url))).status,405);
    f.session=null;assert.equal((await handler(request({action:'apple'}))).status,401);
    f.session={userId:'fixture-user',email:'fixture@example.invalid'};
    f.user.status='suspended';assert.equal((await handler(request({action:'google'}))).status,401);
    f.user.status='active';const recognition=f.recognition;f.recognition=null;
    assert.equal((await handler(request({action:'apple'}))).status,403);
    assert.equal((await handler(request({action:'google'}))).status,403);assert.equal(f.googleCalls,0);
    f.recognition=recognition;
    const availability=await handler(request({action:'availability'}));assert.equal(availability.status,200);assert.match(availability.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await availability.json(),{apple:true,google:true,recognition});
    const apple=await handler(request({action:'apple'}));assert.equal(apple.headers.get('content-type'),'application/vnd.apple.pkpass');
    const payload=JSON.parse(await apple.text());assert.equal(payload.barcodes,undefined);assert.equal(payload.expirationDate,undefined);assert.ok(payload.generic);
    assert.equal((await handler(request({action:'google'}))).status,200);assert.equal(f.googleCalls,1);
    assert.equal(f.numberCalls,0);
    process.env.WILDONES_FOUNDING_NUMBERING_ENABLED='true';process.env.DATABASE_URL='postgres://fixture.invalid';
    const numbered=await handler(request({action:'availability'}));
    assert.equal(numbered.status,200);assert.equal((await numbered.json()).collectibleNumber,'FWO-0042');
    const numberedApple=await handler(request({action:'apple'}));
    assert.ok(JSON.parse(await numberedApple.text()).generic.secondaryFields.some(x=>x.value==='FWO-0042'));
    f.revokeDuringNumber=true;
    assert.equal((await handler(request({action:'availability'}))).status,403);
    f.revokeDuringNumber=false;f.recognition=recognition;
    const calls=f.numberCalls;globalThis.Netlify.context.deploy.context='deploy-preview';
    assert.equal((await handler(request({action:'availability'}))).status,403);assert.equal(f.numberCalls,calls);
  }finally{hook.deregister();delete globalThis.__foundingFixture;delete globalThis.Netlify;delete process.env.WILDONES_APPLE_PASS_TYPE_ID;delete process.env.WILDONES_APPLE_TEAM_ID;delete process.env.WILDONES_FOUNDING_NUMBERING_ENABLED;delete process.env.DATABASE_URL;}
});

test('timeline source loader reads only selected persisted reward history; unavailable sources are explicit',async()=>{
  const fixture=globalThis.__timelineReadFixture={reads:[],sql:[],failAudit:false};
  const stubs={
    '@neondatabase/serverless':`export const neon=()=>async(strings,...params)=>{const f=globalThis.__timelineReadFixture,q=strings.join('?');f.sql.push({q,params});if(!q.startsWith('SELECT '))throw Error('write forbidden');if(q.includes('reward_audit')){if(f.failAudit)throw Error('audit unavailable');return [{audit_id:'fixture-audit',user_id:'user-0',cycle_id:'fixture',reward_type:'admission_credit',transition:'earned',created_at:'2027-01-01T00:00:00Z'}]};return []}`,
    './_passport-health.mjs':"export const allRecords=async name=>{globalThis.__timelineReadFixture.reads.push(name);return []};",
    './_blob-store.mjs':"export const blobStore=()=>({get:async key=>{globalThis.__timelineReadFixture.reads.push(key);return key==='earned/user-0/Champion'?{tier:'Champion',earnedAt:Date.parse('2027-01-02T00:00:00Z')}:null}});",
    './_env.mjs':"export const env=()=> 'https://fixture.invalid';"
  };
  const hook=registerHooks({resolve(name,context,next){
    return context.parentURL?.endsWith('/_people-timeline-source.mjs')&&stubs[name]?{url:'data:text/javascript,'+encodeURIComponent(stubs[name]),shortCircuit:true}:next(name,context);
  }});
  try{
    const {loadPeopleTimeline}=await import('../netlify/functions/_people-timeline-source.mjs');
    const entry=buildPeopleDirectory(directory,archive,claims).rows.find(r=>r.key==='passport:user-0');
    const result=await loadPeopleTimeline(entry,{applications:[],invitations:[],tickets:[],checkins:[]});
    assert.deepEqual(result.missing,[]);
    assert.equal(fixture.sql.length,2);
    assert.ok(fixture.sql.every(q=>q.q.includes('WHERE user_id=ANY(')&&JSON.stringify(q.params)==='[["user-0"]]'));
    assert.ok(result.events.some(e=>e.title==='Champion milestone earned'));
    assert.ok(fixture.reads.includes('wildones-payments'));
    fixture.failAudit=true;
    const partial=await loadPeopleTimeline(entry,{applications:[],invitations:[],tickets:[],checkins:[]});
    assert.deepEqual(partial.missing,['cycleAudit']);
    assert.ok(partial.events.some(e=>e.title==='Champion milestone earned'));
  }finally{hook.deregister();delete globalThis.__timelineReadFixture;}
});

