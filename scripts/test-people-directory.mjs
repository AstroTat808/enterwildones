import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { LEGACY_EVENT,foundingRecognition,legacySourceClaimMatches } from '../netlify/functions/_community-policy.mjs';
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
test('authenticated production People route is read-only, same-origin, private and paginated',async()=>{
  const fixture={directory,archive,claims};globalThis.__peopleTestFixture=fixture;
  const stubs={
    './_passport-health.mjs':'export const directory=async()=>globalThis.__peopleTestFixture.directory; export const allRecords=async()=>globalThis.__peopleTestFixture.claims;',
    './admin-request-archive.mjs':'export const readArchive=async()=>globalThis.__peopleTestFixture.archive;',
    './_community.mjs':'export const LEGACY_STORE="legacy";',
    './_blob-store.mjs':'export const blobStore=()=>({});'
  };
  const hook=registerHooks({resolve(name,context,next){
    return context.parentURL?.endsWith('/admin-people.mjs')&&stubs[name]?{url:'data:text/javascript,'+encodeURIComponent(stubs[name]),shortCircuit:true}:next(name,context);
  }});
  const {default:handler}=await import('../netlify/functions/admin-people.mjs');hook.deregister();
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
  fixture.archive=null;assert.equal((await handler(post({}))).status,503);
  globalThis.Netlify.context.deploy.context='deploy-preview';assert.equal((await handler(post({}))).status,403);
  delete globalThis.__peopleTestFixture;delete globalThis.Netlify;delete process.env.WILDONES_ADMIN_SESSION_SECRET;
});
