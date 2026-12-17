import {blobStore} from './_blob-store.mjs';
import {sha256,normalizedEmail,normalizedPhone} from './_stores.mjs';
export const cohort=()=>blobStore('wildones-request-cohort-v1');
export const get=(s,k)=>s.get(k,{type:'json',consistency:'strong'});
export const claim=async(s,k,v)=>(await s.setJSON(k,v,{onlyIfNew:true}))?.modified===true;
export const eventId='aureva-2026';
export const mailKey=(kind,id)=>'request-v1-'+kind+'-'+sha256(id);
export function uniqueContact(row,rows){
 return [normalizedEmail,normalizedPhone].every((fn,i)=>{
   const field=i?'phone':'email';
   return fn(row[field]) && rows.filter(r=>fn(r[field])===fn(row[field])).length===1;
 });
}
export async function activated(user){
 try{
  const store=cohort(), member=await get(store,'member/'+user.userId);
  if(member?.emailHash===sha256(normalizedEmail(user.email)))
   await claim(store,'activated/'+user.userId,{at:new Date().toISOString(),digest:member.digest});
 }catch{console.warn('Passport activation metric unavailable');}
}
export function purchased(t,id){
 return t.eventId===eventId && t.userId===id && ['paid','checked_in'].includes(t.status)
  && t.ticketSource!=='comp' && String(t.paymentId||'').startsWith('cs_live_');
}
export function metrics(rows){
 const accepted=rows.filter(r=>r.delivery?.providerId);
 const delivered=accepted.filter(r=>r.delivery.status==='delivered').length;
 const active=rows.filter(r=>r.activation);
 const converted=active.filter(r=>r.tickets.some(t=>purchased(t,r.id)&&
  Date.parse(t.paidAt||t.createdAt)>=Date.parse(r.activation.at))).length;
 const rate=(x,y)=>y?Math.round(x*1000/y)/10:null;
 return {provisioned:rows.length,accepted:accepted.length,delivered,deliveryRate:rate(delivered,accepted.length),
  activated:active.length,activationRate:rate(active.length,rows.length),converted,conversionRate:rate(converted,active.length)};
}
export function eligible(row,user,activation,tickets,apps){
 return row.marketingOptIn===true && user.marketingOptIn!==false && !user.unsubscribedAt &&
  activation && !tickets.some(t=>t.userId===user.userId||normalizedEmail(t.email)===normalizedEmail(user.email)) &&
  !apps.some(a=>(a.userId===user.userId||normalizedEmail(a.email)===normalizedEmail(user.email)) &&
   (a.marketingOptIn===false||a.unsubscribedAt||['declined','rejected','revoked'].includes(a.status)));
}

export function identityApproval(user){
 const id='usr_'+sha256(normalizedEmail(user.email)).slice(0,32);
 const phone=normalizedPhone(user.phone);
 if(!/^\d{10}$/.test(phone)||user.userId!==id||!user.fullName?.trim())return null;
 return sha256(JSON.stringify(['passport-recovery-v1',id,phone,user.fullName.trim()]));
}
export async function pilotStep(user,step){
 if(user.source!=='verified_history_recovery')return;
 try{
  const s=cohort(),pilot=await get(s,'pilot');
  if(pilot?.id!==user.userId||pilot.proof!==identityApproval(user))return;
  if(step==='loaded'&&!await get(s,'pilot-login'))return;
  await claim(s,'pilot-'+step,{id:user.userId,at:new Date().toISOString()});
 }catch{console.warn('Pilot verification unavailable');}
}
export function pilotReady(pilot,login,loaded){
 return Boolean(pilot?.id&&pilot.id===login?.id&&pilot.id===loaded?.id&&
  Date.parse(pilot.at)<=Date.parse(login.at)&&Date.parse(login.at)<=Date.parse(loaded.at));
}
