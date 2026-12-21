import {LOGIN_EVIDENCE_STORE} from './_passport-login-evidence.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,normalizedEmail,normalizedPhone,emailIndexKey,phoneIndexKey,sha256} from './_stores.mjs';
import {LEGACY_STORE,importEnabled} from './_community.mjs';
import {readArchive} from './admin-request-archive.mjs';
import {cohort,get,mailKey,eventId,pilotReady} from './_passport-cohort.mjs';
import {listEvents} from './_events.mjs';
import {env} from './_env.mjs';
import {TRANSACTIONAL_SENDER} from './_email-sender.mjs';
import {neon} from '@neondatabase/serverless';
import {WEIGHTS,healthScore,campaignState,duplicateGroups} from './_passport-health-policy.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
export const HEALTH_STORE='wildones-passport-health-v1';
export async function allRecords(name,prefix=''){
 const store=blobStore(name),out=[];
 for await(const page of store.list({prefix,paginate:true})){
  for(let i=0;i<page.blobs.length;i+=12){
   const records=await Promise.all(page.blobs.slice(i,i+12).map(async({key})=>{
    const row=await get(store,key);
    if(!row||typeof row!=='object')throw Error('Record unavailable');
    return {key,row};
   }));out.push(...records);
  }
 }
 return out;
}
export async function directory({includeLegacy=false,includeActivity=false}={}){
 const [users,apps,invites,tickets,attendance,legacy,members,addresses,activated,pilot]=await Promise.all([
  allRecords(STORES.users),allRecords(STORES.applications),allRecords(STORES.invitations),allRecords(STORES.tickets),
  allRecords(STORES.checkins),allRecords(LEGACY_STORE,'member/'),allRecords('wildones-request-cohort-v1','member/'),
  allRecords('wildones-login-address'),allRecords('wildones-request-cohort-v1','activated/'),get(cohort(),'pilot')]);
 const events=listEvents({includeHidden:true});
 const addressMap=new Map(addresses.map(x=>[x.key,x.row]));
 const activationMap=new Map(activated.map(x=>[x.key.slice(10),x.row]));
 const people=users.map(({key,row:u})=>{
  if(!u.userId||u.userId!==key)throw Error('Invalid identity');
  const id=u.userId,member=members.some(x=>x.row.id===id),historic=legacy.find(x=>x.row.userId===id)?.row;
  const realms=events.map(e=>{
   const matches=x=>x.row.eventId===e.eventId&&x.row.userId===id;
   const states=[...apps.filter(matches).map(x=>'Request '+x.row.status),...invites.filter(matches).map(x=>'Invite '+x.row.status),...tickets.filter(matches).map(x=>'Ticket '+x.row.status)];
   if(attendance.some(matches))states.push('Check-in recorded');
   if(e.slug==='nocturne'){
    if(member)states.push('2026 approved request');
    if(historic)states.push('2026 migration: '+(historic.revokedAt?'revoked':historic.attendance||'review'));
   }
   return [...new Set(states)].join(' · ');
  });
  return {id,name:u.fullName||u.preferredName||'Unnamed',email:addressMap.get(id)?.email||u.email,original:u.email,phone:u.phone||'',status:u.status,createdAt:u.createdAt??null,login:activationMap.get(id)?.at||null,realms};
 });
 return {people:people.sort((a,b)=>a.name.localeCompare(b.name)),events:events.map(e=>e.name),primary:pilot?.id,secondary:pilot?.secondary,...(includeLegacy?{legacy}: {}),...(includeActivity?{activity:{applications:apps,invitations:invites,tickets,checkins:attendance}}:{})};
}
export async function campaignReport(){
 const s=cohort();
 const [members,deliveries,outbox,results,activations,pilot,login,loaded,cert,control]=await Promise.all([
  allRecords('wildones-request-cohort-v1','member/'),allRecords(STORES.emailDeliveries,eventId+'/send/'),
  allRecords('wildones-request-cohort-v1','outbox/'),allRecords('wildones-request-cohort-v1','result/'),
  allRecords('wildones-request-cohort-v1','activated/'),get(s,'pilot'),get(s,'pilot-login'),get(s,'pilot-loaded'),
  get(s,'certificate'),get(s,'campaign-control')]);
 const lookup=records=>new Map(records.map(x=>[x.key,x.row]));
 const m=lookup(deliveries),o=lookup(outbox),a=lookup(activations),r=lookup(results);
 const ready=pilotReady(pilot,login,loaded);
 const authorized=control?.state==='authorized'&&control?.sha===PUBLISHED_BUILD_SHA&&cert?.sha===PUBLISHED_BUILD_SHA&&control?.digest===cert?.digest&&control?.pilotId===pilot?.id&&ready&&!importEnabled()&&env('WILDONES_EMAIL_FROM')===TRANSACTIONAL_SENDER&&!!env('RESEND_API_KEY');
 const rows=members.filter(x=>x.row.initial).map(({row:member})=>{
  const id=member.id,key=mailKey('activation',id),retryKey=mailKey('activation-retry',id),retry=o.get('outbox/'+retryKey);
  const original=m.get(eventId+'/send/'+sha256(key)),retryDelivery=m.get(eventId+'/send/'+sha256(retryKey));
  const delivery=retryDelivery||original;
  const active=id===pilot?.id&&!ready?null:a.get('activated/'+id);
  return {id,state:campaignState({outbox:o.get('outbox/'+key),delivery,activation:active,suppressed:id===pilot?.secondary,ready:authorized&&cert?.ids?.includes(id),retry}),
   providerAccepted:!!delivery?.providerId,delivered:delivery?.status==='delivered',activated:!!active,attempts:Number(!!o.get('outbox/'+key))+Number(!!retry),
   latest:delivery?.updatedAt||r.get('result/'+key)?.at||null};
 });
 const counts={eligible:0,held:0,accepted:0,delivered:0,activated:0,failed:0,delayed:0,suppressed:0,retry_eligible:0,review:0};
 for(const row of rows)counts[row.state]++;
 return {rows,counts,total:rows.length,accepted:rows.filter(x=>x.providerAccepted).length,delivered:rows.filter(x=>x.delivered).length,activated:rows.filter(x=>x.activated).length,ready,authorized,certificateCurrent:!!PUBLISHED_BUILD_SHA&&cert?.sha===PUBLISHED_BUILD_SHA,control:control?.state||'paused'};
}
export async function scanHealth(){
 const issues=[],sources={},data={};
 const definitions={loginEvidence:[LOGIN_EVIDENCE_STORE],users:[STORES.users],indexes:[STORES.userIndexes],addresses:['wildones-login-address'],legacy:[LEGACY_STORE,'member/'],
  members:['wildones-request-cohort-v1','member/'],legacySources:[LEGACY_STORE,'source/'],applications:[STORES.applications],invitations:[STORES.invitations],
  tickets:[STORES.tickets],payments:[STORES.payments],entitlements:[STORES.entitlements],waivers:[STORES.waivers],checkins:[STORES.checkins],history:[STORES.waiverHistory]};
 await Promise.all(Object.entries(definitions).map(async([name,args])=>{
  try{data[name]=await allRecords(...args);sources[name]={complete:true,count:data[name].length};}
  catch{sources[name]={complete:false,count:null};}
 }));
 try{const archive=await readArchive(blobStore('wildones-historical-requests'));if(!archive)throw Error();
  data.archive=archive;sources.archive={complete:true,count:archive.records.length};
 }catch{sources.archive={complete:false,count:null};}
 try{data.campaign=await campaignReport();sources.campaign={complete:true,count:data.campaign.total};}catch{sources.campaign={complete:false,count:null};}
 try{const sql=neon(env('DATABASE_URL'));data.credentials=await sql`SELECT user_id,version,suspended FROM wildones_passport_passwords`;
  data.tokens=await sql`SELECT DISTINCT user_id FROM wildones_passport_magic_links WHERE consumed_at IS NULL AND expires_at>now()`;
  sources.authentication={complete:true,count:data.credentials.length+data.tokens.length};
 }catch{sources.authentication={complete:false,count:null};}
 const users=data.users||[],uid=new Set(users.map(x=>x.row.userId)),index=new Map((data.indexes||[]).map(x=>[x.key,x.row.userId])),addresses=new Map((data.addresses||[]).map(x=>[x.key,x.row]));
 const categories={};
 function category(key,required,records,detect){
  const complete=required.every(k=>sources[k]?.complete);const affected=new Set();
  if(complete)for(const {id,reason} of detect()){affected.add(id);issues.push({category:key,id,reason});}
  categories[key]={complete,checked:complete?records.length:0,affected:affected.size,weight:WEIGHTS[key]};
 }
 const rows=users.filter(x=>x.row.status==='active').map(({row:u})=>({id:u.userId,original:normalizedEmail(u.email),login:normalizedEmail(addresses.get(u.userId)?.email||u.email),phone:normalizedPhone(u.phone)}));
 category('identity',['users','indexes','addresses'],users,()=>{
  const out=[];
  for(const u of rows){
   if(!u.login||index.get(emailIndexKey(u.login))!==u.id)out.push({id:u.id,reason:'login_index_missing_or_conflicting'});
   if(u.phone&&index.get(phoneIndexKey(u.phone))!==u.id)out.push({id:u.id,reason:'phone_index_missing_or_conflicting'});
  }
  for(const [key,id] of index)if(!uid.has(id))out.push({id:'index:'+key,reason:'orphan_identity_index'});
  for(const id of addresses.keys())if(!uid.has(id))out.push({id,reason:'orphan_login_address'});
  for(const field of ['login','original','phone'])for(const group of duplicateGroups(rows,field))for(const id of group)out.push({id,reason:'duplicate_'+field});
  return out;
 });
 if(categories.identity.complete)categories.identity.checked=Math.max(users.length,categories.identity.affected);
 const migration=[...(data.legacySources||[]).map(x=>({id:x.row.userId,row:x.row})),...(data.members||[]).map(x=>({id:x.row.id,row:x.row})),...(data.legacy||[]).map(x=>({id:x.row.userId,row:x.row}))];
 category('migration',['users','members','legacy','archive','legacySources'],migration,()=>{
  const out=[],archive=data.archive;
  const approved=archive.records.filter(r=>r.status==='approved'),ids=new Set((data.members||[]).filter(x=>x.row.initial&&x.row.digest===archive.digest&&uid.has(x.row.id)).map(x=>x.row.source));
  for(const x of migration)if(!uid.has(x.id)||(x.row.initial&&x.row.digest!==archive.digest))out.push({id:x.id||'missing-id',reason:'orphan_or_stale_migration'});
  for(const r of approved)if(!ids.has(sha256(r.sourceId)))out.push({id:'source:'+sha256(r.sourceId),reason:'approved_request_not_linked'});
  return out;
 });
 // Include missing approved requests in the denominator so missing links cannot inflate health.
 if(categories.migration.complete)categories.migration.checked=Math.max(migration.length,categories.migration.affected,data.archive.records.filter(r=>r.status==='approved').length);
 const auth=[...(data.credentials||[]),...(data.tokens||[]),...(data.loginEvidence||[]).map(x=>({user_id:x.row.id}))];
 category('authentication',['users','authentication','loginEvidence'],auth,()=>auth.filter(x=>!uid.has(x.user_id)).map(x=>({id:x.user_id,reason:'orphan_auth_record'})));
 const campaign=data.campaign?.rows||[];
 category('activation',['campaign'],campaign,()=>campaign.filter(x=>['failed','review','retry_eligible'].includes(x.state)).map(x=>({id:x.id,reason:'activation_'+x.state})));
 const financial=[...(data.applications||[]),...(data.invitations||[]),...(data.tickets||[]),...(data.payments||[]),...(data.entitlements||[])];
 category('financial',['users','applications','invitations','tickets','payments','entitlements'],financial,()=>{
  const apps=new Map((data.applications||[]).map(x=>[x.row.eventId+'/'+x.row.applicationId,x.row]));
  const tickets=new Map((data.tickets||[]).map(x=>[x.row.eventId+'/'+x.row.ticketId,x.row]));
  const result=[];
  for(const x of financial){
   const r=x.row,app=r.applicationId&&apps.get(r.eventId+'/'+r.applicationId),ticket=r.ticketId&&tickets.get(r.eventId+'/'+r.ticketId);
   if(r.userId&&!uid.has(r.userId))result.push({id:x.key,reason:'orphan_event_record'});
   if(r.applicationId&&r.eventId&&(!app||(app.userId&&r.userId&&app.userId!==r.userId)))result.push({id:x.key,reason:'application_association_mismatch'});
   if(r.ticketId&&r.eventId&&(!ticket||(ticket.userId&&r.userId&&ticket.userId!==r.userId)))result.push({id:x.key,reason:'ticket_association_mismatch'});
  }
  return result;
 });
 const waivers=[...(data.waivers||[]),...(data.history||[]),...(data.checkins||[])];
 category('waivers',['users','waivers','history','checkins','tickets'],waivers,()=>{
  const tickets=new Set((data.tickets||[]).map(x=>x.row.eventId+'/'+x.row.ticketId));
  return waivers.filter(x=>(x.row.userId&&!uid.has(x.row.userId))||(x.row.ticketId&&!tickets.has(x.row.eventId+'/'+x.row.ticketId))).map(x=>({id:x.key,reason:'orphan_waiver_or_checkin'}));
 });
 return {at:new Date().toISOString(),score:healthScore(categories),categories,sources,issues,critical:issues.filter(x=>['identity','migration','authentication'].includes(x.category)).length,
  scope:'Stored-record consistency only. Independent NOCTURNE source, Stripe settlement, external waiver archive, and provider account verification remain separate release checks.'};
}
export async function saveDailyHealth(report){
 const day=report.at.slice(0,10),store=blobStore(HEALTH_STORE);
 const aggregate={at:report.at,score:report.score,categories:report.categories,critical:report.critical};
 await store.setJSON('daily/'+day,aggregate);return aggregate;
}
