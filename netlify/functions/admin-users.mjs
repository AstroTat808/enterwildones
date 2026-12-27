import {launchDashboard} from './_launch-dashboard.mjs';
import {benefits,leaderboard,plan,batchKey,claimKey,read as readBenefit} from './_benefits.mjs';
import {rules,loadRules,policyKey,rewardStore,tiers} from './_reward-rules.mjs';
import {loyalty,design,render,scheduleTime} from './_crm-studio.mjs';
import {birthday,trend} from './_crm-engagement.mjs';
import {randomUUID} from 'node:crypto';
import {tags,address,digest,eligible,unsubscribeToken} from './_crm-policy.mjs';
import {trackedEmail} from './_email-service.mjs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {neon} from '@neondatabase/serverless';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,sha256} from './_stores.mjs';
import {env} from './_env.mjs';
import {listEvents} from './_events.mjs';
import {LEGACY_STORE} from './_community.mjs';
import {LEGACY_EVENT} from './_community-policy.mjs';
import {readArchive} from './admin-request-archive.mjs';
import {writeAudit} from './_audit.mjs';
import {accountSecurityEnabled,accountHistory,adminAccountAction} from './_password-store.mjs';
import {reviewMerge} from './_passport-merge-review.mjs';
import {buildProfiles,filterProfiles,exportCsv} from './_user-management-model.mjs';

const PATH='/admin/users',ORIGIN='https://enterwildones.com',PAGE_SIZE=40;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const enc=encodeURIComponent;
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
const date=v=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(new Date(v))+' HST':'—';
const field=(name,value)=>'<input type="hidden" name="'+esc(name)+'" value="'+esc(value)+'">';
const token=s=>createHmac('sha256',s).update('wildones:user-management:v1').digest('hex');
const validToken=(v,t)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)&&timingSafeEqual(Buffer.from(v,'hex'),Buffer.from(t,'hex'));
const headers={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src https://enterwildones.com/assets/js/admin-sidebar.js https://enterwildones.com/assets/js/crm-studio.js; img-src data:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const css=`.trend{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;font-size:13px;margin:10px 0;font-variant-numeric:tabular-nums}body{margin:0;background:#100d08;color:#fffaf0;font:16px/1.5 system-ui}main{max-width:1280px;margin:auto;padding:24px}a{color:#eed19a;text-underline-offset:.2em}h1{font-size:clamp(2rem,5vw,3rem);line-height:1.1;margin:1rem 0}.muted{color:#c7bca9}section,form.panel{border:1px solid #69563b;border-radius:12px;padding:18px;margin:18px 0;background:#19150e}.tiles,.filters,.columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:12px}.tile{border:1px solid #69563b;padding:14px;border-radius:8px}.tile strong{display:block;font-size:1.5rem}.table{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}td,th{padding:12px;border-bottom:1px solid #564732;vertical-align:top;overflow-wrap:anywhere}label{display:block;margin:8px 0}input,select,textarea,button{font:inherit;max-width:100%;box-sizing:border-box;border-radius:5px;padding:9px}input,select,textarea{width:100%;border:1px solid #88724f;background:#100d08;color:#fffaf0}button{cursor:pointer;border:1px solid #e8c78b;background:#e8c78b;color:#17110a;margin:8px 6px 4px 0}button.secondary{background:transparent;color:#e8c78b}button.danger{background:#782c30;color:#fff;border-color:#ae6064}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible,textarea:focus-visible{outline:3px solid #fff;outline-offset:3px}dd{margin:0 0 12px;overflow-wrap:anywhere}dt{color:#c7bca9}details{margin:10px 0}summary{cursor:pointer}.notice{border-left:4px solid #e8c78b;padding:12px;background:#272013}.bad{color:#ffb8b8}.tag{display:inline-block;border:1px solid #786442;border-radius:20px;padding:2px 8px;margin:2px;font-size:.85rem}.actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:600px){main{padding:12px}section,form.panel{padding:12px}td,th{padding:8px}} 
/* Directory cards are an alternate presentation of the same server-rendered rows. */
.user-directory-cards{display:none}
.user-directory-table table{min-width:950px}
.user-directory-table th{overflow-wrap:normal}
@media(max-width:1023px){
 .user-directory-table{display:none}
 .user-directory-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px;list-style:none;margin:0;padding:0}
 .user-directory-card{min-width:0;display:flex;flex-direction:column;gap:12px;background:linear-gradient(145deg,#231d13,#19150e);border:1px solid #69563b;border-radius:14px;padding:16px;overflow-wrap:anywhere}
 .user-card-identity{font-size:1.1rem;line-height:1.4;min-width:0}
 .user-card-identity .muted{font-size:.75rem;line-height:1.5;display:inline-block;margin-top:3px}
 .user-card-status{align-self:flex-start;border:1px solid #786442;border-radius:8px;background:#282116;color:#f2d49c;padding:5px 9px;font-size:.85rem;max-width:100%;box-sizing:border-box}
 .user-card-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0}
 .user-card-fields>div{min-width:0}
 .user-card-fields .wide{grid-column:1/-1}
 .user-card-fields dt{font-size:.75rem;color:#c7bca9;margin-bottom:3px}
 .user-card-fields dd{margin:0;font-size:.95rem;line-height:1.45}
 .user-card-fields .metric{border-top:1px solid #564732;padding-top:10px;font-variant-numeric:tabular-nums}
 .user-card-profile{margin-top:auto}
 .user-card-profile a{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1px solid #a88b57;border-radius:8px;background:#352919;color:#ffe0a5;text-decoration:none;font-weight:650}
 .user-card-profile a:focus-visible{outline-offset:2px}
}
@media(max-width:600px){
 main{padding:12px}
 .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
 .tiles .tile{min-width:0;padding:12px;overflow-wrap:anywhere}
 .tiles .tile strong{font-size:1.2rem}
 .filters{grid-template-columns:minmax(0,1fr)}
 .filters input,.filters select{min-height:44px}
 .table:not(.user-directory-table) table{min-width:480px}
 .table:not(.user-directory-table) th{overflow-wrap:normal}
 .user-directory-card{padding:14px}
}

.guest-profile{min-width:0;overflow-wrap:anywhere}
.guest-profile-hero{border:1px solid #a88b57;border-radius:16px;padding:clamp(16px,3vw,26px);background:linear-gradient(135deg,#302518,#19150e 70%);margin:16px 0}
.guest-profile-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.guest-profile-heading h2{font:600 clamp(1.5rem,4vw,2.3rem)/1.2 Georgia,serif;color:#fff1d9;margin:0}
.guest-profile-heading p{margin:6px 0 0}
.guest-profile-badges{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.guest-profile-badges .tag{margin:0;background:#292115;color:#f2d49c}
.guest-profile-badges .warn{border-color:#ad7270;color:#ffd0c9}
.guest-profile-back{display:inline-flex;align-items:center;min-height:44px;color:#eed19a;font-weight:600}
.guest-profile .tiles{margin-top:16px;grid-template-columns:repeat(3,minmax(0,1fr))}
.guest-profile .tile{min-width:0;background:#120f0c99}
.guest-profile .tile strong{font-size:clamp(1.15rem,3vw,1.75rem);font-variant-numeric:tabular-nums}
.guest-profile-nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,142px),1fr));gap:8px;margin:16px 0}
.guest-profile-nav a{display:flex;align-items:center;justify-content:center;text-align:center;padding:8px 10px;box-sizing:border-box;min-height:44px;border:1px solid #69563b;border-radius:8px;background:#1c1710;text-decoration:none;font-weight:600}
.guest-profile section{min-width:0;scroll-margin-top:16px}
.guest-profile section h2{font-size:1.25rem;line-height:1.3;margin-top:0;color:#f2d49c}
.guest-profile section form{min-width:0;margin-top:16px;padding-top:12px;border-top:1px solid #564732}
.guest-profile section form input:not([type=hidden]),.guest-profile section form select,.guest-profile section form button{min-height:44px}
.guest-profile section form textarea{min-height:90px}
.guest-profile img{max-width:100%;height:auto}
.guest-contact{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:8px 16px;margin:0}
.guest-contact dd{margin:0;min-width:0}
.guest-record-cards{display:none}
@media(max-width:1023px){
 .guest-profile .guest-record-table{display:none}
 .guest-record-cards{display:grid;gap:10px;list-style:none;margin:12px 0;padding:0}
 .guest-record-card{min-width:0;padding:12px;border:1px solid #564732;border-radius:10px;background:#120f0c}
 .guest-record-card dl{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
 .guest-record-card dl>div{min-width:0}
 .guest-record-card dl>div:first-child,.guest-record-card .wide{grid-column:1/-1}
 .guest-record-card dt{font-size:.75rem;margin:0 0 3px}
 .guest-record-card dd{margin:0;line-height:1.45}
 .guest-record-card dd a{display:inline-flex;align-items:center;min-height:44px}
}
@media(max-width:600px){
 .guest-profile .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
 .guest-profile .tiles .tile:first-child{grid-column:1/-1}
 .guest-profile-nav{grid-template-columns:repeat(2,minmax(0,1fr))}
 .guest-contact{grid-template-columns:minmax(0,1fr);gap:2px}
 .guest-contact dd{margin-bottom:10px}
 .guest-profile section form button{width:100%;margin:8px 0 4px}
 .guest-profile section form label{margin:12px 0}
 .guest-record-card dl{grid-template-columns:minmax(0,1fr)}
}
`+adminDirectoryStyles;
function page(body,status=200){return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>User Management · Wild Ones</title><style>'+css+'</style></head><body><main>'+adminDirectory(PATH)+'<h1>User Management</h1><p><a href="/admin/people">All People &amp; historical requests</a> · <a href="/admin/users">Guest directory</a> · <a href="/admin/users?rewards=1">Rewards dashboard</a> · <a href="/admin/users?board=1">Leaderboard and pickups</a> · <a href="/admin/users?launch=1">Launch dashboard</a></p>'+body+'</main><script defer src="/assets/js/crm-studio.js"></script></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});}
async function list(name,prefix=''){
 const store=blobStore(name),out=[];
 for await(const page of store.list({prefix,paginate:true})){
  for(let i=0;i<page.blobs.length;i+=12){
   const batch=await Promise.all(page.blobs.slice(i,i+12).map(async({key})=>{const row=await store.get(key,{type:'json',consistency:'strong'});if(!row||typeof row!=='object')throw Error('Incomplete source');return {key,row};}));out.push(...batch);
  }
 }
 return out;
}
export async function snapshot(){
 const data={},missing=[];
 const defs={crm:['wildones-crm-v1'],links:['wildones-profile-links-v1'],optouts:['wildones-crm-optouts'],users:[STORES.users],addresses:['wildones-login-address'],applications:[STORES.applications],invitations:[STORES.invitations],tickets:[STORES.tickets],payments:[STORES.payments],entitlements:[STORES.entitlements],waivers:[STORES.waivers],checkins:[STORES.checkins],redemptions:[STORES.redemptions],legacy:[LEGACY_STORE,'member/'],members:['wildones-request-cohort-v1','member/'],activated:['wildones-request-cohort-v1','activated/'],loginEvidence:['wildones-passport-login-evidence-v1'],emails:[STORES.emailDeliveries],audit:[STORES.audit]};
 await Promise.all(Object.entries(defs).map(async([k,args])=>{try{data[k]=await list(...args);}catch{missing.push(k);}}));
 if(!data.users)throw Error('User inventory unavailable');
 try{data.archive=await readArchive(blobStore('wildones-historical-requests'));if(!data.archive)missing.push('historical archive');}catch{missing.push('historical archive');}
 try{
  const sql=neon(env('DATABASE_URL'));
  const queries={rewards:()=>sql`SELECT user_id,cycle_id,reward_type,state,amount_cents,event_id FROM wildones_cycle_rewards`,referrals:()=>sql`SELECT sponsor_id,guest_user_id,cycle_id,state,event_id,claimed_at FROM wildones_guest_endorsements`};
  if(accountSecurityEnabled())queries.security=()=>sql`SELECT user_id,version,suspended,(password_hash LIKE 's1$%') AS password_set FROM wildones_passport_passwords`;
  await Promise.all(Object.entries(queries).map(async([k,get])=>{try{data[k]=await get();}catch{missing.push(k);}}));
 }catch{missing.push('rewards','referrals','security');}
 const events=[...listEvents({includeHidden:true}),{eventId:LEGACY_EVENT,name:'NOCTURNE 2026 (historical)'}];
 const policy=await loadRules(blobStore(rewardStore)).catch(()=>{missing.push('rewards policy');return null});
 const result=buildProfiles(data,events);
 const crm=data.crm||[],docs=new Map(crm.map(x=>[x.key,x.row])),links=new Map((data.links||[]).map(x=>[x.key,x.row.links]));
 for(const p of result.profiles){
  p.loyalty=!policy||missing.some(k=>['tickets','payments','checkins','legacy'].includes(k))||p.value.unresolved?null:loyalty(p,events,Date.now(),policy);
  p.staff=docs.get('staff/'+p.id);p.crm=docs.get('profile/'+p.id)||{tags:[],notes:[],revision:''};
  p.links=Object.fromEntries(Object.entries(links.get(p.id)||{}).filter(([k,v])=>['website','instagram','facebook','tiktok','spotify','soundcloud'].includes(k)&&typeof v==='string'&&/^https:\/\//i.test(v)));
 }
 const blocked=new Set((data.optouts||[]).map(x=>x.key));
 for(const {row} of data.emails||[])if(['bounced','suppressed','complained','failed'].includes(row.status))blocked.add(row.recipientHash);
 for(const {row} of data.emails||[])if(['bounced','complained','suppressed'].includes(row.observedType)&&row.recipientHash)blocked.add(row.recipientHash);
 const deliveries=crm.filter(x=>x.key.startsWith('delivery/'));
 return {...result,policy,mail:data.emails||[],events,missing,blocked,deliveries,sent:new Set(deliveries.map(x=>x.key.slice(9))),segments:crm.filter(x=>x.key.startsWith('segment/')),campaigns:crm.filter(x=>x.key.startsWith('campaign/'))};
}
const select=(name,label,options,current='')=>'<label>'+esc(label)+'<select name="'+esc(name)+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===current?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const table=(head,items,extraClass='')=>'<div class="table'+(extraClass?' '+extraClass:'')+'"><table><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+items.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const directoryHeaders=['User','Contact','Status','Instagram','Loyalty / 100','Lifetime value','Attendance','Profile'];
// Values have already been escaped by the directory's single row mapper.
function directoryResults(rows){
 if(!rows.length)return '<p>No matching users.</p>';
 const cards=rows.map(([identity,contact,status,instagram,loyalty,value,attendance,profile])=>{
  const detail=(label,content,cls='')=>'<div'+(cls?' class="'+cls+'"':'')+'><dt>'+label+'</dt><dd>'+content+'</dd></div>';
  return '<li class="user-directory-card"><div class="user-card-identity">'+identity+'</div><div class="user-card-status">'+status+'</div><dl class="user-card-fields">'+detail('Contact',contact,'wide')+detail('Instagram',instagram,'wide')+detail('Loyalty / 100',loyalty,'metric')+detail('Lifetime value',value,'metric')+detail('Attendance',attendance,'metric wide')+'</dl><div class="user-card-profile">'+profile+'</div></li>';
 }).join('');
 return table(directoryHeaders,rows,'user-directory-table')+'<ul class="user-directory-cards" role="list" aria-label="Guest directory">'+cards+'</ul>';
}
function guestTable(head,rows){
 if(!rows.length)return '<p class="muted">No linked records.</p>';
 const cards=rows.map(row=>'<li class="guest-record-card"><dl>'+row.map((value,i)=>'<div'+(/Manage|Reason|Note|Subject|Submitted name|Application|Invitation|Ticket/i.test(head[i])?' class="wide"':'')+'><dt>'+esc(head[i])+'</dt><dd>'+value+'</dd></div>').join('')+'</dl></li>').join('');
 return table(head,rows,'guest-record-table')+'<ul class="guest-record-cards" role="list">'+cards+'</ul>';
}
const guestSafeTable=(head,rows)=>guestTable(head,rows.map(row=>row.map(esc)));
const safeTable=(head,items)=>items.length?table(head,items.map(row=>row.map(esc))):'<p class="muted">No linked records.</p>';
const tile=(label,val)=>'<div class="tile"><span class="muted">'+esc(label)+'</span><strong>'+esc(val)+'</strong></div>';
const userLink=id=>PATH+'?user='+enc(id);
const operationsLink=(r,tab,id)=>'/admin/operations?eventId='+enc(r.eventId)+'&tab='+enc(tab)+'&record='+enc(id);
const socials=p=>p.social.length?p.social.map(s=>s.url?'<a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.label)+'</a>':esc(s.label)+' (unverified link)').join(' · '):'—';
const formStart=(csrf,action,id='')=>'<form method="post" action="'+PATH+'">'+field('csrf',csrf)+field('action',action)+(id?field('user',id):'');
const note=s=>'<p class="notice" role="status">'+esc(s)+'</p>';
function coverage(s){return (s.missing.length?note('Partial data: '+s.missing.join(', ')+'. Missing sources are not counted as verified zeroes.'):'')+(s.ambiguous?note(s.ambiguous+' records could not be safely linked to a unique Passport. Review identity records; no automatic reassignment.'):'')+(s.unlinkedHistorical?'<p class="muted">'+s.unlinkedHistorical+' historical requests are not linked to a Passport. <a href="/admin/community">Review the original archive.</a></p>':'');}
const crmStore=()=>blobStore('wildones-crm-v1');
const crmGet=key=>crmStore().getWithMetadata(key,{type:'json',consistency:'strong'});
const filterKeys=['q','status','realm','activity','activation','social','duplicate','min','tag','service','tier'];
const segment=b=>Object.fromEntries(filterKeys.map(k=>[k,String(b[k]||'').slice(0,200)]));
const segmentFields=b=>Object.entries(segment(b)).map(([k,v])=>field(k,v)).join('');
const stamp=()=>new Date().toISOString();
function charts(s,matched,csrf){
 const months=trend(matched,s.events);
 const series=[['growth','New Passports',['users']],['revenue','Net sales in USD',['payments']],['engaged','Engaged customers',['applications','historical archive','payments','checkins','tickets','legacy']]];
 return section('Customer trends','<p>Filtered audience · six months in Hawaiʻi time · current month to date</p><div class="columns">'+series.map(([k,label,deps])=>{
  const max=Math.max(1,...months.map(m=>m[k]));
  return '<div class="tile"><h3>'+label+'</h3>'+(deps.some(d=>s.missing.includes(d))?'Data unavailable':months.map(m=>'<div class="trend"><span>'+m.month+'</span><div><div style="height:10px;background:#dbb678;border-radius:6px;width:'+m[k]*100/max+'%"></div></div><span>'+(k==='revenue'?money(m[k]):m[k])+'</span></div>').join(''))+'</div>';
 }).join('')+'</div><p class="muted">Engagement counts each guest once per month for an application, positive net purchase or verified attendance. Net sales reflect settled refunds in the purchase month. Undated records are excluded.</p>')+
 section('Automated emails',Object.entries({birthday:'Birthday greeting',checkout:'Expired checkout reminder',invitation:'Personalized invitation'}).map(([k,label])=>'<p>'+label+' · '+(env('WILDONES_CRM_'+k.toUpperCase())==='true'?'Enabled':'Off')+'</p>').join('')+'<p>Daily at 9 AM HST. Requires marketing consent, account security, sender configuration and postal address. Existing invitations only.</p>');
}
function staffPanel(p,csrf){
 const a=p.staff||{};
 return guestSection('Guest service and entry', '<p>Visible to administrators. Gate staff see VIP status and the staff alert on a valid scan. Blocking stops new admission checkout and entry across events. Existing orders remain on file.</p>'+
 (p.photo?'<img width="120" height="120" alt="Guest profile" style="object-fit:cover;border-radius:50%" src="data:image/jpeg;base64,'+esc(p.photo)+'">':'')+
 formStart(csrf,'staff',p.id).replace('<form ','<form enctype="multipart/form-data" ')+field('revision',a.revision||'')+
 '<label>Profile photo (JPEG, up to 500 KB)<input name="photo" type="file" accept="image/jpeg"></label>'+select('remove','Photo action',[['keep','Keep or replace'],['remove','Remove']])+
 '<label>Birthday (optional month-day only)<input name="birthday" placeholder="MM-DD" maxlength="5" value="'+esc(a.birthday)+'"></label>'+
 select('vip','VIP service designation · no ticket upgrades',[['no','Standard'],['yes','VIP']],a.vip?'yes':'no')+
 select('blocked','Admission restriction',[['no','No restriction'],['yes','Block guest']],a.blocked?'yes':'no')+
 '<label>Private gate alert · no sensitive personal details<input name="alert" maxlength="200" value="'+esc(a.alert)+'"></label><label>Reason for change<textarea name="reason" required minlength="8" maxlength="500"></textarea></label><label>Type SAVE GUEST to confirm changes<input name="confirm" required pattern="SAVE GUEST"></label><button>Save guest controls</button></form>'+
 guestSafeTable(['Date','Service','Entry','Admin reason'],(a.history||[]).map(x=>[date(x.at),x.vip?'VIP':'Standard',x.blocked?'Blocked':'Allowed',x.reason])),'service');
}
async function saveStaff(b,p,s){
 if(!p||s.missing.includes('crm')||b.confirm!=='SAVE GUEST'||!reasonOk(b.reason)||!['yes','no'].includes(b.blocked)||!['yes','no'].includes(b.vip)||typeof b.alert!=='string'||b.alert.length>200)return page(note('Review the guest controls and reason.'),400);
 const key='staff/'+p.id,old=await crmGet(key);
 if((old?.data.revision||'')!==b.revision)return page(note('Guest changed. Reopen the profile.'),409);
 let birth;try{birth=birthday(b.birthday)}catch{return page(note('Enter a valid month-day, such as 04-23.'),400)}
 const revision=randomUUID(),vip=b.vip==='yes',blocked=b.blocked==='yes';
 let photo=b.remove==='remove'?null:old?.data.photo;
 if(b.photo?.size&&b.remove!=='remove'){
  if(b.photo.size>500000||b.photo.type!=='image/jpeg')return page(note('Choose a JPEG under 500 KB.'),400);
  const bytes=Buffer.from(await b.photo.arrayBuffer());
  if(bytes.readUIntBE(0,3)!==0xffd8ff||bytes.readUInt16BE(bytes.length-2)!==0xffd9)return page(note('Invalid JPEG.'),400);
  photo=revision;
  await blobStore('wildones-private-photos').setJSON(photo,{userId:p.id,data:bytes.toString('base64')},{onlyIfNew:true});
 }
 const record={revision,vip,blocked,photo,birthday:birth,alert:b.alert.trim(),history:[{at:stamp(),vip,blocked,reason:b.reason.trim()},...(old?.data.history||[])]};
 await writeAudit({action:'crm.guest_change_requested',actor:'admin',targetType:'user',targetId:p.id,detail:{revision,vip,blocked},strict:true});
 if(!(await crmStore().setJSON(key,record,old?{onlyIfMatch:old.etag}:{onlyIfNew:true}))?.modified){
  if(photo===revision)await blobStore('wildones-private-photos').delete(photo);
  return page(note('Another edit was saved first. Reload.'),409);
 }
 if(old?.data.photo&&old.data.photo!==photo)await blobStore('wildones-private-photos').delete(old.data.photo);
 return page(note('Saved guest controls.')+'<a href="'+esc(userLink(p.id))+'">Return to profile</a>');
}

function teamPanel(p,csrf){
 const links=Object.entries(p.links||{}).map(([k,v])=>'<a target="_blank" rel="noopener noreferrer nofollow" href="'+esc(v)+'">'+esc(k)+' ↗</a>').join(' · ');
 return guestSection('Member-managed links',links||'No current links supplied.','links')+guestSection('Private team notes and tags',
 formStart(csrf,'crm',p.id)+field('revision',p.crm.revision||'')+'<label>Tags, separated by commas<input name="tags" maxlength="1200" value="'+esc(p.crm.tags.join(', '))+'"></label><label>Add an internal note<textarea name="note" rows="3" maxlength="2000"></textarea></label><button>Save tags and note</button></form>'+
 guestSafeTable(['Recorded','Internal note'],p.crm.notes.map(x=>[date(x.at),x.text])),'notes');
}
const studio='<div id="studio"><input type="hidden" name="design"><div class="columns"><div><label>Brand theme<select id="theme"><option value="gold">First Light · invitation</option><option value="violet">Night · announcement</option><option value="ocean">Balance · thank you</option><option value="aureva">AUREVA · Realm I · Light</option><option value="halora">HALORA · Realm II · Balance</option><option value="sunveil">SUNVEIL · Realm III · Fire</option><option value="nocturne">NOCTURNE · Realm IV · Night</option></select></label><button type="button" id="applyTemplate">Load template</button><p>Drag headings to reorder or use Up and Down. Use {{name}} for the guest’s preferred name.</p><div id="blocks"></div><label>New block<select id="kind"><option value="heading">Heading</option><option value="paragraph">Text</option><option value="passport">Passport button</option><option value="events">Realms button</option><option value="divider">Divider</option></select></label><button type="button" id="insert">Add block</button></div><div><h3>Preview · sample guest</h3><div id="mailView" style="padding:24px;background:#100f15;overflow-wrap:anywhere"></div></div></div></div>';
function getAudience(s,draft){
 const members=eligible(filterProfiles(s.profiles,draft.filters),s.profiles,s.blocked);
 const current=new Map(members.map(p=>[p.id,p]));
 const pending=draft.targets.filter(t=>current.has(t.id)&&digest(address(current.get(t.id)))===t.hash&&!s.sent.has(draft.id+'/'+t.hash));
 return {current,pending};
}
function performance(s,draft){
 const keys=new Set(draft.targets.map(t=>draft.eventId+'/send/'+digest('crm-'+draft.id+'-'+t.hash)));
 const rows=s.mail.filter(x=>keys.has(x.key)).map(x=>x.row);
 const observed=new Set(s.mail.filter(x=>x.row.observedType).map(x=>x.row.recordKey+'/'+x.row.observedType));
 const events=['delivered','opened','clicked','bounced','complained','suppressed'];
 return '<div class="tiles">'+events.map(k=>tile(k,rows.filter(r=>r.status===k||observed.has(r.recordKey+'/'+k)).length)).join('')+'</div><p>Unique provider events per recipient. Missing tracking events cannot establish whether a guest read the message.</p>';
}
function schedulePanel(draft,job,pending,csrf){
 const current=job?.data;
 const info=current?note(current.state+' · '+date(new Date(current.due).toISOString())):'';
 if(current?.state==='scheduled')return info+formStart(csrf,'cancel')+field('campaign',draft.id)+field('version',job.etag)+'<button>Cancel remaining scheduled emails</button></form>';
 if(!pending.length)return info;
 return info+formStart(csrf,'schedule')+field('campaign',draft.id)+field('review',digest(JSON.stringify(pending)))+field('version',job?.etag||'')+'<label>Delivery start in Hawaiʻi time<input type="datetime-local" name="when" required></label><p>Up to 25 per five-minute run. Eligibility is rechecked at delivery.</p><label>Type SCHEDULE CAMPAIGN for up to '+pending.length+' guests<input name="confirm" required pattern="SCHEDULE CAMPAIGN"></label><button>Schedule campaign</button></form>';
}
export async function runScheduled(s,job){
 const draft=(await crmGet('campaign/'+job.data.id))?.data;
 if(!draft)return;
 const {current,pending}=getAudience(s,draft);
 const approved=new Set(job.data.hashes);
 const queue=pending.filter(t=>approved.has(t.hash));
 const batch=queue.slice(0,25);
 for(let i=0;i<batch.length;i+=5){
  const latest=await crmGet('schedule/'+draft.id);
  if(latest?.etag!==job.etag||latest.data.state!=='scheduled')return;
  await sendBatch(draft,batch.slice(i,i+5),current);
 }
 if(queue.length<=25)await crmStore().setJSON('schedule/'+draft.id,{...job.data,state:'finished'},{onlyIfMatch:job.etag});
}
async function sendBatch(draft,batch,current){
 const store=crmStore(),secret=env('WILDONES_ADMIN_SESSION_SECRET'),footer=env('WILDONES_MARKETING_POSTAL_ADDRESS');
  return Promise.all(batch.map(async t=>{
   const key='delivery/'+draft.id+'/'+t.hash;
   if(!(await store.setJSON(key,{status:'reserved',at:stamp()},{onlyIfNew:true}))?.modified)return 'already reserved';
   let status='held';
   try{
    if(!await blobStore('wildones-crm-optouts').get(t.hash,{type:'json'})){
     const url=ORIGIN+'/unsubscribe/wildones?token='+unsubscribeToken(secret,t.hash);
     const person=current.get(t.id),body=draft.layout?render(draft.layout,person.preferredName||person.name,footer,url):{message:draft.message};
     const result=await trackedEmail({eventId:draft.eventId,kind:'crm_campaign',to:address(current.get(t.id)),subject:draft.subject,html:body.html,text:body.message+'\n\nWild Ones · '+footer+'\nUnsubscribe: '+url,key:'crm-'+draft.id+'-'+t.hash,sourceId:t.id});
     status=result.sent?'accepted':'review';
    }
   }catch{status='review'}
   await store.setJSON(key,{status,at:stamp()});return status;
  }));
}
async function crmAction(b,s,p,csrf){
 const store=crmStore();
 if(b.action==='crm'){
  if(!p||s.missing.includes('crm')||b.revision!==p.crm.revision||typeof b.note!=='string'||b.note.length>2000)return page(note('Reload the latest profile before editing.'),409);
  let values;try{values=tags(b.tags)}catch{return page(note('Use up to 25 short tags with letters, spaces, numbers, hyphens or underscores.'),400)}
  const key='profile/'+p.id,old=await crmGet(key);
  if((old?.data.revision||'')!==b.revision)return page(note('Record changed. Reopen this profile.'),409);
  const doc={revision:randomUUID(),tags:values,notes:[...(b.note.trim()?[{text:b.note.trim(),at:stamp()}]:[]),...p.crm.notes]};
  await writeAudit({action:'crm.profile_save_requested',actor:'admin',targetType:'user',targetId:p.id,detail:{revision:doc.revision,addedNote:!!b.note.trim()},strict:true});
  if(!(await store.setJSON(key,doc,old?{onlyIfMatch:old.etag}:{onlyIfNew:true}))?.modified)return page(note('Another administrator edited this profile. Reload.'),409);
  return page(note('Saved privately.')+'<a href="'+esc(userLink(p.id))+'">Return to profile</a>');
 }
 const back='<p><a href="'+PATH+'">All users</a></p>';
 if(b.action==='segment'){
  const name=String(b.segmentName||'').trim();
  if(!name||name.length>80)return page(note('Enter a segment name.')+back,400);
  await store.setJSON('segment/'+randomUUID(),{name,filters:segment(b),at:stamp()},{onlyIfNew:true});
  return page(note('Saved dynamic segment.')+back);
 }
 if(b.action==='cancel'){
  if(!/^[a-f0-9-]{36}$/.test(b.campaign))return page(back,400);
  const key='schedule/'+b.campaign,job=await crmGet(key);
  if(!job||job.etag!==b.version||job.data.state!=='scheduled')return page(note('Reload schedule.')+back,409);
  await writeAudit({action:'crm.cancel_requested',actor:'admin',targetId:b.campaign,strict:true});
  if(!(await store.setJSON(key,{...job.data,state:'cancelled'},{onlyIfMatch:job.etag}))?.modified)return page(back,409);
  return page(note('Cancelled remaining batches. In-flight messages may still arrive.')+back);
 }
 if((s.missing.length||!accountSecurityEnabled())&&b.action==='draft'&&/^[a-f0-9-]{36}$/.test(b.campaign)){
  const job=await crmGet('schedule/'+b.campaign);
  if(job?.data.state==='scheduled')return page(note('Audience verification unavailable. Delivery is paused.')+schedulePanel({id:b.campaign},job,[],csrf)+back);
 }
 if(s.missing.length||!accountSecurityEnabled())return page(note('Campaign audience cannot be verified. Check security, consent and data source availability. '+s.missing.join(', '))+back,409);
 const audience=f=>eligible(filterProfiles(s.profiles,f),s.profiles,s.blocked);
 if(b.action==='preview'){
  let layout;try{layout=design(b.design)}catch{return page(note('Review your blocks. Use 1–20 blocks and up to 4,800 characters.')+back,400)}
  const recipients=audience(b),subject=String(b.subject||'').trim(),message=layout?render(layout,'Kai','','').message:String(b.message||'').trim();
  if(!subject||subject.length>140||/[\r\n]/.test(subject)||!message||message.length>5000||!s.events.some(e=>e.eventId===b.eventId&&e.eventId!==LEGACY_EVENT))return page(note('Enter a subject, message and current event.')+back,400);
  if(layout&&!['gold','violet','ocean'].includes(layout.theme)&&!b.eventId.startsWith(layout.theme+'-'))return page(note('Choose the event that matches this realm template.')+back,400);
  const id=randomUUID(),draft={id,subject,message,layout,eventId:b.eventId,filters:segment(b),created:stamp(),targets:recipients.map(x=>({id:x.id,hash:digest(address(x))}))};
  if(!(await store.setJSON('campaign/'+id,draft,{onlyIfNew:true}))?.modified)throw Error('Draft failed');
  b.campaign=id;
 }
 if(!/^[a-f0-9-]{36}$/.test(b.campaign||''))return page(back,400);
 const draft=(await crmGet('campaign/'+b.campaign))?.data;
 if(!draft)return page(back,404);
 const {current,pending}=getAudience(s,draft);
 const job=await crmGet('schedule/'+draft.id);
 const footer=env('WILDONES_MARKETING_POSTAL_ADDRESS'),secret=env('WILDONES_ADMIN_SESSION_SECRET');
 if(b.action==='schedule'){
  let due;try{due=scheduleTime(b.when)}catch{return page(note('Choose a future Hawaiʻi date and time.')+back,400)}
  if(!secret||!footer||!env('RESEND_API_KEY')||!pending.length||b.confirm!=='SCHEDULE CAMPAIGN'||b.review!==digest(JSON.stringify(pending))||job?.data.state==='scheduled'||(job?.etag||'')!==b.version)return page(note('Check sender configuration and reload the latest audience.')+back,409);
  await writeAudit({action:'crm.schedule_authorized',actor:'admin',targetType:'campaign',targetId:draft.id,detail:{due,count:pending.length},strict:true});
  const saved=await store.setJSON('schedule/'+draft.id,{id:draft.id,state:'scheduled',due,hashes:pending.map(t=>t.hash)},job?{onlyIfMatch:job.etag}:{onlyIfNew:true});
  return page(note(saved?.modified?'Scheduled. Reopen the campaign for delivery status or cancellation.':'Schedule changed. Reopen this campaign.')+back,saved?.modified?200:409);
 }
 if(b.action==='send'){
  if(job?.data.state==='scheduled')return page(note('Cancel scheduled delivery before sending manually.')+back,409);
  if(!footer||!secret||!env('RESEND_API_KEY')||b.confirm!=='SEND CAMPAIGN'||b.review!==digest(JSON.stringify(pending)))return page(note('Delivery blocked. Verify the current audience, sender configuration and confirmation.')+back,409);
  const batch=pending.slice(0,5);
  await writeAudit({action:'crm.batch_authorized',actor:'admin',targetType:'campaign',targetId:draft.id,detail:{count:batch.length},strict:true});
  const results=await sendBatch(draft,batch,current);
  return page(note('Batch results — '+results.join(', '))+formStart(csrf,'draft')+field('campaign',draft.id)+'<button>Review remaining audience</button></form>'+back);
 }
 const states=s.deliveries.filter(x=>x.key.startsWith('delivery/'+draft.id+'/')).map(x=>x.row.status);
 return page(back+section('Campaign review',performance(s,draft)+schedulePanel(draft,job,pending,csrf)+'<h3>'+esc(draft.subject)+'</h3><pre>'+esc(draft.message)+'</pre><p>Wild Ones · '+esc(footer||'Postal address missing')+' · Individual unsubscribe link</p>'+note(draft.targets.length+' original recipients · '+pending.length+' currently eligible and unsent · '+states.filter(x=>x==='accepted').length+' accepted · '+states.filter(x=>x!=='accepted').length+' held or need review')+safeTable(['Next recipients','Address'],pending.slice(0,5).map(t=>[current.get(t.id).name,current.get(t.id).email]))+(job?.data.state!=='scheduled'&&pending.length&&footer&&env('RESEND_API_KEY')?formStart(csrf,'send')+field('campaign',draft.id)+field('review',digest(JSON.stringify(pending)))+'<label>Type SEND CAMPAIGN to deliver the next '+Math.min(5,pending.length)+' emails<input required name="confirm" autocomplete="off" pattern="SEND CAMPAIGN"></label><button class="danger">Send reviewed batch</button></form>':note('No delivery available. Check audience and sender settings.'))));
}
function campaignPanel(s,f,csrf){
 return '<details><summary>Segments and email campaigns</summary>'+s.segments.map(({row})=>formStart(csrf,'filter')+segmentFields(row.filters)+'<button class="secondary">'+esc(row.name)+'</button></form>').join('')+formStart(csrf,'segment')+segmentFields(f)+'<label>Save current filters as a segment<input name="segmentName" required maxlength="80"></label><button>Save segment</button></form>'+s.campaigns.map(({row})=>formStart(csrf,'draft')+field('campaign',row.id)+'<button class="secondary">'+esc(row.subject)+' · '+esc(date(row.created))+'</button></form>').join('')+formStart(csrf,'preview')+segmentFields(f)+'<h3>Compose for the applied filters</h3><p>Only confirmed opt-ins with unique addresses qualify. Apply filters before composing.</p>'+select('eventId','Campaign event',s.events.filter(e=>e.eventId!==LEGACY_EVENT).map(e=>[e.eventId,e.name]))+'<label>Subject<input name="subject" maxlength="140" required></label>'+studio+'<button>Save and preview audience</button></form></details>';
}

function directory(s,f,csrf){
 const matched=filterProfiles(s.profiles,f).sort((a,b)=>(b.loyalty?.score??-1)-(a.loyalty?.score??-1)),offset=Math.min(Math.max(0,Number.isSafeInteger(Number(f.offset))?Number(f.offset):0),Math.max(0,Math.floor((matched.length-1)/PAGE_SIZE)*PAGE_SIZE));
 const value=s.profiles.reduce((n,p)=>n+p.value.cents,0),unresolved=s.profiles.reduce((n,p)=>n+p.value.unresolved,0);
 const statuses=[...new Set(s.profiles.map(p=>p.status))];
 const filters='<form class="panel" method="post" action="'+PATH+'">'+field('csrf',csrf)+'<div class="filters"><label>Search name, email, phone, ID or Instagram <input type="search" name="q" maxlength="200" value="'+esc(f.q||'')+'"></label>'+select('status','Account status',[['','All'],...statuses.map(x=>[x,x])],f.status)+select('realm','Realm',[['','All'],...s.events.map(e=>[e.eventId,e.name])],f.realm)+select('activity','Participation',[['','Any'],['applied','Applied'],['invited','Invited'],['ticket','Active ticket'],['attended','Verified attendance']],f.activity)+select('activation','Activation',[['','All'],['yes','Recorded'],['no','Not recorded']],f.activation)+select('social','Instagram',[['','All'],['yes','Provided'],['no','Not provided']],f.social)+select('duplicate','Possible duplicates',[['','All'],['yes','Shared contact']],f.duplicate)+''+select('tier','Loyalty tier',[['','All'],...['Champion','Regular','Engaged','Emerging'].map(t=>[t,t])],f.tier)+select('service','Guest service',[['','All'],['vip','VIP'],['blocked','Blocked'],['alert','Staff alert']],f.service)+'<label>Tag<input name="tag" maxlength="48" value="'+esc(f.tag||'')+'"></label><label>Minimum lifetime spend (USD)<input type="number" min="0" step="0.01" name="min" value="'+esc(f.min||'')+'"></label></div><button name="action" value="filter">Apply filters</button><button class="secondary" name="action" value="export">Export matching users CSV</button> <a href="'+PATH+'">Clear filters</a></form>';
 const listRows=matched.slice(offset,offset+PAGE_SIZE).map(p=>['<a href="'+esc(userLink(p.id))+'"><strong>'+esc(p.name)+'</strong></a><br><span class="muted">'+esc(p.id)+'</span>',esc(p.email)+'<br>'+esc(p.phone),esc(p.status)+(p.staff?.blocked?' · Blocked':'')+(p.staff?.vip?' · VIP':'')+(p.staff?.alert?' · Staff alert':'')+(p.duplicates.length?' <span class="tag">Review duplicate</span>':''),socials(p),esc(p.loyalty?p.loyalty.score+' · '+p.loyalty.tier:'Review'),esc(s.missing.includes('payments')?'Unavailable':money(p.value.cents))+(p.value.unresolved?' <span class="tag">Review</span>':''),esc(p.realms.filter(r=>r.attended).length+' verified'),'<a href="'+esc(userLink(p.id))+'">View profile</a>']);
 let nav='';
 for(const [next,label] of [[offset-PAGE_SIZE,'Previous'],[offset+PAGE_SIZE,'Next']])if(next>=0&&next<matched.length)nav+=formStart(csrf,'filter')+Object.entries(f).filter(([k])=>['q','status','realm','activity','activation','social','duplicate','min','tag','service','tier'].includes(k)).map(([k,v])=>field(k,v)).join('')+field('offset',next)+'<button class="secondary">'+label+'</button></form>';
 return '<p class="muted">All registered Passport identities. Select a person for their connected records and protected actions.</p>'+coverage(s)+'<div class="tiles">'+tile('Passport records',s.profiles.length)+tile('Active identities',s.profiles.filter(p=>p.status==='active').length)+tile('Active admission holders',s.profiles.filter(p=>p.realms.some(r=>r.ticket)).length)+tile('Activation recorded',s.profiles.filter(p=>p.activation).length)+tile('Recorded live net spend',s.missing.includes('payments')?'Unavailable':money(value))+tile('Payments requiring review',unresolved)+'</div><p class="muted">Spend is recorded live USD receipts less settled refunds; sandbox, comps, unresolved orders and off-platform historical sales are excluded. Not a Stripe settlement statement.</p><section><h2>Realm participation</h2>'+safeTable(['Realm','Applied','Invited','Active ticket','Verified attendance'],s.events.map(e=>[e.name,...['applied','invited','ticket','attended'].map(k=>s.profiles.filter(p=>p.realms.some(r=>r.id===e.eventId&&r[k])).length)]))+'</section>'+filters+charts(s,matched,csrf)+section('Loyalty ranking','<p>1 point per $10 in net spend (40 max), 10 per verified event (40 max), plus 20, 15, 10 or 5 for the latest purchase or attendance within 30, 90, 180 or 365 days. Champions start at 75, Regular at 50 and Engaged at 20.</p>')+campaignPanel(s,f,csrf)+'<p role="status">'+matched.length+' matching Passport records'+(matched.length?' · showing '+(offset+1)+'–'+Math.min(offset+PAGE_SIZE,matched.length):'')+'</p>'+directoryResults(listRows)+'<div class="actions">'+nav+'</div>';
}
function section(title,body){return '<section><h2>'+esc(title)+'</h2>'+body+'</section>';}
function guestSection(title,body,id){
 return '<section id="guest-'+id+'"><h2>'+esc(title)+'</h2>'+body+'</section>';
}

function recordTable(records,cols){return guestSafeTable(cols.map(x=>x[0]),records.map(r=>cols.map(([_,key])=>typeof key==='function'?key(r):r[key]??'—')));}
async function profile(p,s,csrf,message=''){
 const member=await blobStore('wildones-member-profile-v1').get(p.id,{type:'json'});
 if(p.staff?.photo){
  const photo=await blobStore('wildones-private-photos').get(p.staff.photo,{type:'json'});
  if(photo?.userId===p.id)p.photo=photo.data;
 }
 const sec=p.security||(!s.missing.includes('security')&&accountSecurityEnabled()?{version:0,suspended:false,passwordSet:false}:null);
 const get=await blobStore(STORES.users).getWithMetadata(p.id,{type:'json',consistency:'strong'});
 if(!get||get.data?.userId!==p.id)throw Error('Identity changed');
 const edit=formStart(csrf,'edit',p.id)+field('etag',get.etag)+'<label>Full name <input name="fullName" maxlength="120" required value="'+esc(get.data.fullName||'')+'"></label><label>Preferred name <input name="preferredName" maxlength="120" value="'+esc(get.data.preferredName||'')+'"></label><label>Reason <textarea name="reason" required minlength="8" maxlength="500"></textarea></label><label>Type UPDATE PROFILE <input name="confirm" pattern="UPDATE PROFILE" required autocomplete="off"></label><button>Save profile name</button></form><p class="muted">Historical application and signed waiver names are unchanged. Email and phone are identity keys: use verified identity recovery or the guest’s Passport email-change flow.</p><a href="/admin/passport-identity">Inspect / repair identity</a>';
 let security=sec?'<p>Password '+(sec.passwordSet?'configured':'not configured')+' · '+(sec.suspended?'Suspended':'Not suspended')+'</p>':'<p>Account security unavailable or not commissioned.</p>';
 if(sec){security+=formStart(csrf,'security',p.id)+field('version',sec.version)+select('operation','Security action',[['reset_password','Reset password and revoke sessions'],['revoke_sessions','Revoke sessions'],['suspend','Suspend sign-in and checkout'],['reinstate','Reinstate sign-in']])+'<label>Reason <textarea name="reason" required minlength="8" maxlength="500"></textarea></label><label>Type AUTHORIZE ACCOUNT ACTION <input name="confirm" required pattern="AUTHORIZE ACCOUNT ACTION" autocomplete="off"></label><button class="danger">Apply protected action</button></form>';
 try{security+=recordTable(await accountHistory(p.id),[['Time',r=>date(r.created_at)],['Action','action'],['Outcome','outcome'],['Actor','actor'],['Reason','reason']]);}catch{security+=note('Security history unavailable.');}}
 const duplicate='<p>Possible matches are suggestions only. Review two verified login addresses; no records, access rights, payments or signed evidence are transferred.</p>'+p.duplicates.map(id=>'<p><a href="'+esc(userLink(id))+'">'+esc(s.profiles.find(x=>x.id===id)?.name||id)+'</a></p>').join('')+formStart(csrf,'duplicate',p.id)+'<label>Other verified sign-in email <input name="other" type="email" maxlength="254" required autocomplete="off"></label><button>Review duplicate accounts</button></form><p><a href="/admin/community#directory">Open protected Community reconciliation</a></p>';
 const contact='<dl class="guest-contact"><dt>Passport ID</dt><dd>'+esc(p.id)+'</dd><dt>Current sign-in email</dt><dd>'+esc(p.email)+'</dd><dt>Original email</dt><dd>'+esc(p.original)+'</dd><dt>Phone</dt><dd>'+esc(p.phone||'Not provided')+'</dd><dt>Instagram (submitted)</dt><dd>'+socials(p)+'</dd><dt>Created</dt><dd>'+esc(date(p.createdAt))+'</dd><dt>Activation recorded</dt><dd>'+esc(date(p.activation))+'</dd><dt>Latest verified email sign-in</dt><dd>'+esc(date(p.lastVerifiedLogin))+'</dd></dl>';
 const apps=recordTable([...p.applications,...p.history],[['Realm',r=>r.eventId||'NOCTURNE archive'],['Application',r=>r.applicationId||r.sourceId],['Status','status'],['Submitted name','fullName'],['Location','location'],['Instagram','instagram'],['Referral','referral'],['Marketing consent',r=>r.marketingOptIn===true?'Yes':r.marketingOptIn===false?'No':'Not recorded'],['Submitted',r=>date(r.createdAt)]]);
 const appDetail=[...p.applications,...p.history].map(r=>'<details><summary>'+esc(r.eventId||'NOCTURNE archive')+' · '+esc(r.status)+' · submitted responses</summary><dl>'+[['Why attend',r.whyAttend||r.whyNocturne],['Community',r.community],['Group',r.groupNames]].map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v||'—')+'</dd>').join('')+'</dl></details>').join('');
 const tickets=p.tickets.length?guestTable(['Realm','Ticket','Status','Issued','Manage'],p.tickets.map(r=>[esc(r.eventId),esc(r.ticketId),esc(r.status),esc(date(r.issuedAt)),'<a href="'+esc(operationsLink(r,'tickets',r.ticketId))+'">Manage ticket</a> · <a href="'+esc(operationsLink(r,'addons',r.ticketId))+'">Add-ons</a>'])):'<p>No linked tickets.</p>';
 const invites=p.invitations.length?guestTable(['Realm','Invitation','Status','Created','Manage'],p.invitations.map(r=>[esc(r.eventId),esc(r.invitationId),esc(r.status),esc(date(r.createdAt)),'<a href="'+esc(operationsLink(r,'invites',r.invitationId))+'">Manage invitation</a>'])):'<p>No linked invitations.</p>';
 const badges=[p.status,p.staff?.vip?'VIP service':'',p.staff?.blocked?'Entry blocked':'',p.staff?.alert?'Staff alert':'',p.duplicates.length?'Review duplicate':'',p.security?.suspended?'Sign-in suspended':''].filter(Boolean);
 const quick=[['contact','Contact'],['service','Guest controls'],['notes','Team notes'],['tickets','Tickets'],['payments','Payments'],['security','Account security'],['duplicates','Duplicate review'],['activity','Activity']];
 const hero='<header class="guest-profile-hero"><div class="guest-profile-heading"><div><h2>'+esc(p.name)+'</h2>'+(p.preferredName?'<p class="muted">Preferred name: '+esc(p.preferredName)+'</p>':'')+'</div><div class="guest-profile-badges">'+badges.map(b=>'<span class="tag'+(/blocked|suspended|alert|duplicate/i.test(b)?' warn':'')+'">'+esc(b)+'</span>').join('')+'</div></div><div class="tiles">'+tile('Recorded net lifetime spend',s.missing.includes('payments')?'Unavailable':money(p.value.cents))+tile('Unresolved payments',p.value.unresolved)+tile('Verified realms',p.realms.filter(r=>r.attended).length)+'</div></header>';
 const jump='<nav class="guest-profile-nav" aria-label="Guest profile sections">'+quick.map(([id,label])=>'<a href="#guest-'+id+'">'+label+'</a>').join('')+'</nav>';
 return '<div class="guest-profile"><a class="guest-profile-back" href="'+PATH+'">← All users</a>'+(message?note(message):'')+coverage(s)+hero+jump+guestSection('Contact & Passport',contact+edit,'contact')+section('Loyalty',p.loyalty?esc(p.loyalty.tier+' · '+p.loyalty.score+'/100 · Spend '+p.loyalty.spend+' · Attendance '+p.loyalty.attendance+' · Recency '+p.loyalty.recent):'Review payment or attendance data')+(member?section('Guest-managed profile',(member.photo?'<img alt="Guest photo" width="112" height="112" src="'+esc(member.photo)+'">':'')+'<p>Birthday · '+esc(member.birthday||'Cleared')+' · Takes precedence over staff entry</p>'):'')+staffPanel(p,csrf)+teamPanel(p,csrf)+section('Applications & submitted preferences',apps+appDetail)+section('Invitations',invites)+guestSection('Tickets',tickets+'<p><a href="/admin/operations">Guest Operations — comp admission, ticket resend, refunds and waiver reminders</a></p>','tickets')+guestSection('Payments and refunds',recordTable(p.payments,[['Realm','eventId'],['Purchase','purchaseType'],['Status','status'],['Amount',r=>Number.isSafeInteger(r.amountTotal)?money(r.amountTotal)+' '+String(r.currency||'').toUpperCase():'—'],['Settled refund',r=>money(Math.max(Number(r.amountRefunded||0),(r.partialRefunds||[]).filter(x=>x.status==='succeeded').reduce((n,x)=>n+Number(x.amount||0),0)))],['Date',r=>date(r.paidAt||r.createdAt)]]),'payments')+section('Add-ons and redemptions',recordTable(p.entitlements,[['Realm','eventId'],['Type','addonType'],['Status','status'],['Purchased','creditsPurchased'],['Redeemed','creditsRedeemed'],['Remaining','creditsRemaining']])+recordTable(p.redemptions,[['Realm','eventId'],['Type','type'],['Date',r=>date(r.createdAt||r.redeemedAt)]]))+section('Waivers',recordTable(p.waivers,[['Realm','eventId'],['Ticket','ticketId'],['Version',r=>r.waiverVersion||r.version],['Signed',r=>date(r.signedAt)]])+'<p><a href="/admin/waiver-archive">Open signed waiver archive</a></p>')+section('Realm participation',guestSafeTable(['Realm','Applied','Invited','Active ticket','Verified attendance'],p.realms.map(r=>[r.name,...['applied','invited','ticket','attended'].map(k=>r[k]?'Yes':'—')]))+recordTable(p.checkins,[['Realm','eventId'],['Ticket','ticketId'],['Check-in',r=>date(r.checkedInAt)]])+recordTable(p.legacy,[['Legacy event','sourceEvent'],['Attendance','attendance'],['Check-in',r=>date(r.checkedInAt)]]))+section('Rewards & referrals',recordTable(p.rewards,[['Cycle','cycle_id'],['Reward','reward_type'],['State','state'],['Amount',r=>money(Number(r.amount_cents||0))]])+recordTable(p.referrals,[['Cycle','cycle_id'],['Role',r=>r.sponsor_id===p.id?'Sponsor':'Guest'],['State','state'],['Realm','event_id']]))+section('Email activity',recordTable(p.emails,[['Type','kind'],['Status','status'],['Subject','subject'],['Updated',r=>date(r.updatedAt)]]))+guestSection('Account security',security,'security')+guestSection('Duplicate review',duplicate,'duplicates')+guestSection('Administrative activity',recordTable(p.audit.slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,100),[['Date',r=>date(r.createdAt)],['Action','action'],['Actor','actor'],['Target','targetType']]),'activity')+'</div>';
}
async function board(b,csrf){
 const store=blobStore(rewardStore),s=await snapshot(),events=listEvents({includeHidden:true});
 const event=events.find(e=>e.eventId===b.eventId)||events[0];
 const back='<a href="/admin/users?board=1">Back to leaderboard</a>';
 if(!event||s.missing.some(k=>['crm','addresses','tickets','payments','checkins','legacy','security','rewards policy','applications','invitations'].includes(k))||!accountSecurityEnabled())return page(note('Full profile, ticket and security data required before ranking guests.')+coverage(s),503);
 const ranked=leaderboard(s,event.cycleId);
 const tableRows=rows=>'<div class="table"><table><thead><tr><th>Rank</th><th>Guest</th><th>Realms</th><th>Points</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><a href="'+esc(userLink(r.id))+'">'+esc(r.name)+'</a></td><td>'+r.count+' / 4</td><td>'+r.score+'</td></tr>').join('')+'</tbody></table></div>';
 if(b.action){
  if(event.eventId!==b.eventId||!Object.hasOwn(benefits,b.kind))return page(back,400);
  if(b.action==='pickup'){
   const key=claimKey(event.eventId,'merch',b.user);
   const record=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
   const guest=s.profiles.find(p=>p.id===b.user);
   if(b.kind!=='merch'||b.confirm!=='PICKED UP'||!guest||guest.status!=='active'||guest.staff?.blocked||guest.security?.suspended||!record?.etag||record.etag!==b.version||record.data.status!=='pickup')return page(note('Check identity and pickup status.')+back,409);
   await writeAudit({action:'rewards.pickup_requested',actor:'admin',eventId:event.eventId,targetType:'user',targetId:b.user,strict:true});
   if(!(await store.setJSON(key,{status:'redeemed',at:stamp()},{onlyIfMatch:record.etag}))?.modified)return page(back,409);
   return page(note('Pickup recorded.')+back);
  }
  const {kind,item}=b;
  if(!(Date.now()<Date.parse(kind==='merch'?event.endsAt:event.startsAt)))return page(note('Choose a future reward window.')+back,400);
  let preview;
  try{preview=plan(s,event,kind,Number(b.limit),Number(b.min),item)}catch{return page(note('Check the limit, realm count and merchandise description.')+back,400)}
  const {rows,batch,version}=preview;
  if(!rows.length)return page(note('No eligible guests.')+back);
  const key=batchKey(event.eventId,kind);
  if(b.action==='publishAwards'){
   if(b.confirm!=='ISSUE REWARDS'||version!==b.version||!reasonOk(b.reason))return page(note('Review the current recipients and confirm the award.')+back,409);
   await writeAudit({actor:'admin',eventId:event.eventId,action:'rewards.batch_requested',targetType:'batch',targetId:version,detail:{count:rows.length,kind,reason:b.reason},strict:true});
   if(!(await store.setJSON(key,{...batch,at:stamp(),version},{onlyIfNew:true}))?.modified)return page(note('Already issued for this event.')+back,409);
   return page(note('Added awards to '+rows.length+' Passports.')+back);
  }
  return page(back+'<h2>Review '+esc(event.name)+' · '+esc(benefits[kind])+'</h2><p>'+rows.length+' awards · '+esc(batch.item)+'</p>'+tableRows(rows)+formStart(csrf,'publishAwards')+
   ['eventId','kind','limit','min','item'].map(k=>field(k,batch[k])).join('')+field('version',version)+
   '<p>This permanently publishes one batch of this benefit for this event. Verify physical stock first. No admission is reserved until claimed.</p><label>Reason<input name="reason" required minlength="8"></label><label>Type ISSUE REWARDS<input name="confirm" required></label><button>Issue rewards</button></form>');
 }
 let issued='';
 for(const e of events)for(const [kind,label] of Object.entries(benefits)){
  const batch=await readBenefit(store,batchKey(e.eventId,kind));
  if(!batch)continue;
  issued+='<h3>'+esc(e.name)+' · '+esc(label)+' '+esc(batch.item)+'</h3>';
  for(const id of batch.winners){
   const claim=await store.getWithMetadata(claimKey(e.eventId,kind,id),{type:'json',consistency:'strong'});
   const p=s.profiles.find(x=>x.id===id);
   issued+='<p><a href="'+esc(userLink(id))+'">'+esc(p?.name||id)+'</a> · '+esc(claim?.data.status||'earned')+'</p>';
   if(kind==='merch'&&claim?.data.status==='pickup')issued+=formStart(csrf,'pickup',id)+field('eventId',e.eventId)+field('kind',kind)+field('version',claim.etag)+'<label>Verify ID and handoff, then type PICKED UP<input required name="confirm"></label><button>Confirm pickup</button></form>';
  }
 }
 return page('<h2>Four Realms leaderboard</h2><p>Verified distinct realms first, then loyalty points. Exact ties use a stable draw per cycle. Historical NOCTURNE counts once toward Night in the founding cycle.</p>'+
 formStart(csrf,'previewAwards')+select('eventId','Event',events.map(e=>[e.eventId,e.name]))+select('kind','Benefit',Object.entries(benefits))+
 '<label>Merchandise item if applicable<input name="item" maxlength="80"></label><label>Minimum distinct realms<input name="min" type="number" min="1" max="4" value="1" required></label><label>Maximum winners<input name="limit" type="number" min="1" max="200" value="1" required></label><p>Admission requires an approved, redeemed invitation at claim. VIP service requires a standard ticket and excludes the paid bundle.</p><button>Preview eligible winners</button></form>'+
 '<h2>Issued benefits and pickups</h2>'+ (issued||'<p>No awards issued.</p>')+'<h2>Current standings</h2>'+tableRows(ranked));
}
async function rewardsDashboard(b,csrf){
 const store=blobStore(rewardStore);
 const old=await store.getWithMetadata(policyKey,{type:'json',consistency:'strong'});
 const policy=rules(old?.data),history=old?.data.history||[];
 const link='<a href="/admin/users?rewards=1">Reload Rewards</a>';
 if(b.action==='rewards'){
  if(b.confirm!=='SAVE REWARDS'||!reasonOk(b.reason)||!['on','off'].includes(b.email))return page(note('Confirm the update and enter a reason of at least eight characters.')+link,400);
  if(b.version!==(old?.etag||''))return page(note('Settings changed. Review the latest values.')+link,409);
  let next;
  try{
   const values=Object.fromEntries(['Engaged','Regular','Champion','hours'].map(k=>[k,/^\d{1,3}$/.test(b[k])?Number(b[k]):NaN]));
   next=rules({...values,access:b.access,email:b.email==='on',benefits:Object.fromEntries(tiers.slice(1).map(t=>[t,b['perk'+t]||'']))});
  }catch{return page(note('Use increasing whole thresholds from 1 to 100, 1–168 hours and valid benefit descriptions.')+link,400)}
  const change={at:stamp(),reason:b.reason.trim(),previous:policy,revision:randomUUID()};
  await writeAudit({action:'rewards.update_requested',actor:'admin',targetType:'rewards',targetId:change.revision,detail:{...change,next},strict:true});
  const saved=await store.setJSON(policyKey,{...next,history:[change,...history].slice(0,30)},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});
  if(!saved?.modified)return page(note('Another administrator saved first.')+link,409);
  return page(note('Reward settings saved.')+link);
 }
 const number=(key,label,max)=>'<label>'+label+'<input type="number" min="1" max="'+max+'" step="1" required name="'+key+'" value="'+policy[key]+'"></label>';
 const levels=tiers.slice(1);
 return page('<h2>Rewards</h2><p>Changes apply immediately to current scores and scheduled windows. Earned gold badges stay permanent. Existing ticket and sales requirements remain in force.</p>'+
 '<div class="tiles">'+tile('Champion',policy.Champion+' points')+tile('Presale',policy.hours+' hours')+tile('Minimum tier',policy.access)+tile('Email alerts',policy.email?'Enabled':'Off')+'</div>'+
 formStart(csrf,'rewards')+field('version',old?.etag||'')+
 '<h3>Tier benefits</h3><p>Emerging starts at zero. Describe a staff-honored benefit for each tier. Only guests currently in that tier see its description. These descriptions do not issue discounts or change ticket prices.</p><div class="columns">'+
 levels.map(t=>'<section>'+number(t,t+' minimum',100)+'<label>Passport benefit<input maxlength="180" name="perk'+t+'" value="'+esc(policy.benefits[t])+'"></label></section>').join('')+'</div>'+
 '<h3>Early access</h3>'+select('access','Minimum eligible tier',levels.map(t=>[t,t]),policy.access)+number('hours','Hours before the configured general sale',168)+
 '<h3>Notifications</h3><p>Passport notices are automatic. Email only reaches verified, opted-in recipients. Enabling starts a baseline without sending historical tier announcements. Active eligible presales can trigger email immediately.</p>'+
 select('email','Reward emails',[['off','Off'],['on','On']],policy.email?'on':'off')+
 '<label>Reason<input required minlength="8" maxlength="500" name="reason"></label><label>Type SAVE REWARDS<input required name="confirm" autocomplete="off"></label><button>Save rewards</button></form>'+
 '<h3>Recent changes</h3>'+history.map(x=>'<p>'+esc(date(x.at))+' · '+esc(x.reason)+'</p>').join(''));
}
const reasonOk=r=>typeof r==='string'&&r.trim().length>=8&&r.length<=500;
export default async req=>{
 const session=parseCookies(req).wildones_admin||'';
 if(!verifyAdminSession(session))return page('<p>Administrator sign-in required. <a href="/admin">Sign in to Master Admin</a> or <a href="'+PATH+'">continue with existing session</a>.</p>',401);
 const url=new URL(req.url);
 if(url.origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<p>Published production only.</p>',403);
 if(!['GET','POST'].includes(req.method))return page('<p>Method not allowed.</p>',405);
 const csrf=token(session);let b={};
 if(req.method==='POST'){
  if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')==='cross-site')return page('<p>Same-origin request required.</p>',403);
  try{b=Object.fromEntries((await req.formData()).entries());}catch{return page('<p>Invalid form.</p>',400);}
  if(!validToken(b.csrf,csrf))return page('<p>Session verification failed.</p>',403);
  if(!['previewAwards','publishAwards','pickup','rewards','schedule','cancel','staff','crm','segment','draft','preview','send','filter','export','edit','security','duplicate'].includes(b.action))return page('<p>Unknown action.</p>',400);
  if(['previewAwards','publishAwards','pickup','rewards','schedule','cancel','staff','crm','segment','preview','send','edit','security','duplicate','export'].includes(b.action)&&!verifyAdminSession(session,{maxAgeSeconds:1800}))return page('<p>For this sensitive action, sign in again to Master Admin and reopen the profile.</p><a href="/admin">Master Admin</a>',403);
 }
 try{
  if(req.method==='GET'&&url.searchParams.get('launch')==='1'){
   const [state,crm,claims]=await Promise.all([
    import('./admin-readiness.mjs').then(m=>m.launchSummary()).catch(()=>null),
    snapshot().catch(()=>null),list(rewardStore,'claims/').catch(()=>null)
   ]);
   const events=listEvents({includeHidden:true}).map(e=>({name:e.name,open:e.eventId==='aureva-2026'?state?.salesOpen:e.ticketSalesOpen}));
   return page(launchDashboard(state,crm,claims,events));
  }
  if(['previewAwards','publishAwards','pickup'].includes(b.action)||req.method==='GET'&&url.searchParams.get('board')==='1')return await board(b,csrf);
  if(b.action==='rewards'||req.method==='GET'&&url.searchParams.get('rewards')==='1')return await rewardsDashboard(b,csrf);
  const s=await snapshot(),id=b.user||url.searchParams.get('user'),p=s.profiles.find(x=>x.id===id);
  if(id&&!p)return page('<p>No matching Passport.</p><a href="'+PATH+'">All users</a>',404);
  if(b.action==='staff')return await saveStaff(b,p,s);
  if(['schedule','cancel','staff','crm','segment','draft','preview','send'].includes(b.action))return await crmAction(b,s,p,csrf);
  if(b.action==='export'){
   const matched=filterProfiles(s.profiles,b);
   if(s.missing.includes('addresses')||s.missing.includes('payments'))return page(note('Export blocked: login addresses or payment records are unavailable. Resolve the reported sources first.')+directory(s,b,csrf),409);
   await writeAudit({action:'admin.users_exported',actor:'admin',targetType:'user_export',detail:{count:matched.length,filtered:Boolean(b.q||b.realm||b.status||b.activity||b.social||b.duplicate||b.activation||b.min),missing:s.missing,ambiguous:s.ambiguous,unlinkedHistorical:s.unlinkedHistorical},strict:true});
   return new Response(exportCsv(matched,s),{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="wild-ones-users.csv"'}});
  }
  if(['edit','security','duplicate'].includes(b.action)&&!p)return page('<p>User required.</p>',400);
  if(b.action==='edit'){
   if(b.confirm!=='UPDATE PROFILE'||!reasonOk(b.reason)||typeof b.fullName!=='string'||!b.fullName.trim()||b.fullName.length>120||typeof b.preferredName!=='string'||b.preferredName.length>120)return page(note('Invalid profile edit or confirmation.')+await profile(p,s,csrf),400);
   const store=blobStore(STORES.users),old=await store.getWithMetadata(p.id,{type:'json',consistency:'strong'});
   if(!old||old.data?.userId!==p.id||!old.etag||old.etag!==b.etag)return page(note('Profile changed. Reload before editing.')+await profile(p,s,csrf),409);
   const next={...old.data,fullName:b.fullName.trim(),preferredName:b.preferredName.trim(),updatedAt:new Date().toISOString()};
   await writeAudit({action:'admin.user_edit_requested',actor:'admin',targetType:'user',targetId:p.id,detail:{reason:b.reason.trim(),previous:sha256(JSON.stringify([old.data.fullName,old.data.preferredName])),next:sha256(JSON.stringify([next.fullName,next.preferredName]))},strict:true});
   if(!(await store.setJSON(p.id,next,{onlyIfMatch:old.etag}))?.modified)return page(note('Concurrent edit detected; no change made.')+await profile(p,s,csrf),409);
   await writeAudit({action:'admin.user_name_updated',actor:'admin',targetType:'user',targetId:p.id,detail:{reason:b.reason.trim()},strict:true});
   return page(note('Profile name saved. Historical legal and purchase records preserved.')+'<a href="'+esc(userLink(p.id))+'">Reload profile</a>');
  }
  if(b.action==='security'){
   if(b.confirm!=='AUTHORIZE ACCOUNT ACTION'||!reasonOk(b.reason)||!/^\d+$/.test(String(b.version))||!Number.isSafeInteger(Number(b.version)))return page(note('Explicit confirmation, current revision and reason required.')+await profile(p,s,csrf),400);
   await adminAccountAction({userId:p.id,expectedVersion:Number(b.version),action:b.operation,reason:b.reason});
   return page(note('Security change recorded. Admissions and payments remain unchanged.')+'<a href="'+esc(userLink(p.id))+'">Reload profile</a>');
  }
  if(b.action==='duplicate'){
   const report=await reviewMerge(p.email,b.other);
   return page('<p><a href="'+esc(userLink(p.id))+'">Back to profile</a></p>'+section('Duplicate review',note('Read-only ownership and record review. No account was merged.')+'<pre>'+esc(JSON.stringify(report,null,2))+'</pre><p><a href="/admin/community#directory">Open Community reconciliation</a></p>'));
  }
  return page(p?await profile(p,s,csrf):directory(s,b,csrf));
 }catch{return page('<p class="bad" role="alert">User data or action could not be verified. No success confirmation was recorded. Reload and check the current state before retrying.</p><a href="'+PATH+'">Return to User Management</a>',503);}
};
export const config={path:'/admin/users'};
