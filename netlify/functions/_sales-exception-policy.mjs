// A sales-only exception never certifies the underlying operational evidence.
import {optionalRehearsal} from './_launch-commissioning.mjs';
export const SALES_EXCEPTION_CONFIRMATION='AUTHORIZE AUREVA SALES ONLY';
export const SALES_EXCEPTION_POLICY='aureva-sales-only-v1';
export const MAX_SALES_EXCEPTION_MS=7*24*60*60*1000;
export const EVENT_READINESS_BUFFER_MS=48*60*60*1000;
export const SALES_ONLY_GATE_IDS=Object.freeze(['waiver-qr','gate-scan','refund','failed-payment','waiver-legal-approval','safety-briefing','late-stay-verify','offline-fallback']);
export const REQUIRED_REHEARSAL_IDS=Object.freeze(['pricing-approved','invitation-approval','invite-email-delivery','stripe-checkout','live-stripe-payment','waiver-qr','passport-login','gate-scan','drink-package','late-stay-addon','bartender-redemption','refund','failed-payment','waiver-legal-approval','site-safety-inspection','safety-briefing','late-stay-verify','waiver-archive-restore','offline-fallback']);
// This policy applies exclusively to AUREVA; follow its authoritative optional-item rules.
const optional=id=>optionalRehearsal(id,'aureva-2026');
const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
const sameIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((id,i)=>id===b[i]);
export function pendingSalesOnlyIds(items){
  if(!Array.isArray(items)||new Set(items.map(x=>x?.id)).size!==items.length||
    items.some(x=>!x||!REQUIRED_REHEARSAL_IDS.includes(x.id)&&!optional(x.id)||!['pending','passed','failed'].includes(x.status)))return null;
  const byId=new Map(items.map(x=>[x.id,x.status]));
  if(REQUIRED_REHEARSAL_IDS.some(id=>!byId.has(id)||byId.get(id)==='failed'||(byId.get(id)!=='passed'&&!SALES_ONLY_GATE_IDS.includes(id))))return null;
  return SALES_ONLY_GATE_IDS.filter(id=>byId.get(id)==='pending');
}
// Runtime uses the authoritative strong-consistency stored checklist, not UI claims.
export function storedRehearsalItems(stored){
  if(!stored?.items||typeof stored.items!=='object'||Array.isArray(stored.items))return null;
  return Object.entries(stored.items).map(([id,v])=>({id,status:v?.status}));
}
export function allAdmissionGatesPassed(stored){
  const items=storedRehearsalItems(stored);
  return Boolean(items&&pendingSalesOnlyIds(items)?.length===0);
}
export function salesExceptionCandidate({event,ready,runbook,release,orderSatisfied,commercialTerms,now=Date.now()}){
  const ids=pendingSalesOnlyIds(runbook?.items);
  return Boolean(event?.eventId==='aureva-2026'&&event.ticketSalesOpen!==true&&Date.parse(event.startsAt)-EVENT_READINESS_BUFFER_MS>now&&
    ready?.coreReady===true&&ready?.archive?.healthy===true&&ready?.config?.stripeMode==='live'&&
    release?.ready===true&&/^[a-f0-9]{40}$/.test(release.sha||'')&&orderSatisfied===true&&commercialTerms===true&&validTime(runbook?.updatedAt)&&ids?.length);
}
export function validSalesException(a,sha,now=Date.now()){
  const approved=Date.parse(a?.approvedAt),expires=Date.parse(a?.expiresAt);
  return Boolean(a?.eventId==='aureva-2026'&&a.policy===SALES_EXCEPTION_POLICY&&a.scope==='sales-only'&&a.actor==='authenticated_admin'&&
    a.buildSha===sha&&/^[a-f0-9]{40}$/.test(sha||'')&&/^[a-f0-9-]{36}$/.test(a.id||'')&&validTime(a.rehearsalUpdatedAt)&&
    a.ownerAttestation===SALES_EXCEPTION_CONFIRMATION&&Number.isFinite(approved)&&approved<=now&&Number.isFinite(expires)&&expires>approved&&expires-approved<=MAX_SALES_EXCEPTION_MS&&
    Array.isArray(a.gateIds)&&a.gateIds.length>0&&sameIds(a.gateIds,SALES_ONLY_GATE_IDS.filter(id=>a.gateIds.includes(id))));
}
export function exceptionMatches(a,{sha,runbook,event,now=Date.now()}){
  return Boolean(validSalesException(a,sha,now)&&Date.parse(a.expiresAt)>now&&event?.eventId==='aureva-2026'&&Date.parse(a.expiresAt)<=Date.parse(event.startsAt)-EVENT_READINESS_BUFFER_MS&&
    a.rehearsalUpdatedAt===runbook?.updatedAt&&sameIds(a.gateIds,pendingSalesOnlyIds(runbook?.items)));
}
