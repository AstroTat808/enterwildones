import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {deploymentCenter,readProvider,certification,workflowRows,summarizeDeployment,githubRead} from '../netlify/functions/_deployment-center.mjs';
import {REQUIRED_WORKFLOWS,REQUIRED_RELEASE_JOBS,HOSTED_JOBS} from '../netlify/functions/_commissioning-policy.mjs';
import {SITE_ID} from '../netlify/functions/_release-target.mjs';
import {createAdminSession} from '../netlify/functions/_admin-auth.mjs';
import {deploymentCenterHandler} from '../netlify/functions/admin-deployments.mjs';
const liveSha='a'.repeat(40),candidateSha='b'.repeat(40),liveId='1'.repeat(24),candidateId='2'.repeat(24);
const deploy=(id,sha,extra={})=>({site_id:SITE_ID,id,commit_ref:sha,context:'production',branch:'main',state:'ready',created_at:'2026-12-21T05:00:00Z',...extra});
const live=deploy(liveId,liveSha,{locked:true,published_at:'2026-12-21T05:00:00Z'}),candidate=deploy(candidateId,candidateSha);
const listing=(key,rows)=>({total_count:rows.length,[key]:rows});
const workflowFixtures=(sha,event='push')=>REQUIRED_WORKFLOWS.map((name,i)=>({id:100+i,run_number:1,name,head_sha:sha,event,head_branch:event==='push'?'main':'feature',status:'completed',conclusion:'success'}));
const releaseJobs=REQUIRED_RELEASE_JOBS.map((name,i)=>({name,id:300+i,status:'completed',conclusion:'success'}));
const checkRows=sha=>HOSTED_JOBS.map((name,i)=>({name,id:400+i,status:'completed',conclusion:'success',head_sha:sha,app:{slug:'github-actions'}}));
const readFixture=({sha=candidateSha,event='push',attest=candidateId,fail=false}={})=>async path=>{
 if(path.startsWith('actions/runs?'))return listing('workflow_runs',workflowFixtures(sha,event).map(r=>fail&&r.name==='Build Check'?{...r,conclusion:'failure'}:r));
 if(path.startsWith('actions/runs/103/jobs?'))return listing('jobs',releaseJobs);
 if(path.startsWith('actions/runs/102/jobs?'))return listing('jobs',[{id:500,name:'Confirm production deployment',status:'completed',conclusion:'success',steps:[{name:'Attest exact deploy '+attest,status:'completed',conclusion:'success'}]}]);
 if(path.startsWith('commits/'+sha+'/check-runs?'))return listing('check_runs',checkRows(sha));
 throw Error('Unexpected synthetic path '+path);
};
test('provider retains only production main identities and never exposes raw deploy details',async()=>{
 assert.equal(summarizeDeployment({...live,site_id:'other'},liveId),null);
 assert.equal(summarizeDeployment({...live,context:'deploy-preview'},liveId),null);
 const result=await readProvider('fixture',()=>async path=>{
   if(path==='/sites/'+SITE_ID)return {id:SITE_ID,published_deploy:{id:liveId}};
   if(path==='/deploys/'+liveId)return {...live,secret:'not-for-dashboard'};
   if(path.startsWith('/sites/'+SITE_ID+'/deploys?'))return [candidate,live,{...candidate,context:'branch-deploy'}];
   throw Error(path);
 });
 assert.equal(result.available,true);assert.equal(result.current.current,true);assert.equal(result.current.locked,true);
 assert.equal(result.history.length,2);assert.equal(result.history[0].current,false);assert.equal(JSON.stringify(result).includes('not-for-dashboard'),false);
 assert.equal((await readProvider('',()=>assert.fail('No token means no request'))).reason,'NETLIFY_RELEASE_READ_TOKEN_MISSING');
 assert.equal((await readProvider('fixture',()=>async()=>{throw Error('secret provider error');})).available,false);
});
test('exact push certification is separate from immutable deploy attestation and PR CI',async()=>{
 const valid=await certification(readFixture(),candidateSha,{deployId:candidateId});
 assert.equal(valid.ready,true);assert.equal(valid.attested,true);
 const mismatch=await certification(readFixture({attest:liveId}),candidateSha,{deployId:candidateId});
 assert.equal(mismatch.ready,true);assert.equal(mismatch.attested,false);
 const draft=await certification(readFixture({event:'pull_request'}),candidateSha,{event:'pull_request'});
 assert.equal(draft.ready,false);assert.equal(draft.attested,false);assert.ok(draft.workflows.every(x=>x.status==='passed'));
 const failed=await certification(readFixture({fail:true}),candidateSha,{deployId:candidateId});
 assert.equal(failed.ready,false);assert.equal(failed.workflows.find(x=>x.name==='Build Check').status,'failed');
 const missing=await certification(async()=>{throw Error('offline')},candidateSha);assert.equal(missing.available,false);assert.equal(missing.ready,false);
});
test('queued, failed, missing and mismatched workflow evidence stay distinct',()=>{
 const rows=workflowRows([{...workflowFixtures(candidateSha)[0],status:'in_progress',conclusion:null},{...workflowFixtures(liveSha)[1]}],candidateSha,'push');
 assert.equal(rows[0].status,'pending');assert.equal(rows[1].status,'missing');
 assert.equal(workflowRows(null,candidateSha,'push')[0].status,'unverified');
});
test('dashboard never infers publish authority, even when observed checks pass',async()=>{
 const providerReader=()=>async path=>path==='/sites/'+SITE_ID?{id:SITE_ID,published_deploy:{id:liveId}}:path==='/deploys/'+liveId?live:[candidate,live];
 const read=async path=>{
   if(path==='git/ref/heads/main')return {object:{sha:candidateSha}};
   if(path.startsWith('pulls?'))return [{number:164,state:'open',base:{ref:'main'},head:{sha:candidateSha},draft:true}];
   if(path==='compare/'+liveSha+'...'+candidateSha)return {status:'ahead',merge_base_commit:{sha:liveSha},files:[{filename:'site/apply.html',status:'modified'}]};
   // Distinguish each exact SHA for workflow and check listings.
   if(path.includes('head_sha='+liveSha)||path.includes('/'+liveSha+'/'))return readFixture({sha:liveSha,attest:liveId})(path);
   if(path.includes('event=pull_request'))return readFixture({event:'pull_request'})(path);
   return readFixture()(path);
 };
 const fetcher=async(url,options)=>{assert.equal(url,'https://enterwildones.com/api/public/pricing?event=aureva');assert.equal(options.method,'GET');return Response.json({currency:'usd',current:{phase:1,priceCents:5500},salesOpen:true,event:{eventId:'aureva-2026',ticketSalesOpen:true}});};
 const result=await deploymentCenter({token:'fixture',runtime:{published:true,deployId:liveId,sha:liveSha},read,providerReader,fetcher});
 assert.equal(result.sales,'open');assert.equal(result.identityConfirmed,true);assert.equal(result.candidate.id,candidateId);assert.equal(result.main.ready,true);assert.equal(result.main.attested,true);assert.equal(result.pr.ready,false);
 assert.ok(result.blockers.some(x=>x.includes('separate exact release authorization')));
 assert.equal('publishAuthorized' in result,false);
 assert.equal(result.safety.publicationAuthorized,false);assert.equal(result.safety.candidateReviewReady,true);
 assert.equal(result.readiness.verified,11);
 const wrongOffer=await deploymentCenter({token:'fixture',runtime:{published:true,deployId:liveId,sha:liveSha},read,providerReader,fetcher:async()=>Response.json({salesOpen:true,event:{eventId:'aureva-2026',ticketSalesOpen:true},currency:'usd',current:{phase:1,priceCents:6500}})});
 assert.equal(wrongOffer.safety.decision,'hold');
 assert.equal(wrongOffer.readiness.checks.find(x=>x.key==='offer').status,'blocked');
 const noPin=await deploymentCenter({token:'fixture',runtime:{published:true,deployId:liveId,sha:liveSha},read:path=>path.startsWith('compare/')?Promise.reject(Error('unavailable')):read(path),providerReader,fetcher});
 assert.equal(noPin.safety.decision,'hold');
 assert.equal(noPin.readiness.checks.find(x=>x.key==='review').status,'unknown');
 const conflicting=await deploymentCenter({token:'fixture',runtime:{published:true,deployId:liveId,sha:liveSha},read,providerReader,fetcher:async()=>Response.json({salesOpen:false,event:{eventId:'aureva-2026',ticketSalesOpen:true}})});
 assert.equal(conflicting.sales,'unknown');assert.equal(conflicting.safety.interruptionRisk,'critical');assert.equal(conflicting.safety.candidateReviewReady,false);
 const unrelated=await deploymentCenter({token:'fixture',runtime:{published:true,deployId:candidateId,sha:candidateSha},read,providerReader,fetcher});
 assert.equal(unrelated.identityConfirmed,false);assert.ok(unrelated.blockers.some(x=>x.includes('not independently matched')));
});
test('GitHub evidence fetch cannot write or follow redirects',async()=>{
 const data=await githubRead('git/ref/heads/main',async(url,o)=>{assert.equal(url,'https://api.github.com/repos/AstroTat808/enterwildones/git/ref/heads/main');assert.equal(o.method,'GET');assert.equal(o.redirect,'error');return Response.json({object:{sha:liveSha}});});assert.equal(data.object.sha,liveSha);
 await assert.rejects(githubRead('repos/other',()=>assert.fail('outside path must not be fetched')));
});
test('dashboard and JSON require signed production admin; HTML shell makes no external reads',async()=>{
 process.env.WILDONES_ADMIN_SESSION_SECRET='fixture-dashboard-only';
 globalThis.Netlify={context:{deploy:{context:'production',published:true}}};
 const cookie='wildones_admin='+createAdminSession(),url='https://enterwildones.com/admin/deployments';
 let reads=0;
 const handler=deploymentCenterHandler({read:async()=>{reads++;return {sales:'open',blockers:['fixture']};}});
 assert.equal((await handler(new Request(url))).status,401);
 assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie}}))).status,405);
 const page=await handler(new Request(url,{headers:{cookie}}));assert.equal(page.status,200);assert.match(page.headers.get('cache-control'),/no-store/);
 const html=await page.text();assert.match(html,/Deployment Center/);assert.match(html,/href="\/admin\/deployments" aria-current="page"/);assert.match(html,/admin-sidebar.js/);assert.match(html,/dc-history/);assert.equal(reads,0);
 const json=await handler(new Request(url+'?format=json',{headers:{cookie}}));assert.equal(json.status,200);assert.equal((await json.json()).sales,'open');assert.equal(reads,1);
 assert.equal((await handler(new Request('https://candidate.example.invalid/admin/deployments?format=json',{headers:{cookie}}))).status,403);
 assert.equal((await handler(new Request(url+'?format=json'))).status,401);
 globalThis.Netlify.context.deploy.published=false;
 assert.equal((await handler(new Request(url+'?format=json',{headers:{cookie}}))).status,403);
 assert.equal(reads,1);
 const client=await readFile(new URL('../site/assets/js/admin-deployments.js',import.meta.url),'utf8');
 assert.doesNotMatch(client,/innerHTML|method:\s*['"](?:POST|PUT|PATCH|DELETE)/);
 assert.match(client,/credentials:'same-origin'/);
});
test('release handoff navigation fixes original 403/401 build failure without allowing canonical preparation',async()=>{
 // Inject fail-fast live dependencies so the signed canonical landing page can
 // be exercised without reading or mutating production storage.
 registerHooks({resolve(specifier,context,next){
   if(context.parentURL?.endsWith('/admin-release-handoff.mjs')&&specifier==='./_release-grant.mjs')return {url:'data:text/javascript,'+encodeURIComponent('export const runtimeIdentity=()=>null;'),shortCircuit:true};
   if(context.parentURL?.endsWith('/admin-release-handoff.mjs')&&specifier==='./_release-preflight.mjs')return {url:'data:text/javascript,'+encodeURIComponent('export const collectReleasePreflight=()=>{throw Error("forbidden")}; export const authorizePreparedRelease=()=>{throw Error("forbidden")};'),shortCircuit:true};
   return next(specifier,context);
 }});
 const {default:handoff}=await import('../netlify/functions/admin-release-handoff.mjs');
 globalThis.Netlify={context:{deploy:{context:'production',published:true}}};
 const cookie='wildones_admin='+createAdminSession(),url='https://enterwildones.com/admin/release-handoff';
 assert.equal((await handoff(new Request(url))).status,401);
 const page=await handoff(new Request(url,{headers:{cookie}}));assert.equal(page.status,200);
 const html=await page.text();assert.match(html,/href="\/admin\/release-handoff" aria-current="page"/);assert.match(html,/cannot prepare or publish/);
 assert.equal((await handoff(new Request(url,{method:'POST',headers:{cookie,origin:'https://enterwildones.com'},body:'confirmation=x'}))).status,403);
});

test('readiness view renders each state, removes stale links and never treats partial evidence as a pass',async()=>{
 const {runInNewContext}=await import('node:vm');
 const client=await readFile(new URL('../site/assets/js/admin-deployments.js',import.meta.url),'utf8');
 const nodes=new Map();
 const make=()=>({children:[],append(...children){this.children.push(...children);},
   replaceChildren(...children){this.children=children;},removeAttribute(name){delete this[name];}});
 const document={createElement:make,getElementById(id){
   if(id==='dc-refresh')return null;
   if(!nodes.has(id))nodes.set(id,make());
   return nodes.get(id);
 }};
 const context={document};runInNewContext(client,context);
 const checks=Array.from({length:11},(_,i)=>({key:'r'+i,label:'Gate '+i,status:'verified',action:'Inspect'}));
 const data={safety:{candidateReviewReady:true,decision:'review_handoff',publicationAuthorized:false},
   candidate:{id:candidateId,sha:candidateSha},readiness:{checks,total:11,protectedSteps:['Review']}};
 context.render(data);
 assert.equal(nodes.get('dc-count').textContent,'11 / 11 verified');
 assert.equal(nodes.get('dc-candidate-link').hidden,false);
 assert.equal(nodes.get('dc-verified').children.length,11);
 for(const status of ['blocked','pending','unknown']){
   checks[3].status=status;context.render(data);
   assert.equal(nodes.get('dc-count').textContent,'10 / 11 verified');
   assert.equal(nodes.get('dc-unresolved').children.length,1);
   assert.equal(nodes.get('dc-decision').textContent,'HOLD');
   assert.equal(nodes.get('dc-candidate-link').href,undefined);
 }
 context.render({});
 assert.equal(nodes.get('dc-count').textContent,'Unverified');
 assert.equal(nodes.get('dc-rail').children.length,0);
 assert.equal(nodes.get('dc-candidate-link').hidden,true);
});
