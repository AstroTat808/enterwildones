import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
export const digest=s=>createHash('sha256').update(s).digest('hex');
export const address=p=>p.email.trim().toLowerCase();
export function tags(value){
 const list=[...new Set(value.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean))];
 if(list.length>25||list.some(t=>t.length>48||!/^[-\p{L}\p{N} _]+$/u.test(t)))throw Error('Invalid tags');
 return list;
}
export function eligible(profiles,all,blocked){
 const counts=new Map();
 for(const p of all)counts.set(address(p),(counts.get(address(p))||0)+1);
 return profiles.filter(p=>{
  const email=address(p),records=[...p.applications,...p.history].filter(a=>typeof a.marketingOptIn==='boolean');
  return !p.staff?.blocked&&p.status==='active'&&!p.security?.suspended&&counts.get(email)===1&&!p.duplicates.length&&
   /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!blocked.has(digest(email))&&
   records.some(a=>a.marketingOptIn&&a.email?.trim().toLowerCase()===email)&&records.every(a=>a.marketingOptIn);
 });
}
export function unsubscribeToken(key,hash){
 if(!key||!/^([a-f0-9]{64})$/.test(hash))throw Error('Invalid recipient');
 return hash+'.'+createHmac('sha256',key).update('crm-optout-v1/'+hash).digest('hex');
}
export function verifyToken(key,token){
 if(!key||!/^([a-f0-9]{64})\.([a-f0-9]{64})$/.test(token))return false;
 return timingSafeEqual(Buffer.from(unsubscribeToken(key,token.slice(0,64))),Buffer.from(token));
}
