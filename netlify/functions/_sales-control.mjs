import {activeReleaseGrant} from './_release-grant.mjs';
import {runtimeSalesExceptionMatches,readSalesException} from './_sales-exception.mjs';
import {exceptionMatches,storedRehearsalItems} from './_sales-exception-policy.mjs';
import {readPurchaseDeferral,readPurchaseWatch} from './_purchase-deferral.mjs';
import {currentApproval,deferralSatisfies,orderRequirementSatisfied,watchAllowsSales} from './_purchase-deferral-policy.mjs';
import { randomUUID } from 'node:crypto';
import { appendLaunchHistory } from './_launch-history.mjs';
// Only the protected production launch endpoint may write this store.
import { blobStore } from './_blob-store.mjs';
import { writeAudit } from './_audit.mjs';
import { AUREVA, releaseResult, REQUIRED_WORKFLOWS } from './_commissioning-policy.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
import { completeGithubListing } from './_commissioning-evidence.mjs';
import { stripeMode } from './_stripe.mjs';
import { currentTicketOffer, ticketPricingSchedule } from './_payments.mjs';
import { archiveHealth } from './_worm-archive.mjs';
import { env } from './_env.mjs';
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
  if(globalThis.Netlify?.context?.deploy?.published===false)return {...event,ticketSalesOpen:false,commissioningCheckoutDeferred:true};
  // Static flags never unlock AUREVA. A subsequent deployment must be certified
  // and explicitly reauthorized; unavailable authorization storage means closed.
  let open=false;
  try{
    const state=await salesAuthorization();
    if(state?.open!==true)return {...event,ticketSalesOpen:false};
    if(!(state.buildSha===PUBLISHED_BUILD_SHA)&&!await activeReleaseGrant(state))return {...event,ticketSalesOpen:false,commissioningCheckoutDeferred:true};
    return await runtimeSalesGates(state,event);
  }catch{}
  return {...event,ticketSalesOpen:open};
}
// Read-only gate evaluation; callers must separately verify deploy authorization.
export async function runtimeSalesGates(state,event){
  let open=false;
  try{
    const [rehearsal,archive]=await Promise.all([blobStore('wildones-rehearsal').get(AUREVA,{type:'json',consistency:'strong'}),archiveHealth()]);
    if(!await runtimeSalesExceptionMatches(state,rehearsal,event))return {...event,ticketSalesOpen:false};
    const offer=currentTicketOffer(AUREVA),schedule=ticketPricingSchedule(AUREVA);
    const configured=['DATABASE_URL','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','WILDONES_ADMIN_KEY','WILDONES_ADMIN_SESSION_SECRET','WILDONES_PASSPORT_SESSION_SECRET','WILDONES_TICKET_QR_SECRET','WILDONES_TICKET_ACCESS_SECRET','WILDONES_CHECKIN_KEY','WILDONES_CHECKIN_SESSION_SECRET','WILDONES_BAR_KEY','WILDONES_BAR_SESSION_SECRET','WILDONES_TURNSTILE_SITE_KEY','WILDONES_TURNSTILE_SECRET_KEY','RESEND_API_KEY','WILDONES_EMAIL_FROM','WILDONES_AUREVA_2026_VENUE_NAME','WILDONES_AUREVA_2026_VENUE_ADDRESS','WILDONES_INVITE_ACCESS_SECRET'].every(k=>Boolean(env(k)));
    if(state.purchaseDeferralId){
      event={...event,commissioningCheckoutDeferred:true};
      if(!watchAllowsSales(state,await readPurchaseDeferral({sha:state.buildSha}),await readPurchaseWatch(state)))return {...event,ticketSalesOpen:false};
    }
    open=state?.open===true&&state.eventId===AUREVA&&
      state.releaseVerified===true&&configured&&archive.healthy===true&&Boolean(rehearsal?.updatedAt)&&rehearsal.updatedAt===state.rehearsalUpdatedAt&&stripeMode()==='live'&&schedule.complete&&schedule.phases.map(p=>p.priceCents).join(',')==='5500,6500,7500'&&Boolean(offer?.priceCents)&&Number(env('WILDONES_AUREVA_2026_TICKET_CAPACITY'))===200&&Number(env('WILDONES_AUREVA_2026_DRINK_PACKAGE_PRICE_CENTS'))===7500&&Number(env('WILDONES_AUREVA_2026_DRINK_PACKAGE_CREDITS'))===6&&Number(env('WILDONES_AUREVA_2026_LATE_STAY_PRICE_CENTS'))===2500&&env('WILDONES_AUREVA_2026_LATE_STAY_DEPARTURE_TIME')==='10:00 AM'&&Date.now()<Date.parse(event.startsAt);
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
export async function deployedReleaseCertification({deployId}={}){
  const sha=PUBLISHED_BUILD_SHA;
  if(!publishedProduction()||!validBuild())return {sha,ready:false,reason:'Exact published build SHA unavailable.'};
  try{
    const [runs,checks]=await Promise.all([
      completeGithubListing(github,'actions/runs?event=push&head_sha='+sha,'workflow_runs'),
      completeGithubListing(github,'commits/'+sha+'/check-runs?filter=latest','check_runs')
    ]);
    const certification=runs.filter(x=>x.name==='Release Certification').sort((a,b)=>b.run_number-a.run_number)[0];
    if(!certification||!REQUIRED_WORKFLOWS.every(n=>runs.some(x=>x.name===n)))return {sha,ready:false,reason:'Required release workflows are missing.'};
    const jobs=await completeGithubListing(github,'actions/runs/'+certification.id+'/jobs?filter=latest','jobs');
    const result=releaseResult({sha,runs,jobs,checks});
    if(deployId){
      const qa=runs.filter(x=>x.name==='Production visual QA').sort((a,b)=>b.run_number-a.run_number)[0];
      const exactJobs=await completeGithubListing(github,'actions/runs/'+qa.id+'/jobs?filter=latest','jobs');
      const sync=exactJobs.find(j=>j.name==='Confirm production deployment'&&j.status==='completed'&&j.conclusion==='success');
      const attestation=sync?.steps?.find(s=>s.name==='Attest exact deploy '+deployId&&s.status==='completed'&&s.conclusion==='success');
      if(!attestation)return {...result,ready:false,reason:'Hosted QA did not attest this exact deploy ID.'};
      return {...result,deployId,qaRunId:qa.id,deploySyncJobId:sync.id};
    }
    return result;
  }catch{return {sha,ready:false,reason:'GitHub release evidence could not be verified.'};}
}
export async function persistSalesAuthorization({open,report,release,rehearsalUpdatedAt,certificate,event,salesException}){
  if(!publishedProduction()||!validBuild()||globalThis.Netlify?.context?.deploy?.published===false)throw Error('Published production build required.');
  if(open&&(!certificate?.id||!certificate?.digest||certificate.details?.decision!=='GO'||!rehearsalUpdatedAt||!orderRequirementSatisfied(report)||release?.ready!==true||release.sha!==PUBLISHED_BUILD_SHA))throw Error('Commissioning authorization prerequisites changed.');
  let approved;
  if(open&&deferralSatisfies(report)){
    approved=await readPurchaseDeferral();
    if(!currentApproval(approved,PUBLISHED_BUILD_SHA)||approved.id!==report.deferral.id||certificate.details.report?.deferral?.id!==approved.id)throw Error('Deferral approval changed.');
  }
  let exception;
  if(open&&salesException?.approved===true){
    exception=await readSalesException();
    const rehearsal=await blobStore('wildones-rehearsal').get(AUREVA,{type:'json',consistency:'strong'});
    if(!exceptionMatches(exception,{sha:PUBLISHED_BUILD_SHA,runbook:{updatedAt:rehearsal?.updatedAt,items:storedRehearsalItems(rehearsal)},event})||exception.id!==salesException.id||certificate.details.salesException?.id!==exception.id||certificate.details.salesScope!=='sales-only'||rehearsalUpdatedAt!==exception.rehearsalUpdatedAt)throw Error('Sales-only approval changed.');
  } else if(open&&certificate.details.salesScope==='sales-only')throw Error('Sales-only certificate lacks current approval.');
  const store=db(),before=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if(before&&(!before.etag||before.data?.eventId!==AUREVA))throw Error('Sales authorization record is invalid.');
  const now=new Date().toISOString(),operationId=randomUUID();
  const next={eventId:AUREVA,open,buildSha:PUBLISHED_BUILD_SHA,releaseVerified:open===true,updatedAt:now,operationId,
    ...(open?{openedAt:now,commissioningTicketId:report.controlledOrder?.ticketId||null,...(approved?{purchaseDeferralId:approved.id}:{}),...(exception?{salesExceptionId:exception.id,salesScope:'sales-only'}:{}),reportGeneratedAt:report.generatedAt,rehearsalUpdatedAt,certificateId:certificate.id,certificateDigest:certificate.digest}:{closedAt:now})};
  // The audit is durable before a state change; no silent overwrites.
  await writeAudit({eventId:AUREVA,action:open?'sales.first_light_open_requested':'sales.first_light_close_requested',actor:'admin',targetType:'event',targetId:AUREVA,detail:{buildSha:PUBLISHED_BUILD_SHA,reportGeneratedAt:next.reportGeneratedAt||null,purchaseDeferralId:next.purchaseDeferralId||null,salesExceptionId:next.salesExceptionId||null,salesScope:next.salesScope||null},strict:true});
  const requested=await appendLaunchHistory(open?'sales_open_requested':'sales_close_requested',{operationId,previousOpen:before?.data?.open===true,certificateId:certificate?.id||null,certificateDigest:certificate?.digest||null,salesExceptionId:next.salesExceptionId||null,salesScope:next.salesScope||null},{id:operationId});
  const result=await store.setJSON(key,next,before?{onlyIfMatch:before.etag}:{onlyIfNew:true});
  if(result?.modified!==true)throw Error('Sales authorization changed concurrently. Recheck before retrying.');
  const actual=await salesAuthorization();
  if(actual?.open!==open||actual.buildSha!==PUBLISHED_BUILD_SHA||actual.updatedAt!==now)throw Error('Sales authorization must be reverified.');
  await appendLaunchHistory(open?'sales_open_verified':'sales_close_verified',{operationId,requestDigest:requested.digest,authorizationOpen:actual.open,updatedAt:actual.updatedAt,certificateId:actual.certificateId||null},{id:operationId});
  await writeAudit({eventId:AUREVA,action:open?'sales.first_light_opened':'sales.first_light_closed',actor:'admin',targetType:'event',targetId:AUREVA,detail:{buildSha:PUBLISHED_BUILD_SHA},strict:true});
  return {open,buildSha:PUBLISHED_BUILD_SHA,updatedAt:now};
}
