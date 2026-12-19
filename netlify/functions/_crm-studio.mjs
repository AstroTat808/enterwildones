import {lifetimeValue} from './_user-management-model.mjs';
import {validAttendance,legacyVerified} from './_community-policy.mjs';
export function loyalty(p,events,now=Date.now()){
 const spend=Math.min(40,Math.floor(p.value.cents/1000));
 const attendance=Math.min(40,10*p.realms.filter(r=>r.attended).length);
 const dates=p.payments.filter(r=>lifetimeValue([r]).cents>0).map(r=>r.paidAt);
 for(const t of p.tickets){
  const event=events.find(e=>e.eventId===t.eventId);
  if(event&&validAttendance(event,t,p.checkins,p.id))dates.push(t.checkedInAt);
 }
 for(const r of p.legacy)if(legacyVerified(r))dates.push(r.checkedInAt);
 const days=Math.min(Infinity,...dates.map(v=>(now-Date.parse(v))/86400000).filter(d=>d>=0));
 const recent=days<=30?20:days<=90?15:days<=180?10:days<=365?5:0;
 const score=spend+attendance+recent;
 return {spend,attendance,recent,score,tier:score>=75?'Champion':score>=50?'Regular':score>=20?'Engaged':'Emerging'};
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const realms={"aureva": ["AUREVA · Realm I · Light", "#ffda88"], "halora": ["HALORA · Realm II · Balance", "#70e2cd"], "sunveil": ["SUNVEIL · Realm III · Fire", "#ff9761"], "nocturne": ["NOCTURNE · Realm IV · Night", "#bdabff"]};
export function design(raw){
 if(!raw)return null;
 const doc=JSON.parse(raw);
 if(!['gold','violet','ocean',...Object.keys(realms)].includes(doc.theme)||!Array.isArray(doc.blocks)||!doc.blocks.length||doc.blocks.length>20)throw Error('Invalid design');
 const blocks=doc.blocks.map(({type,text})=>{
  if(!['heading','paragraph','passport','events','divider'].includes(type)||typeof text!=='string'||text.length>1500||type!=='divider'&&!text.trim())throw Error('Invalid block');
  return {type,text:text.trim()};
 });
 if(blocks.reduce((n,b)=>n+b.text.length,0)>4800)throw Error('Design too long');
 return {theme:doc.theme,blocks};
}
export function render(doc,name,footer,url){
 const realm=realms[doc.theme];
 const accent=realm?.[1]||{gold:'#edc782',violet:'#c7adff',ocean:'#65dfd0'}[doc.theme];
 let html='<div style="background:#100f15;color:#fff7ea;padding:30px;font:16px/1.6 Arial;max-width:600px;margin:auto"><strong style="letter-spacing:3px;color:'+accent+'">ENTER WILD ONES</strong>';
 const plain=['ENTER WILD ONES'];
 if(realm){
  plain.push(realm[0]);
  html+='<div style="margin-top:18px;border-top:2px solid '+accent+';padding-top:15px;letter-spacing:2px;color:'+accent+'">'+realm[0]+'</div>';
 }
 for(const b of doc.blocks){
  const value=b.text.replaceAll('{{name}}',()=>name),safe=escape(value).replaceAll('\n','<br>');
  const href=b.type==='passport'?'https://enterwildones.com/passport':b.type==='events'?'https://enterwildones.com/#realms':'';
  plain.push(value+(href?' '+href:''));
  html+=href?'<p><a style="display:inline-block;padding:12px 20px;background:'+accent+';color:#100f15;border-radius:20px;text-decoration:none" href="'+href+'">'+safe+'</a></p>':b.type==='heading'?'<h2 style="color:'+accent+'">'+safe+'</h2>':b.type==='divider'?'<hr>':'<p>'+safe+'</p>';
 }
 return {message:plain.join('\n\n'),html:html+'<hr><small>Wild Ones · '+escape(footer)+' · <a style="color:'+accent+'" href="'+escape(url)+'">Unsubscribe</a></small></div>'};
}
export function scheduleTime(value,now=Date.now()){
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))throw Error('Invalid time');
 const due=Date.parse(value+':00-10:00');
 if(!Number.isFinite(due)||due<=now||new Date(due-36000000).toISOString().slice(0,16)!==value)throw Error('Invalid time');
 return due;
}
