import {createHash} from 'node:crypto';
import {LEGACY_EVENT,FIRST_CYCLE,REALMS} from './_community-policy.mjs';
export const benefits={admission:'Complimentary admission',vip:'VIP service · priority entry',merch:'Merchandise pickup'};
const hash=s=>createHash('sha256').update(s).digest('hex');
export const batchKey=(event,kind)=>'awards/'+event+'/'+kind;
export const claimKey=(event,kind,id)=>'claims/'+event+'/'+kind+'/'+hash(id);
export const read=(store,key)=>store.get(key,{type:'json',consistency:'strong'});
export function leaderboard(s,cycle){
 const mapping=new Map(s.events.filter(e=>e.cycleId===cycle&&REALMS.includes(e.realm)).map(e=>[e.eventId,e.realm]));
 if(cycle===FIRST_CYCLE)mapping.set(LEGACY_EVENT,'night');
 return s.profiles.filter(p=>p.status==='active'&&p.loyalty&&!p.staff?.blocked&&!p.security?.suspended&&!p.duplicates.length)
 .map(p=>{
  const realms=new Set(p.realms.filter(r=>r.attended&&mapping.has(r.id)).map(r=>mapping.get(r.id)));
  return {id:p.id,name:p.name,score:p.loyalty.score,count:realms.size,tickets:p.tickets,tie:hash(cycle+'/'+p.id)};
 }).filter(p=>p.count).sort((a,b)=>b.count-a.count||b.score-a.score||a.tie.localeCompare(b.tie));
}
export function plan(s,event,kind,limit,min,item=''){
 if(!event?.cycleId||!Object.hasOwn(benefits,kind)||!Number.isInteger(limit)||limit<1||limit>200||
    !Number.isInteger(min)||min<1||min>4||typeof item!=='string'||item.length>80||/[\x00-\x1f]/.test(item)||kind==='merch'&&!item.trim())throw Error('Invalid batch');
 const rows=leaderboard(s,event.cycleId).filter(p=>{
  if(p.count<min)return false;
  const tickets=p.tickets.filter(t=>t.eventId===event.eventId);
  if(kind==='admission')return !tickets.length;
  if(kind==='vip')return tickets.some(t=>t.status==='paid'&&t.passType!=='vip'&&(t.ticketSource==='comp'||t.paymentId?.startsWith('cs_live_')));
  return true;
 }).slice(0,limit);
 const batch={eventId:event.eventId,kind,item:kind==='merch'?item.trim():'',limit,min,winners:rows.map(r=>r.id)};
 return {rows,batch,version:hash(JSON.stringify(batch))};
}
export async function reserveClaim(store,event,kind,id,now){
 const batch=await read(store,batchKey(event,kind));
 if(!batch||batch.eventId!==event||batch.kind!==kind||!batch.winners.includes(id))return false;
 return !!(await store.setJSON(claimKey(event,kind,id),{status:'processing',at:now},{onlyIfNew:true}))?.modified;
}
export async function wallet(store,id,events,now=Date.now()){
 const entries=await Promise.all(events.flatMap(e=>Object.entries(benefits).map(async([kind,label])=>{
  const batch=await read(store,batchKey(e.eventId,kind));
  if(!batch?.winners.includes(id))return null;
  const claim=await read(store,claimKey(e.eventId,kind,id));
  const expired=now>=Date.parse(kind==='merch'?e.endsAt:e.startsAt);
  return {kind,label,eventId:e.eventId,event:e.name,item:batch.item,earned:batch.at,status:claim?.status||(expired?'expired':'available'),at:claim?.at};
 })));
 return entries.filter(Boolean);
}
