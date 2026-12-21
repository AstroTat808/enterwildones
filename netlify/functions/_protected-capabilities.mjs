// Capability policy for the proposed, not-enrolled individual-role model.
// No production actor verifier exists in _admin-auth; the default denies every
// sensitive operation. Never derive actor identity from a shared admin cookie,
// bearer, route parameter, form body or claimed role.
import { ORIGIN } from './_platform-evidence-policy.mjs';
import { REALMS } from './_technical-incident-policy.mjs';
export const ACTOR_POLICY_VERSION='protected-actions-v1';
const allowed=Object.freeze({
 'incident.ack':['MA','T','O'],'incident.assign':['MA','T','O'],'incident.remediation':['MA','T','O'],'incident.resolve':['MA','T','O'],'incident.escalate':['MA','T','O'],
 'safe-fix.confirm':['MA'],'safe-fix.rollback':['MA'],'rehearsal.submit':['MA','T','O'],'rehearsal.approve':['MA'],'admission.issue':['MA'],
 'sales.reopen':['MA'],'sales.suspend':['MA'],'budget.draft':['MA','F'],'budget.approve':['MA']
});
export const validActorId=x=>typeof x==='string'&&/^actor_[a-f0-9]{32}$/.test(x);
export function actorAllowed(actor,{capability,realm,now=Date.now()}){
 return Boolean(actor?.verifiedIndividual===true&&actor.machine!==true&&validActorId(actor.id)&&Object.hasOwn(allowed,capability)&&allowed[capability].includes(actor.role)&&REALMS.includes(realm)&&
 Array.isArray(actor.grants)&&actor.grants.some(g=>g?.capability===capability&&g.realm===realm)&&
 Number.isFinite(actor.expiresAt)&&actor.expiresAt>now&&Number.isFinite(actor.reauthenticatedAt)&&actor.reauthenticatedAt<=now&&now-actor.reauthenticatedAt<=300000);
}
export async function authorizeProtectedAction({request,capability,realm,verifyActor=async()=>null,verifyCsrf=async()=>false,now=Date.now()}){
 if(request?.method!=='POST'||new URL(request.url).origin!==ORIGIN||request.headers.get('origin')!==ORIGIN||request.headers.get('sec-fetch-site')==='cross-site')return null;
 try{
  const actor=await verifyActor(request);
  if(!actorAllowed(actor,{capability,realm,now})||await verifyCsrf(request,actor)!==true)return null;
  return {id:actor.id,role:actor.role,realm,capability,policy:ACTOR_POLICY_VERSION};
 }catch{return null;}
}
