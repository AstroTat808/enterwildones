import { completeGithubListing } from './_commissioning-evidence.mjs';
import { readAdminInterfaceEvidence, readLogoIntegrityEvidence } from './_admin-interface-evidence.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
import { blobStore } from './_blob-store.mjs';
import { REPOSITORY, ORIGIN, VERSION, digest, evaluateRelease, scoreHealth, validSha, validDeploy } from './_platform-evidence-policy.mjs';
export const STORE='wildones-platform-evidence-v1';
const API='https://api.github.com/repos/'+REPOSITORY+'/';
export function runtimeIdentity(context=globalThis.Netlify?.context){
 const deployId=context?.deploy?.id;
 return context?.deploy?.context==='production'&&validSha(PUBLISHED_BUILD_SHA)&&validDeploy(deployId)?{sha:PUBLISHED_BUILD_SHA,deployId,url:ORIGIN}:null;
}
export async function github(path){
 const r=await fetch(API+path,{redirect:'error',signal:AbortSignal.timeout(9000),headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'enterwildones-platform-evidence'}});
 if(!r.ok)throw Error('GitHub evidence unavailable');return r.json();
}
async function activeIdentity(){
 const r=await fetch(ORIGIN+'/.well-known/wildones-release.json',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
 if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error('Published identity unavailable');return r.json();
}
async function combinedStatuses(read,sha){
 const statuses=[];let total=null;
 for(let p=1;p<=10;p++){
  const r=await read('commits/'+sha+'/status?per_page=100&page='+p);
  if(r?.sha!==sha||!Number.isSafeInteger(r.total_count)||r.total_count<0||r.total_count>1000||total!==null&&r.total_count!==total||!Array.isArray(r.statuses))throw Error('Combined status incomplete');
  total=r.total_count;if(r.statuses.length!==Math.min(100,total-statuses.length))throw Error('Combined status page incomplete');
  statuses.push(...r.statuses);if(total===statuses.length)return statuses;
 }
 throw Error('Combined status limit');
}
// Only protected, normally merged main deployments are eligible. File lists at
// GitHub's 300-file cap, missing parents, or no exact comparison fail closed.
async function mergeDiff(read,sha){
 const commit=await read('commits/'+sha);
 if(commit.sha!==sha||commit.parents?.length!==2||!validSha(commit.parents[0].sha))throw Error('Reviewed merge evidence unavailable');
 const compare=await read('compare/'+commit.parents[0].sha+'...'+sha);
 if(compare.status!=='ahead'||compare.merge_base_commit?.sha!==commit.parents[0].sha||compare.behind_by!==0||!Array.isArray(compare.files)||!compare.files.length||compare.files.length>=300)throw Error('Merge file listing unavailable');
 return compare.files.flatMap(f=>[f.filename,...(f.previous_filename?[f.previous_filename]:[])]);
}
export async function exactReleaseEvidence({local=runtimeIdentity(),read=github,identity=activeIdentity,now=Date.now()}={}){
 const unknown=()=>({schema:VERSION,sha:validSha(local?.sha)?local.sha:null,deployId:validDeploy(local?.deployId)?local.deployId:null,url:ORIGIN,verifiedAt:null,checkedAt:new Date(now).toISOString(),decision:'PENDING',rows:[{name:'Exact published release evidence',status:'unknown',reason:'Missing, incomplete or changed deployment/CI evidence'}],counts:{passed:0,failed:0,pending:0,unknown:1,not_applicable:0}});
 if(!validSha(local?.sha)||!validDeploy(local?.deployId))return unknown();
 try{
  const sha=local.sha;
  const [actual,main,changed,runs,checks,statuses]=await Promise.all([
   identity(),read('git/ref/heads/main'),mergeDiff(read,sha),completeGithubListing(read,'actions/runs?event=push&head_sha='+sha,'workflow_runs'),completeGithubListing(read,'commits/'+sha+'/check-runs?filter=latest','check_runs'),combinedStatuses(read,sha)
  ]);
  if(actual?.sha!==sha||actual.deployId!==local.deployId||actual.url!==ORIGIN||main?.object?.sha!==sha)return unknown();
  const latest=new Map();for(const r of runs)if(!latest.has(r.name)||r.run_number>latest.get(r.name).run_number)latest.set(r.name,r);
  const jobsByRun=Object.fromEntries(await Promise.all([...latest.values()].map(async r=>[r.id,await completeGithubListing(read,'actions/runs/'+r.id+'/jobs?filter=latest','jobs')])));
  const [after,mainAfter]=await Promise.all([identity(),read('git/ref/heads/main')]);
  if(after?.sha!==sha||after.deployId!==local.deployId||after.url!==ORIGIN||mainAfter?.object?.sha!==sha)return unknown();
  return evaluateRelease({sha,deployId:local.deployId,verifiedAt:new Date(now).toISOString(),changed,runs,checks,statuses,jobsByRun,now});
 }catch{return unknown();}
}
export function releaseObservations(release,admin,logo,now=Date.now()){
 const out={},sha=release.sha,at=release.checkedAt;
 function row(name){return release.rows.find(x=>x.name===name);}
 function append(id,r){if(r&&['passed','failed'].includes(r.status))out[id]={sha,status:r.status,at:r.checkedAt||at,source:r.url||'exact published deployment'};}
 function many(id,names){const rows=names.map(row);if(rows.some(r=>r?.status==='failed'))append(id,rows.find(r=>r?.status==='failed'));else if(rows.every(r=>r?.status==='passed'))append(id,rows[0]);}
 append('published-deploy',row('Published deployment identity'));
 if(release.decision==='GO'||release.decision==='NO-GO')out['release-ci']={sha,status:release.decision==='GO'?'passed':'failed',at,source:'Exact production release aggregate'};
 const pairs={'source-security':'Release · Security Source Audit','security-source-integrity':'Source + build audit','security-smoke':'Production HTTP + security smoke','auth-boundaries':'Release · Admin Interface QA','payment-contract':'Release · Payment Tests','admin-auth-contract':'Release · Admin Interface QA','public-http-security':'Production HTTP + security smoke','approved-screenshots':'Approved screenshot regression','lighthouse':'Lighthouse + Core Web Vitals gate'};
 for(const [id,name] of Object.entries(pairs))append(id,row(name));
 many('admin-browser',['Release · Admin Interface QA · chromium','Release · Admin Interface QA · webkit']);
 many('staff-browser',['staff · chromium','staff · webkit']);many('public-browser',['public · chromium',...[0,1,2,3].map(i=>'public · webkit · shard'+i)]);
 // CI proves synthetic coverage, not live health/payment/fulfillment.
 const actual=(id,e)=>{if(out[id]?.status==='failed')return;if(e?.sha===sha&&['passed','failed'].includes(e.state)&&e.checkedAt&&e.url)out[id]={sha,status:e.state,at:e.checkedAt,source:e.url};};
 actual('logo-scan',logo);
 // Admin Interface QA is a synthetic scan. No staff/admin session impersonation.
 actual('admin-browser',admin);
 return out;
}
export async function scanEvidence({local=runtimeIdentity(),releaseReader=exactReleaseEvidence,adminReader=readAdminInterfaceEvidence,logoReader=readLogoIntegrityEvidence,now=Date.now()}={}){
 const release=await releaseReader({local,now});
 const sha=release.sha;
 const settled=await Promise.allSettled([adminReader({sha,production:!!local}),logoReader({sha,production:!!local,now})]);
 const [admin,logo]=settled.map(r=>r.status==='fulfilled'?r.value:{state:'unverified'});
 // Do not persist arbitrary annotations, response bodies, tokens or provider logs.
 const redacted=e=>({state:['passed','failed','pending','stale','unverified'].includes(e?.state)?e.state:'unverified',checkedAt:Number.isFinite(Date.parse(e?.checkedAt))?e.checkedAt:null,url:/^https:\/\/github\.com\/AstroTat808\/enterwildones\/actions\/runs\/\d+\/job\/\d+$/.test(e?.url||'')?e.url:null,sha:e?.sha===sha?sha:null});
 const a=redacted(admin),l=redacted(logo),observations=releaseObservations(release,a,l,now);
 return {schema:VERSION,sha,deployId:release.deployId,checkedAt:new Date(now).toISOString(),scope:['exact production GitHub CI','synthetic admin browser evidence','daily logo evidence'],release,admin:a,logo:l,health:scoreHealth({sha,observations,now})};
}
const safeRecord=(body,key)=>({...body,key,digest:digest({...body,key})});
export function validRecord(record,key){if(!record||record.key!==key||record.schema!==VERSION)return false;const {digest:checksum,...body}=record;return checksum===digest(body);}
async function createOnly(store,key,body){
 const candidate=safeRecord(body,key);
 await store.setJSON(key,candidate,{onlyIfNew:true});
 const saved=await store.get(key,{type:'json',consistency:'strong'});
 if(!validRecord(saved,key))throw Error('Evidence archive read-back failed');
 return saved;
}
const dateHst=iso=>new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Honolulu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
export async function saveEvidence(scan,{store=blobStore(STORE)}={}){
 if(scan.schema!==VERSION||!Number.isFinite(Date.parse(scan.checkedAt)))throw Error('Invalid scan evidence');
 // Every scheduled scan, including an unknown runtime identity, keeps an
 // immutable daily observation. Unknown identity cannot issue a certificate.
 const scope=validSha(scan.sha)&&validDeploy(scan.deployId)?scan.sha+'/'+scan.deployId:'unknown-identity';
 const healthStates=scan.health.components.flatMap(c=>c.probes.map(p=>[p.id,p.status,p.evidenceState]));
 const scanFingerprint=digest({sha:scan.sha,deployId:scan.deployId,admin:scan.admin,logo:scan.logo,decision:scan.release.decision,rows:scan.release.rows,healthStates});
 const scanKey=`scan/${dateHst(scan.checkedAt)}/${scope}/${scanFingerprint}`;
 if(!validSha(scan.sha)||!validDeploy(scan.deployId)||!scan.release.verifiedAt){
  if(scan.release.decision==='GO')throw Error('Unverified identity cannot certify');
  const saved=await createOnly(store,scanKey,{...scan,kind:'admin-interface-scan',certificateKey:null});
  const fp=digest({scope:'release-evidence',code:'identity-or-evidence-unknown'});
  await createOnly(store,`alert/${fp}/${scope}`,{schema:VERSION,kind:'dry-run-alert',fingerprint:fp,sha:scan.sha,scope:'release-evidence',code:'identity-or-evidence-unknown',detectedAt:scan.checkedAt,scanKey,delivery:'disabled'});
  return {certificate:null,saved};
 }
 // Store versions on evidence change. Timestamp alone does not create endless
 // repeated certification records; daily scans retain their own timestamp.
 const decisions={...scan.release};delete decisions.checkedAt;delete decisions.verifiedAt;
 const fingerprint=digest({release:decisions,admin:scan.admin,logo:scan.logo,healthStates});
 const certKey=`certificate/${scan.sha}/${scan.deployId}/${fingerprint}`;
 const certificate=await createOnly(store,certKey,{schema:VERSION,kind:'release-certificate',sha:scan.sha,deployId:scan.deployId,createdAt:scan.checkedAt,release:scan.release,health:scan.health,archive:'application-create-only (not cryptographically signed or independently locked)'});
 const saved=await createOnly(store,scanKey,{...scan,kind:'admin-interface-scan',certificateKey:certKey});
 const failed=scan.release.rows.filter(x=>x.status==='failed').map(x=>[x.workflow||'',x.name]).sort();
 const alarms=[...failed,...(scan.admin.state==='failed'?[['Admin Interface QA','browser failure']]:[]),...(scan.logo.state==='failed'?[['Logo Integrity','logo failure']]:[])];
 // One durable alert occurrence per fault fingerprint/build, never a real email.
 for(const [scope,code] of alarms){const fp=digest({scope,code});await createOnly(store,`alert/${fp}/${scan.sha}`,{schema:VERSION,kind:'dry-run-alert',fingerprint:fp,sha:scan.sha,scope,code,detectedAt:scan.checkedAt,certificateKey:certKey,delivery:'disabled'});}
 return {certificate,saved};
}
export async function listEvidence({kind='certificate',page=1,size=20,store=blobStore(STORE)}={}){
 if(!['certificate','scan','alert'].includes(kind)||!Number.isInteger(page)||page<1||!Number.isInteger(size)||size<1||size>50)throw Error('Invalid evidence query');
 const keys=[];for await(const p of store.list({prefix:kind+'/',paginate:true})){for(const b of p.blobs){keys.push(b.key);if(keys.length>2000)throw Error('Evidence history exceeds interactive limit; archive retained');}}
 const entries=[];for(let i=0;i<keys.length;i+=12){entries.push(...await Promise.all(keys.slice(i,i+12).map(async key=>{const r=await store.get(key,{type:'json',consistency:'strong'});if(!validRecord(r,key))throw Error('Evidence integrity check failed');return r;})));}
 entries.sort((a,b)=>String(b.createdAt||b.checkedAt||b.detectedAt).localeCompare(String(a.createdAt||a.checkedAt||a.detectedAt))||b.key.localeCompare(a.key));
 return {page,size,total:entries.length,records:entries.slice((page-1)*size,page*size)};
}
