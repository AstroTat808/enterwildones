import test from 'node:test';
import assert from 'node:assert/strict';
import {digest,VERSION} from '../netlify/functions/_platform-evidence-policy.mjs';
import {planSafeFix,SAFE_ACTION} from '../netlify/functions/_safe-fix-policy.mjs';
import {dryRunSafeFix,dryRunRollback,confirmSafeFix} from '../netlify/functions/_safe-fix-service.mjs';
import {authorizeProtectedAction} from '../netlify/functions/_protected-capabilities.mjs';
import {safeFixHandler} from '../netlify/functions/admin-safe-fixes.mjs';
import {createAdminSession} from '../netlify/functions/_admin-auth.mjs';
const now=Date.parse('2026-12-21T02:00:00Z'),sha='a'.repeat(40),id='actor_'+'b'.repeat(32);
const actor={id,role:'MA',verifiedIndividual:true,grants:[{capability:'safe-fix.confirm',realm:'platform'},{capability:'safe-fix.rollback',realm:'platform'}],expiresAt:now+9999999,reauthenticatedAt:now};
const req=(origin='https://enterwildones.com')=>new Request('https://enterwildones.com/admin/safe-fixes',{method:'POST',headers:{origin},body:'{}'});
const auth={request:req(),verifyActor:async()=>actor,verifyCsrf:async()=>true};
const scan=(change='PENDING')=>{const body={schema:VERSION,key:'scan/fixture',kind:'admin-interface-scan',sha,release:{decision:change}};return {...body,digest:digest(body)};};
function memory(){const map=new Map();return {map,async setJSON(k,v,o){assert.equal(o.onlyIfNew,true);if(map.has(k))return {modified:false};map.set(k,structuredClone(v));return {modified:true};},async get(k){return structuredClone(map.get(k));},async *list({prefix}){yield {blobs:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}};}
test('capability policy defaults deny and verifies origin, scope, identity, reauth and CSRF',async()=>{
 const params={request:req(),capability:'safe-fix.confirm',realm:'platform',now};
 assert.equal(await authorizeProtectedAction(params),null);
 assert.ok(await authorizeProtectedAction({...params,...auth}));
 for(const bad of [{...actor,role:'T'},{...actor,verifiedIndividual:false},{...actor,machine:true},{...actor,reauthenticatedAt:now-300001},{...actor,grants:[{capability:'safe-fix.confirm',realm:'aureva-2026'}]}]){
  assert.equal(await authorizeProtectedAction({...params,verifyActor:async()=>bad,verifyCsrf:async()=>true}),null);
 }
 assert.equal(await authorizeProtectedAction({...params,...auth,request:req('https://other.invalid')}),null);
 assert.equal(await authorizeProtectedAction({...params,...auth,verifyCsrf:async()=>false}),null);
});
test('only allowlisted derived summary dry run and explicit simulation; source unchanged',async()=>{
 const store=memory(),source=scan();
 const plan=await dryRunSafeFix({store,scan:source,now});assert.equal(plan.before,null);assert.equal(plan.after.decision,'PENDING');assert.equal(store.map.size,0);
 assert.throws(()=>planSafeFix({action:'refund',scan:source,now}),/allowlisted/);
 const opts={store,plan,readSource:async()=>source,confirmed:true,simulation:true,now,...auth};
 await assert.rejects(confirmSafeFix({...opts,simulation:false}),/disabled/);
 await assert.rejects(confirmSafeFix({...opts,verifyActor:async()=>null}),/verified actor/);
 await assert.rejects(confirmSafeFix({...opts,plan:{...plan,after:{...plan.after,decision:'GO'}}}),/stale/);
 await assert.rejects(confirmSafeFix({...opts,now:now+300001}),/stale/);
 const [a,b]=await Promise.all([confirmSafeFix(opts),confirmSafeFix(opts)]);assert.equal(a.checksum,b.checksum);assert.equal(a.revision,1);assert.equal(a.rescanRequired,true);
 assert.equal((await confirmSafeFix(opts)).checksum,a.checksum);
 assert.equal(source.release.decision,'PENDING');
 const next=await dryRunSafeFix({store,scan:scan('NO-GO'),now});
 await assert.rejects(confirmSafeFix({...opts,plan:next,readSource:async()=>scan('NO-GO')}),/rate limit/);
 const later=now+300001,rollback=await dryRunRollback({store,now:later});
 const undone=await confirmSafeFix({...opts,plan:rollback,now:later,verifyActor:async()=>({...actor,reauthenticatedAt:later})});
 assert.equal(undone.revision,2);assert.equal(undone.after,null);assert.equal(undone.previousChecksum,a.checksum);
});
test('protected safe fix route does not accept direct-client actions even with shared admin cookie',async()=>{
 process.env.WILDONES_ADMIN_SESSION_SECRET='synthetic-safe-fix-page';globalThis.Netlify={context:{deploy:{context:'production'}}};
 const cookie='wildones_admin='+createAdminSession(),url='https://enterwildones.com/admin/safe-fixes';
 let calls=0;const handler=safeFixHandler({readPreview:async()=>{calls++;return null;}});
 assert.equal((await handler(new Request(url))).status,401);
 assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie,origin:'https://enterwildones.com'},body:'{}'}))).status,405);
 assert.equal(calls,0);assert.equal((await handler(new Request(url+'?view=preview',{headers:{cookie}}))).status,200);assert.equal(calls,1);
});
