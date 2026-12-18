import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {listEvents} from './_events.mjs';
import {LEGACY_EVENT} from './_community-policy.mjs';
import {buildProfiles} from './_user-management-model.mjs';
import {loyalty} from './_crm-studio.mjs';
import {readVerifiedPassportSession} from './_passport-auth.mjs';

export function salePhase(event,now=Date.now()){
 // Closed sales still use the existing commissioning-only policy.
 if(!event.ticketSalesOpen)return {phase:'ordinary'};
 const raw=env('WILDONES_'+event.eventId.toUpperCase().replace(/[^A-Z0-9]/g,'_')+'_GENERAL_SALE_AT');
 if(!raw)return {phase:'ordinary'};
 const at=Date.parse(raw);
 if(!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-]\d\d:\d\d)$/.test(raw)||
    !Number.isFinite(at)||new Date(raw.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==raw.slice(0,10))return {phase:'invalid'};
 if(now>=at)return {phase:'ordinary'};
 return {phase:now>=at-86400000?'champion':'waiting',general:at,early:at-86400000};
}

async function owned(name,id){
 const store=blobStore(name),out=[];
 for await(const page of store.list({paginate:true})){
  const keys=page.blobs.filter(b=>!b.key.includes('/checkout-latest/'));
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

export async function guestLoyalty(user){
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
  const score=loyalty(p,events);
  return {score,eligible:!staff?.blocked&&user.status==='active'&&score.tier==='Champion'};
 }catch{return null}
}

export async function windowAllowed(req,event,user,session){
 const {phase}=salePhase(event);
 if(phase==='ordinary')return true;
 if(phase!=='champion'||!user?.userId||user.status!=='active')return false;
 const verified=session||await readVerifiedPassportSession(req);
 if(verified?.userId!==user.userId||verified.email!==user.email)return false;
 return (await guestLoyalty(user))?.eligible===true;
}
