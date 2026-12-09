// Only the protected production launch endpoint may write this store.
import { blobStore } from './_blob-store.mjs';
import { writeAudit } from './_audit.mjs';
import { AUREVA, releaseResult, REQUIRED_WORKFLOWS } from './_commissioning-policy.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
import { stripeMode } from './_stripe.mjs';
import { currentTicketOffer } from './_payments.mjs';
const STORE='wildones-sales-authorization';
export const publishedProduction=()=>globalThis.Netlify?.context?.deploy?.context==='production';
export const validBuild=()=>/^[a-f0-9]{40}$/.test(PUBLISHED_BUILD_SHA);
const key=AUREVA+'/first-light';
const db=()=>blobStore(STORE);
export async function salesAuthorization(){
  if(!publishedProduction()||!validBuild())return null;
  return db().get(key,{type:'json',consistency:'strong'});
}
export async function runtimeEvent(event){
  if(!event||event.eventId!==AUREVA)return event;
  // Static flags never unlock AUREVA. A subsequent deployment must be certified
  // and explicitly reauthorized; unavailable authorization storage means closed.
  let open=false;
  try{
    const state=await salesAuthorization();
    const offer=currentTicketOffer(AUREVA);
    open=state?.open===true&&state.eventId===AUREVA&&state.buildSha===PUBLISHED_BUILD_SHA&&
      state.releaseVerified===true&&stripeMode()==='live'&&Boolean(offer?.priceCents)&&Date.now()<Date.parse(event.startsAt);
  }catch{}
  return {...event,ticketSalesOpen:open};
}
async function github(path){
  const res=await fetch('https://api.github.com/repos/AstroTat808/enterwildones/'+path,{
    headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'enterwildones-launch-control'},signal:AbortSignal.timeout(10000)
  });
  if(!res.ok)throw Error('GitHub release verification unavailable.');
  return res.json();
}
export async function deployedReleaseCertification(){
  const sha=PUBLISHED_BUILD_SHA;
  if(!publishedProduction()||!validBuild())return {sha,ready:false,reason:'Exact published build SHA unavailable.'};
  try{
    const [r,c]=await Promise.all([github('actions/runs?event=push&head_sha='+sha+'&per_page=100'),github('commits/'+sha+'/check-runs?filter=latest&per_page=100')]);
    if(!Array.isArray(r.workflow_runs)||!Array.isArray(c.check_runs)||r.total_count>100||c.total_count>100)throw Error('Incomplete release results.');
    const certification=r.workflow_runs.filter(x=>x.name==='Release Certification').sort((a,b)=>b.run_number-a.run_number)[0];
    if(!certification||!REQUIRED_WORKFLOWS.every(n=>r.workflow_runs.some(x=>x.name===n)))return {sha,ready:false,reason:'Required release workflows are missing.'};
    const j=await github('actions/runs/'+certification.id+'/jobs?filter=latest&per_page=100');
    if(!Array.isArray(j.jobs)||j.total_count>100)throw Error('Incomplete release job results.');
    return releaseResult({sha,runs:r.workflow_runs,jobs:j.jobs,checks:c.check_runs});
  }catch{return {sha,ready:false,reason:'GitHub release evidence could not be verified.'};}
}
export async function persistSalesAuthorization({open,report,release}){
  if(!publishedProduction()||!validBuild())throw Error('Published production build required.');
  if(open&&(report?.ready!==true||report?.orderVerified!==true||release?.ready!==true||release.sha!==PUBLISHED_BUILD_SHA))throw Error('Commissioning authorization prerequisites changed.');
  const store=db(),before=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if(before&&(!before.etag||before.data?.eventId!==AUREVA))throw Error('Sales authorization record is invalid.');
  const now=new Date().toISOString();
  const next={eventId:AUREVA,open,buildSha:PUBLISHED_BUILD_SHA,releaseVerified:open===true,updatedAt:now,
    ...(open?{openedAt:now,commissioningTicketId:report.controlledOrder?.ticketId,reportGeneratedAt:report.generatedAt}:{closedAt:now})};
  // The audit is durable before a state change; no silent overwrites.
  await writeAudit({eventId:AUREVA,action:open?'sales.first_light_open_requested':'sales.first_light_close_requested',actor:'admin',targetType:'event',targetId:AUREVA,detail:{buildSha:PUBLISHED_BUILD_SHA,reportGeneratedAt:next.reportGeneratedAt||null},strict:true});
  const result=await store.setJSON(key,next,before?{onlyIfMatch:before.etag}:{onlyIfNew:true});
  if(result?.modified!==true)throw Error('Sales authorization changed concurrently. Recheck before retrying.');
  const actual=await salesAuthorization();
  if(actual?.open!==open||actual.buildSha!==PUBLISHED_BUILD_SHA||actual.updatedAt!==now)throw Error('Sales authorization must be reverified.');
  await writeAudit({eventId:AUREVA,action:open?'sales.first_light_opened':'sales.first_light_closed',actor:'admin',targetType:'event',targetId:AUREVA,detail:{buildSha:PUBLISHED_BUILD_SHA},strict:true});
  return {open,buildSha:PUBLISHED_BUILD_SHA,updatedAt:now};
}
