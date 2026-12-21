import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { LEGACY_EVENT,foundingRecognition,legacySourceClaimMatches } from '../netlify/functions/_community-policy.mjs';
import {buildPeopleTimeline} from '../netlify/functions/_people-timeline.mjs';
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
    './_people-timeline-source.mjs':'export const loadPeopleTimeline=async entry=>({events:[{id:entry.key,title:"Fixture history"}],missing:[],exceptions:0});'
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
  fixture.archive=null;assert.equal((await handler(post({}))).status,503);
  globalThis.Netlify.context.deploy.context='deploy-preview';assert.equal((await handler(post({}))).status,403);
  hook.deregister();delete globalThis.__peopleTestFixture;delete globalThis.Netlify;delete process.env.WILDONES_ADMIN_SESSION_SECRET;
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
