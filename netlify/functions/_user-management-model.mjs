import {createHash} from 'node:crypto';
import {legacyVerified,validAttendance,LEGACY_EVENT} from './_community-policy.mjs';
const hash=v=>createHash('sha256').update(String(v)).digest('hex');
const clean=v=>String(v??'').trim();
const email=v=>clean(v).toLowerCase();
const phone=v=>clean(v).replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
const rows=(data,key)=>data[key]||[];
const keyOf=(event,id)=>JSON.stringify([event,id]);
const unique=values=>[...new Set(values.filter(Boolean))];
export function socialProfile(value){
 const raw=clean(value).slice(0,300);
 if(!raw)return null;
 let handle=raw.replace(/^@/,'');
 if(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i.test(raw)){
  try{const u=new URL(/^https?:/i.test(raw)?raw:'https://'+raw);if(!['instagram.com','www.instagram.com'].includes(u.hostname)||u.username||u.password||!/^\/[A-Za-z0-9._]+\/?$/.test(u.pathname))return {label:raw,url:null};handle=u.pathname.split('/')[1];}catch{return {label:raw,url:null};}
 }
 return /^[A-Za-z0-9._]{1,30}$/.test(handle)&&!['p','reel','reels','stories','explore'].includes(handle.toLowerCase())?{label:'@'+handle,url:'https://www.instagram.com/'+encodeURIComponent(handle)+'/'}:{label:raw,url:null};
}
export function lifetimeValue(payments){
 let cents=0,unresolved=0;const seen=new Set();
 for(const p of payments){
  const id=p.paymentId;
  if(!id||seen.has(id)){unresolved++;continue;}seen.add(id);
  if(/^cs_test_/i.test(id)||p.sandboxReconciliationId||p.livemode===false||p.status==='void')continue;
  if(['refund_pending','disputed','duplicate_refund_pending'].includes(p.status)){unresolved++;continue;}
  if(p.status!=='paid')continue;
  if(!/^cs_live_/.test(id)||String(p.currency||'').toLowerCase()!=='usd'||!Number.isSafeInteger(p.amountTotal)||p.amountTotal<0){unresolved++;continue;}
  const partial=p.partialRefunds||[];
  if(!Array.isArray(partial)||partial.some(r=>!['failed','succeeded'].includes(r.status)||r.status==='succeeded'&&(!Number.isSafeInteger(r.amount)||r.amount<0))){unresolved++;continue;}
  const refundIds=partial.filter(r=>r.status==='succeeded').map(r=>r.refundId||r.id).filter(Boolean);
  if(new Set(refundIds).size!==refundIds.length){unresolved++;continue;}
  const itemRefund=partial.filter(r=>r.status==='succeeded').reduce((n,r)=>n+r.amount,0);
  const chargeRefund=p.amountRefunded??0;
  if(!Number.isSafeInteger(chargeRefund)||chargeRefund<0||p.partialRefund&&chargeRefund===0&&itemRefund===0){unresolved++;continue;}
  const refunded=Math.max(itemRefund,chargeRefund);
  if(refunded>p.amountTotal){unresolved++;continue;}
  cents+=p.amountTotal-refunded;
 }
 return {cents,unresolved};
}
export function buildProfiles(data,events){
 const users=rows(data,'users'), byId=new Map(), duplicateKeys=new Map(), owners=new Map(), ambiguous=[];
 for(const {key,row:u} of users){
  if(!u.userId||key!==u.userId||byId.has(key))throw Error('User inventory invalid');
  byId.set(key,{id:key,name:u.fullName||u.preferredName||'Unnamed',preferredName:u.preferredName||'',original:u.email||'',email:u.email||'',phone:u.phone||'',status:u.status||'unknown',createdAt:u.createdAt||'',updatedAt:u.updatedAt||'',social:[],applications:[],invitations:[],tickets:[],payments:[],entitlements:[],waivers:[],checkins:[],redemptions:[],legacy:[],history:[],emails:[],audit:[],rewards:[],referrals:[],duplicates:[],activation:null,security:null});
 }
 for(const {key,row} of rows(data,'addresses')){const p=byId.get(key);if(p&&row.email)p.email=row.email;}
 for(const p of byId.values()){
  for(const token of unique([email(p.original)&&'email:'+email(p.original),email(p.email)&&'email:'+email(p.email),phone(p.phone)&&'phone:'+phone(p.phone)])){
   if(!duplicateKeys.has(token))duplicateKeys.set(token,[]);duplicateKeys.get(token).push(p.id);
  }
 }
 for(const ids of duplicateKeys.values())if(ids.length>1)for(const id of ids)byId.get(id).duplicates.push(...ids.filter(x=>x!==id));
 // A relationship must be explicit and event-scoped, never inferred from a shared contact.
 for(const name of ['applications','invitations','tickets','payments','entitlements','waivers','checkins','redemptions']){
  for(const {key,row:r} of rows(data,name)){
   if(name==='payments'&&(key?.includes('/checkout-latest/')||key?.includes('/addon-latest/')))continue;
   const idField={applications:'applicationId',invitations:'invitationId',tickets:'ticketId',payments:'paymentId',entitlements:'entitlementId'}[name];
   const related=[r.applicationId&&owners.get(keyOf(r.eventId,r.applicationId)),r.ticketId&&owners.get(keyOf(r.eventId,r.ticketId)),r.invitationId&&owners.get(keyOf(r.eventId,r.invitationId)),r.paymentId&&owners.get(keyOf(r.eventId,r.paymentId))].filter(Boolean);
   const candidates=unique([r.userId,...related]);const p=candidates.length===1&&byId.get(candidates[0]);
   if(!p){ambiguous.push(name);continue;}
   p[name].push(r);
   if(idField&&r[idField])owners.set(keyOf(r.eventId,r[idField]),p.id);
  }
 }
 const historical=new Map((data.archive?.records||[]).map(r=>[hash(r.sourceId),r]));
 const sourceOwners=new Map();
 for(const {row:r} of rows(data,'members')){
  const p=byId.get(r.id);if(!p||!r.source||data.archive?.digest&&r.digest!==data.archive.digest)continue;
  if(!sourceOwners.has(r.source))sourceOwners.set(r.source,new Set());sourceOwners.get(r.source).add(p.id);
 }
 const attached=new Set();
 for(const [source,ids] of sourceOwners){const r=historical.get(source);if(r&&ids.size===1){byId.get([...ids][0]).history.push(r);attached.add(source);}}
 for(const {row:r} of rows(data,'legacy')){const p=byId.get(r.userId);if(p)p.legacy.push(r);}
 for(const {row:r} of rows(data,'activated')){const p=byId.get(r.id);if(p)p.activation=r.at||null;}
 for(const {row:r} of rows(data,'loginEvidence')){const p=byId.get(r.id);if(p&&r.at)p.lastVerifiedLogin=r.at;}
 for(const r of data.security||[]){const p=byId.get(r.user_id);if(p)p.security={passwordSet:r.password_set===true,suspended:r.suspended===true,version:Number(r.version||0)};}
 for(const r of data.rewards||[]){const p=byId.get(r.user_id);if(p)p.rewards.push(r);}
 for(const r of data.referrals||[]){for(const id of unique([r.sponsor_id,r.guest_user_id])){const p=byId.get(id);if(p)p.referrals.push(r);}}
 for(const {row:r} of rows(data,'emails')){
  const id=r.sourceId&& (byId.has(r.sourceId)?r.sourceId:owners.get(keyOf(r.eventId,r.sourceId)));
  if(id)byId.get(id)?.emails.push(r);
 }
 for(const {row:r} of rows(data,'audit')){
  const id=r.targetId&&(byId.has(r.targetId)?r.targetId:owners.get(keyOf(r.eventId,r.targetId)));
  if(id)byId.get(id)?.audit.push(r);
 }
 for(const p of byId.values()){
  p.duplicates=unique(p.duplicates);
  for(const r of [...p.applications,...p.history]){
   const s=socialProfile(r.instagram);if(s&&!p.social.some(x=>x.label===s.label&&x.url===s.url))p.social.push({...s,source:r.eventId||'NOCTURNE archive'});
  }
  p.value=lifetimeValue(p.payments);
  p.realms=events.map(e=>{
   const match=r=>r.eventId===e.eventId;
   const applied=p.applications.some(match)||e.eventId===LEGACY_EVENT&&p.history.length>0;
   const invited=p.invitations.some(match);
   const ticket=p.tickets.some(r=>match(r)&&['paid','checked_in'].includes(r.status)&&(r.ticketSource==='comp'||String(r.paymentId||'').startsWith('cs_live_')));
   const attended=p.tickets.some(r=>match(r)&&validAttendance(e,r,p.checkins,p.id))||e.eventId===LEGACY_EVENT&&p.legacy.some(legacyVerified);
   return {id:e.eventId,name:e.name,applied,invited,ticket,attended};
  });
 }
 return {profiles:[...byId.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)),unlinkedHistorical:historical.size-attached.size,ambiguous:ambiguous.length};
}
export function filterProfiles(profiles,f={}){
 const q=clean(f.q).toLowerCase().slice(0,200),min=clean(f.min)===''?0:Number(f.min);
 return profiles.filter(p=>(!q||[p.name,p.preferredName,p.email,p.original,p.phone,p.id,...p.social.map(s=>s.label),...Object.values(p.links||{})].some(v=>String(v).toLowerCase().includes(q)))&&
 (!f.tier||p.loyalty?.tier===f.tier)&&(!f.service||['vip','blocked','alert'].includes(f.service)&&!!p.staff?.[f.service])&&(!f.tag||p.crm?.tags.includes(clean(f.tag).toLowerCase()))&&(!f.status||p.status===f.status)&&(!f.realm||p.realms.some(r=>r.id===f.realm&&(r.applied||r.invited||r.ticket||r.attended)))&&
 (!f.activity||p.realms.some(r=>(!f.realm||r.id===f.realm)&&r[f.activity]===true))&&
 (!f.activation||(f.activation==='yes')===!!p.activation)&&(!f.social||(f.social==='yes')===(p.social.length>0||Object.keys(p.links||{}).length>0))&&
 (!f.duplicate||p.duplicates.length>0)&&(!Number.isFinite(min)||min<=0||p.value.cents>=Math.round(min*100)));
}
export function csvCell(value){
 let s=String(value??'');
 // Spreadsheet applications interpret formula prefixes even inside quoted CSV cells.
 if(/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
export function exportCsv(profiles,coverage={}){
 const header=['Passport ID','Full name','Preferred name','Login email','Original email','Phone','Status','Activation recorded','Instagram','Profile links','Tags','Live net recorded USD','Unresolved payments','Realms attended','Duplicate candidates','Unavailable sources','Unlinked or ambiguous records'];
 return [header,...profiles.map(p=>[p.id,p.name,p.preferredName,p.email,p.original,p.phone,p.status,p.activation||'',p.social.map(s=>s.url||s.label).join(' | '),Object.values(p.links||{}).join(' | '),(p.crm?.tags||[]).join(' | '),coverage.missing?.includes('payments')?'':(p.value.cents/100).toFixed(2),p.value.unresolved,p.realms.filter(r=>r.attended).map(r=>r.name).join(' | '),p.duplicates.length,(coverage.missing||[]).join(' | '),Number(coverage.ambiguous||0)+Number(coverage.unlinkedHistorical||0)])].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
