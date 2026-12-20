import {lifetimeValue} from './_user-management-model.mjs';
import {legacyVerified,validAttendance} from './_community-policy.mjs';
const hst=ms=>new Date(ms-36000000).toISOString().slice(0,10);
export function birthday(value){
 if(value==='')return '';
 if(!/^\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse('2000-'+value))||new Date('2000-'+value).toISOString().slice(5,10)!==value)throw Error('Invalid birthday');
 return value;
}
export function trend(profiles,events,now=Date.now()){
 const start=new Date(hst(now).slice(0,7)+'-01T00:00Z');
 const months=Array.from({length:6},(_,i)=>({month:new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+i-5,1)).toISOString().slice(0,7),growth:0,revenue:0,engaged:0}));
 const bucket=v=>{const t=Date.parse(v);return Number.isFinite(t)&&t<=now?months.find(m=>m.month===hst(t).slice(0,7)):null};
 for(const p of profiles){
  const created=bucket(p.createdAt);if(created)created.growth++;
  const active=new Set(),seen=new Set();
  for(const r of [...p.applications,...p.history])active.add(bucket(r.createdAt));
  for(const r of p.payments){
   if(seen.has(r.paymentId))continue;
   const m=bucket(r.paidAt);if(!m)continue;
   seen.add(r.paymentId);const v=lifetimeValue([r]);
   if(v.cents){m.revenue+=v.cents;active.add(m)}
  }
  for(const t of p.tickets){const e=events.find(e=>e.eventId===t.eventId);if(e&&validAttendance(e,t,p.checkins,p.id))active.add(bucket(t.checkedInAt))}
  for(const r of p.legacy)if(legacyVerified(r))active.add(bucket(r.checkedInAt));
  for(const m of active)if(m)m.engaged++;
 }
 return months;
}
export function nextMessage(p,events,now,enabled){
 if(p.staff?.blocked||p.status!=='active')return null;
 const today=hst(now),md=today.slice(5);
 if(enabled.birthday&&p.staff?.birthday&&(p.staff.birthday===md||p.staff.birthday==='02-29'&&md==='02-28'&&hst(now+86400000).endsWith('03-01'))){
  return {kind:'birthday',period:today.slice(0,4),event:events[0]};
 }
 for(const event of events){
  if(!event.ticketSalesOpen||!(Date.parse(event.startsAt)>now))continue;
  const match=r=>r.eventId===event.eventId;
  if(p.tickets.some(t=>match(t)&&['paid','checked_in','refund_pending'].includes(t.status)))continue;
  const orders=p.payments.filter(r=>match(r)&&r.purchaseType==='admission'&&/^cs_live_[a-zA-Z0-9]+$/.test(r.paymentId)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  if(orders.some(r=>['paid','refunded','refund_pending','disputed'].includes(r.status)))continue;
  const invite=p.invitations.find(i=>match(i)&&!i.revokedAt&&!Number(i.purchaseCount)&&['active','redeemed'].includes(i.status)&&(!i.expiresAt||Date.parse(i.expiresAt)>now));
  if(!invite)continue;
  const order=orders[0];
  if(order){
   const age=now-Date.parse(order.expiresAt);
   if(enabled.checkout&&order.invitationId===invite.invitationId&&['checkout_created','expired'].includes(order.status)&&age>=3600000&&age<48*3600000)return {kind:'checkout',period:event.eventId,event,invite,order};
  }else if(enabled.invitation&&invite.status==='active')return {kind:'invitation',period:event.eventId,event,invite};
 }
 return null;
}
export function gateFlags(record){
 if(record!=null&&typeof record.blocked!=='boolean')throw Error('Invalid restriction');
 return {blocked:!!record?.blocked,vip:record?.vip===true,alert:String(record?.alert||'').slice(0,200)};
}
