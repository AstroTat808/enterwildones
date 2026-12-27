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
 const make=()=>({children:[],setAttribute(name,value){this[name]=value;},append(...children){this.children.push(...children);},
   replaceChildren(...children){this.children=children;},removeAttribute(name){delete this[name];}});
 const document={createElement:make,getElementById(id){
   if(id==='dc-refresh')return null;
   if(!nodes.has(id))nodes.set(id,make());
   return nodes.get(id);
 }};
 const {readReleaseEvidence}=await import('../site/assets/js/release-recovery.mjs');
 const moduleImport="import {readReleaseEvidence} from './release-recovery.mjs';";
 assert.ok(client.startsWith(moduleImport));
 const context={document,readReleaseEvidence};
 runInNewContext(client.slice(moduleImport.length),context);
 const pulls=Array.from({length:13},(_,n)=>({number:164+n,title:'Example',role:n?'source':'bootstrap',order:n,
   base:'main',dependencies:n?[164]:[],sha:candidateSha,workflows:[{name:'Build Check',status:'passed'}],passed:1}));
 context.renderQueue({pulls,combined:null,bootstrapOpen:true});
 assert.equal(nodes.get('dc-prs').children.length,13);
 assert.match(nodes.get('dc-order').textContent,/13 open/);
 assert.match(nodes.get('dc-combined').textContent,/Awaiting/);
 context.renderQueue(null);
 assert.equal(nodes.get('dc-prs').children.length,0);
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
 data.recovery={message:'Published check failed',sha:liveSha,deployId:liveId,checks:[{name:'Production QA',runId:12,jobId:34}]};
 context.render(data);
 assert.equal(nodes.get('dc-recovery-status').textContent,'Published check failed');
 assert.equal(nodes.get('dc-recovery-checks').children.length,1);
 context.render({});
 assert.match(nodes.get('dc-recovery-status').textContent,/unavailable/);
 assert.equal(nodes.get('dc-recovery-checks').children.length,0);
 assert.equal(nodes.get('dc-count').textContent,'Unverified');
 assert.equal(nodes.get('dc-rail').children.length,0);
 assert.equal(nodes.get('dc-candidate-link').hidden,true);
});

import {releaseQueue,sequenceDecision,plannedSequence,RELEASE_PLAN} from '../netlify/functions/_deployment-center.mjs';
test('all 13 PRs, including stacks, use exact-head progress and one combined release',async()=>{
 const ids=[177,176,175,174,173,172,170,169,168,167,166,165,164];
 const pulls=ids.map(number=>({number,title:'PR '+number,state:'open',head:{ref:'feature/'+number,repo:{full_name:'AstroTat808/enterwildones'},sha:number.toString(16).padStart(40,'0')},base:{ref:number===177?'feature/176':'main'},draft:number!==165}));
 const read=async path=>{
   if(path.startsWith('pulls?')){assert.doesNotMatch(path,/base=main/);return pulls;}
   const sha=new URL('https://example.invalid/'+path).searchParams.get('head_sha');
   const number=Number.parseInt(sha,16);
   if(number===175)throw Error('unverified');
   const runs=workflowFixtures(sha,'pull_request');
   return listing('workflow_runs',number===177?[runs[0],{...runs[1],head_sha:liveSha}]:runs);
 };
 const q=await releaseQueue(read);
 assert.equal(q.pulls.length,13);assert.equal(q.pulls[0].number,164);
 assert.equal(q.pulls.filter(p=>p.role==='source').length,12);
 assert.equal(q.combined,null);assert.deepEqual(q.missingSources,[]);
 for(const [n,parent] of [[167,166],[170,169],[173,170],[175,173],[174,172],[176,168],[177,176]]){
   const row=q.pulls.find(p=>p.number===n);
   assert.deepEqual(row.dependencies,[parent]);assert.ok(row.order>q.pulls.find(p=>p.number===parent).order);
 }
 assert.equal(q.pulls.find(p=>p.number===177).passed,1);
 assert.equal(q.pulls.find(p=>p.number===175).passed,null);
 const combined={...pulls[1],number:180,head:{...pulls[1].head,ref:'integration/master-platform-release-dec22'}};
 pulls.push(combined);const full=await releaseQueue(read);
 assert.equal(full.combined,180);assert.equal(full.pulls.at(-1).role,'combined');
 assert.equal(full.pulls.at(-1).dependencies.length,13);
 await assert.rejects(releaseQueue(async()=>[combined,combined]),/PR_LIST_INCOMPLETE/);
});
test('queue endpoint is a signed, published, canonical GET only',async()=>{
 const cookie='wildones_admin='+createAdminSession();
 const url='https://enterwildones.com/admin/deployments?format=queue';
 let calls=0;
 const handler=deploymentCenterHandler({queue:async()=>{calls++;return {pulls:[]}}});
 globalThis.Netlify={context:{deploy:{context:'production',published:true}}};
 assert.equal((await handler(new Request(url))).status,401);
 assert.equal((await handler(new Request(url,{method:'POST',headers:{cookie}}))).status,405);
 const ok=await handler(new Request(url,{headers:{cookie}}));
 assert.equal(ok.status,200);assert.match(ok.headers.get('cache-control'),/no-store/);
 globalThis.Netlify.context.deploy.published=false;
 assert.equal((await handler(new Request(url,{headers:{cookie}}))).status,403);
 assert.equal(calls,1);
});
test('exact candidate handoff rechecks on use and redirects only to the project in Netlify',async()=>{
 const {handoffHandler}=await import('../netlify/functions/admin-release-handoff.mjs');
 const {digest}=await import('../netlify/functions/_release-grant-policy.mjs');
 const i={sha:candidateSha,deployId:candidateId,published:false};
 const grant={candidate:i,publishBy:new Date(Date.now()+300000).toISOString()};
 const service={collectReleasePreflight:async()=>({i,prior:{deployId:liveId}}),preparedForReview:async()=>grant,
   reviewPreparedDeployment:async value=>{if(value!==digest(grant))throw Error('GRANT_CHANGED');return i;}};
 const handler=handoffHandler({service,identify:()=>i});
 const origin='https://'+candidateId+'--enterwildones.netlify.app';
 const url=origin+'/admin/release-handoff',cookie='wildones_admin='+createAdminSession();
 const review=digest(grant);
 const post=(fields,extra={})=>handler(new Request(url,{method:'POST',body:new URLSearchParams(fields),headers:{cookie,origin,'sec-fetch-site':'same-origin',...extra}}));
 assert.equal((await post({review},{cookie:''})).status,401);
 assert.equal((await post({review},{origin:'https://wrong.invalid'})).status,403);
 assert.equal((await post({review},{'sec-fetch-site':'cross-site'})).status,403);
 assert.equal((await post({review,target:'other'})).status,400);
 assert.equal((await post({review:'b'.repeat(64)})).status,409);
 const page=await handler(new Request(url,{headers:{cookie}}));
 assert.match(await page.text(),/Recheck and open in Netlify/);
 const ok=await post({review});assert.equal(ok.status,303);
 assert.equal(ok.headers.get('location'),'https://app.netlify.com/projects/enterwildones/deploys/'+candidateId);
 service.reviewPreparedDeployment=async()=>({...i,deployId:liveId});
 assert.equal((await post({review})).status,409);
 service.reviewPreparedDeployment=async()=>{throw Error('EXPIRED_LEASE');};
 assert.equal((await post({review})).status,409);
 service.preparedForReview=async()=>null;
 const without=await handler(new Request(url,{headers:{cookie}}));
 assert.doesNotMatch(await without.text(),/Recheck and open in Netlify/);
});

test('protected four-release coordinator never treats merge or green PR as live',()=>{
 const seed=RELEASE_PLAN.map((number,index)=>({number,state:index<2?'merged':'open',base:index===3?'feature/179':'main',workflowState:index===0?'failed':'passed',draft:index===3,liveVerified:false}));
 assert.deepEqual(sequenceDecision(seed,false).map(x=>x.next),Array(4).fill('verify_provider'));
 assert.deepEqual(sequenceDecision(seed,true).map(x=>x.next),['resolve_production_failure','wait_dependency','wait_dependency','wait_dependency']);
 seed[0].liveVerified=true;seed[1].liveVerified=true;
 assert.deepEqual(sequenceDecision(seed,true).map(x=>x.next),['complete','complete','review_source_merge','wait_dependency']);
 seed[2].liveVerified=true;
 assert.equal(sequenceDecision(seed,true)[3].next,'retarget_after_dependency');
});
test('missing provider credential cannot be replaced by GitHub evidence',async()=>{
 const read=async path=>{
  if(path.startsWith('pulls/')){
   const number=Number(path.split('/')[1]),merged=number===164||number===178;
   return {number,state:merged?'closed':'open',merged,merge_commit_sha:merged?candidateSha:null,head:{sha:liveSha,repo:{full_name:'AstroTat808/enterwildones'}},base:{ref:'main'},draft:false};
  }
  if(path.startsWith('actions/runs?')){
   const params=new URL('https://example.invalid/'+path).searchParams;
   return listing('workflow_runs',workflowFixtures(params.get('head_sha'),params.get('event')));
  }
  throw Error('unexpected read');
 };
 const result=await plannedSequence(read);
 assert.equal(result.providerConfirmed,false);
 assert.equal(result.publicationAuthorized,false);
 assert.equal(result.liveCertified,false);
 assert.ok(result.stages.every(x=>!x.liveVerified&&x.next==='verify_provider'));
 assert.deepEqual(result.stages.map(x=>x.number),RELEASE_PLAN);
});
