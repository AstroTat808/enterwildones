import {randomUUID,createHash} from 'node:crypto';
import {commissioningCheckoutAllowed} from './_checkout-access.mjs';
import {blobStore} from './_blob-store.mjs';
import {appendLaunchHistory} from './_launch-history.mjs';
import {archiveEvidence,verifyEvidence,archiveHealth} from './_worm-archive.mjs';
import {writeAudit} from './_audit.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
import {exactCommercialTerms} from './_commissioning-policy.mjs';
import {orderRequirementSatisfied} from './_purchase-deferral-policy.mjs';
import {SALES_EXCEPTION_CONFIRMATION,SALES_EXCEPTION_POLICY,MAX_SALES_EXCEPTION_MS,EVENT_READINESS_BUFFER_MS,pendingSalesOnlyIds,validSalesException,exceptionMatches,salesExceptionCandidate,storedRehearsalItems,allAdmissionGatesPassed} from './_sales-exception-policy.mjs';
const EVENT='aureva-2026',STORE='wildones-sales-exception',key=EVENT+'/approval';
const production=()=>globalThis.Netlify?.context?.deploy?.context==='production'&&/^[a-f0-9]{40}$/.test(PUBLISHED_BUILD_SHA);
const db=()=>blobStore(STORE);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const scope=id=>'sales-exception/'+EVENT+'/'+id;
export async function readSalesException({sha=PUBLISHED_BUILD_SHA}={}){
  if(!production())return null;
  const record=await db().get(key,{type:'json',consistency:'strong'});
  if(!record)return null;
  const {archiveDigest,...approval}=record;
  if(!validSalesException(approval,sha)||archiveDigest!==digest(approval)||!await verifyEvidence(scope(approval.id),archiveDigest))return null;
  return approval;
}
export async function approveSalesException({event,ready,runbook,report,release}){
  if(!production()||release?.sha!==PUBLISHED_BUILD_SHA||!salesExceptionCandidate({event,ready,runbook,release,orderSatisfied:orderRequirementSatisfied(report),commercialTerms:exactCommercialTerms(ready.pricing,ready.inventory)}))throw Error('Sales exception preconditions not met.');
  const old=await db().getWithMetadata(key,{type:'json',consistency:'strong'});
  if(old&&!old.etag)throw Error('Approval version unavailable.');
  if(exceptionMatches(await readSalesException(),{sha:PUBLISHED_BUILD_SHA,runbook,event}))throw Error('A current sales-only approval exists.');
  const now=Date.now(),approval={id:randomUUID(),eventId:EVENT,buildSha:PUBLISHED_BUILD_SHA,policy:SALES_EXCEPTION_POLICY,scope:'sales-only',actor:'authenticated_admin',ownerAttestation:SALES_EXCEPTION_CONFIRMATION,approvedAt:new Date(now).toISOString(),expiresAt:new Date(Math.min(now+MAX_SALES_EXCEPTION_MS,Date.parse(event.startsAt)-EVENT_READINESS_BUFFER_MS)).toISOString(),rehearsalUpdatedAt:runbook.updatedAt,gateIds:pendingSalesOnlyIds(runbook.items)};
  // Compare against a fresh authoritative checklist before persisting.
  const stored=await blobStore('wildones-rehearsal').get(EVENT,{type:'json',consistency:'strong'});
  if(!exceptionMatches(approval,{sha:PUBLISHED_BUILD_SHA,runbook:{updatedAt:stored?.updatedAt,items:storedRehearsalItems(stored)},event,now}))throw Error('Rehearsal evidence changed.');
  const receipt=await archiveEvidence(scope(approval.id),approval);
  if(receipt.digest!==digest(approval)||!await verifyEvidence(scope(approval.id),receipt.digest))throw Error('Approval archive unavailable.');
  await appendLaunchHistory('sales_exception_approved',approval,{id:approval.id,archive:true});
  await writeAudit({eventId:EVENT,action:'commissioning.sales_exception_approved',actor:'admin',targetType:'event',targetId:EVENT,detail:{id:approval.id,buildSha:approval.buildSha,expiresAt:approval.expiresAt,gateIds:approval.gateIds,scope:'sales-only'},strict:true});
  const result=await db().setJSON(key,{...approval,archiveDigest:receipt.digest},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});
  if(result?.modified!==true||(await readSalesException())?.id!==approval.id)throw Error('Sales-only approval not verified.');
  return approval;
}
export async function runtimeSalesExceptionMatches(state,rehearsal,event){
  if(!state?.salesExceptionId)return !state?.salesScope;
  const a=await readSalesException({sha:state.buildSha});
  return Boolean(state.salesScope==='sales-only'&&a?.id===state.salesExceptionId&&exceptionMatches(a,{sha:state.buildSha,runbook:{updatedAt:rehearsal?.updatedAt,items:storedRehearsalItems(rehearsal)},event}));
}
// Even after sales close or a new release is deployed, no public admission on
// an operationally uncertified AUREVA. Other realms and preview tests unchanged.
export async function admissionReadiness(event,app,ticket){
  const eventId=ticket?.eventId||event?.eventId;
  if(eventId!==EVENT||globalThis.Netlify?.context?.deploy?.context!=='production')return true;
  if(event?.eventId!==EVENT)return false;
  try{
    const [stored,archive]=await Promise.all([blobStore('wildones-rehearsal').get(EVENT,{type:'json',consistency:'strong'}),archiveHealth()]);
    if(archive?.healthy!==true)return false;
    if(allAdmissionGatesPassed(stored))return true;
    // An existing, precisely linked commissioning identity may exercise the
    // physical devices before the readiness deadline. No customer admission
    // or late-stay/bar authorization at or near the actual event is excepted.
    return Boolean(pendingSalesOnlyIds(storedRehearsalItems(stored))?.length&&Date.parse(event.startsAt)-EVENT_READINESS_BUFFER_MS>Date.now()&&
      ticket?.eventId===EVENT&&app?.eventId===EVENT&&app.applicationId===ticket.applicationId&&app.userId===ticket.userId&&
      commissioningCheckoutAllowed(event,null,app.email));
  }catch{return false;}
}
