import {loadRules,rewardStore,defaults} from './_reward-rules.mjs';
export const currentRules=()=>loadRules(blobStore(rewardStore));
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {listEvents} from './_events.mjs';
import {LEGACY_EVENT} from './_community-policy.mjs';
import {buildProfiles} from './_user-management-model.mjs';
import {loyalty} from './_crm-studio.mjs';
import {readVerifiedPassportSession} from './_passport-auth.mjs';

export function salePhase(event,now=Date.now(),policy=defaults){
 // Closed sales still use the existing commissioning-only policy.
 if(!event.ticketSalesOpen)return {phase:'ordinary'};
 const raw=env('WILDONES_'+event.eventId.toUpperCase().replace(/[^A-Z0-9]/g,'_')+'_GENERAL_SALE_AT');
 if(!raw)return {phase:'ordinary'};
 const at=Date.parse(raw);
 if(!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-]\d\d:\d\d)$/.test(raw)||
    !Number.isFinite(at)||new Date(raw.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==raw.slice(0,10))return {phase:'invalid'};
 if(now>=at)return {phase:'ordinary'};
 if(!policy)return {phase:'invalid'};
 const early=at-policy.hours*3600000;
 return {phase:now>=early?'champion':'waiting',general:at,early,access:policy.access};
}

async function owned(name,id){
 const store=blobStore(name),out=[];
 for await(const page of store.list({paginate:true})){
  const keys=page.blobs.filter(b=>!b.key.includes('/checkout-latest/')&&!b.key.includes('/addon-latest/'));
  for(let i=0;i<keys.length;i+=12){
   const batch=await Promise.all(keys.slice(i,i+12).map(async({key})=>{
    const row=await store.get(key,{type:'json',consistency:'strong'});
    if(!row||typeof row!=='object')throw Error('Incomplete loyalty data');
    return row.userId===id?{key,row}:null;
   }));
   out.push(...batch.filter(Boolean));
  }
 }
 return out;
}

export async function guestLoyalty(user,policy){
 try{
  const id=user.userId,opts={type:'json',consistency:'strong'};
  const [payments,tickets,checkins,legacy,staff]=await Promise.all([
   owned(STORES.payments,id),owned(STORES.tickets,id),owned(STORES.checkins,id),
   blobStore('wildones-legacy-community').get('member/'+id,opts),
   blobStore('wildones-crm-v1').get('staff/'+id,opts)
  ]);
  const events=[...listEvents({includeHidden:true}),{eventId:LEGACY_EVENT}];
  const {profiles:[p],ambiguous}=buildProfiles({users:[{key:id,row:user}],payments,tickets,checkins,legacy:legacy?[{row:legacy}]:[]},events);
  if(p.value.unresolved||ambiguous)return null;
  const score=loyalty(p,events,Date.now(),policy||await currentRules());
  return {score,eligible:!staff?.blocked&&user.status==='active'&&score.presale};
 }catch{return null}
}

export async function windowAllowed(req,event,user,session){
 if(salePhase(event).phase==='ordinary')return true;
 const policy=await currentRules().catch(()=>null);
 const {phase}=salePhase(event,Date.now(),policy);
 if(phase==='ordinary')return true;
 if(phase!=='champion'||!user?.userId||user.status!=='active')return false;
 const verified=session||await readVerifiedPassportSession(req);
 if(verified?.userId!==user.userId||verified.email!==user.email)return false;
 return (await guestLoyalty(user,policy))?.eligible===true;
}
