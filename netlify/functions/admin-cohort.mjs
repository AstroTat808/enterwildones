import {runtimeEvent} from './_sales-control.mjs';
import {loginUser,loginAddress} from './_passport-auth.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies,sameOrigin} from './_security.mjs';
import {env} from './_env.mjs';
import {json} from './_response.mjs';
import {writeAudit} from './_audit.mjs';
import {blobStore} from './_blob-store.mjs';
import {inspectPassportIdentity} from './_passport-identity-repair.mjs';
import {STORES,sha256,normalizedEmail,normalizedPhone,phoneIndexKey} from './_stores.mjs';
import {readArchive} from './admin-request-archive.mjs';
import {communityEnabled,communityInvitationAllowed,importEnabled,inspectIdentity,importIdentity,ensureCommunityInvitation} from './_community.mjs';
import {accountAllowed} from './_password-store.mjs';
import {createMagicLink} from './_passport-auth.mjs';
import {getEvent,listEvents} from './_events.mjs';
import {renderBrandedNoticeEmail} from './_mail-templates.mjs';
import {trackedEmail} from './_email-service.mjs';
import {cohort,get,claim,eventId,mailKey,uniqueContact,metrics,inviteCandidate,invitationCertificate,identityApproval,pilotReady} from './_passport-cohort.mjs';
const origin='https://enterwildones.com';
const now=()=>new Date().toISOString();
const production=()=>globalThis.Netlify?.context?.deploy?.context==='production';
const certified=()=>production()&&/^[a-f0-9]{40}$/.test(PUBLISHED_BUILD_SHA)&&(!env('COMMIT_REF')||env('COMMIT_REF')===PUBLISHED_BUILD_SHA)&&PUBLISHED_BUILD_SHA===env('WILDONES_COMMUNITY_CERTIFIED_SHA');
const audit=(action,targetId,detail)=>writeAudit({eventId,action:'cohort.'+action,actor:'admin',targetType:'request',targetId,detail,strict:true});
async function list(store,prefix){
 const s=blobStore(store),out=[];
 for await(const page of s.list({prefix,paginate:true})){
  for(let i=0;i<page.blobs.length;i+=12)await Promise.all(page.blobs.slice(i,i+12).map(async ({key})=>{
   const item=await get(s,key);
   if(!item)throw Error('Missing record');
   out.push(item);
  }));
 }
 return out;
}
async function snapshot(){
 const a=await readArchive(blobStore('wildones-historical-requests'));
 if(!a||a.records.length!==150||a.records.filter(r=>r.status==='approved').length!==118)throw Error('Inventory mismatch');
 return a;
}
async function link(a,r){
 if(!uniqueContact(r,a.records))throw Error('Duplicate contact');
 const user=await importIdentity(r,{source:'nocturne-request'});
 if(!await accountAllowed(user))throw Error('Account unavailable');
 const s=cohort(),k='member/'+user.userId;
 const member={id:user.userId,digest:a.digest,source:sha256(r.sourceId),emailHash:sha256(normalizedEmail(r.email)),at:now(),initial:r.status==='approved'};
 await claim(s,k,member);
 const saved=await get(s,k);
 if(saved?.source!==member.source||saved.digest!==a.digest||saved.emailHash!==member.emailHash)throw Error('Link conflict');
}
async function check(a,m){
 const row=a.records.find(r=>sha256(r.sourceId)===m.source);
 if(!row||row.status!=='approved'||m.digest!==a.digest||!m.initial||!uniqueContact(row,a.records))throw Error('Invalid link');
 const {user}=await inspectIdentity(row);
 if(user?.userId!==m.id||!await accountAllowed(user))throw Error('Identity changed');
 return {user,row};
}
async function send(user,kind,destination){
 const s=cohort(),key=mailKey(kind,user.userId),invite=kind==='aureva';
 if(!await claim(s,'outbox/'+key,{at:now(),kind}))return 'held';
 const actionUrl=invite?origin+'/passport':origin+'/passport/verify?token='+encodeURIComponent(await createMagicLink(user));
 const title=invite?'Your invitation to AUREVA':'Your Wild Ones Passport is ready';
 const mail=renderBrandedNoticeEmail({name:user.preferredName||user.fullName,title,subject:title,
  introduction:invite?'Realm I · Light':'Four Realms · One Journey',
  message:kind==='pilot'?'Sign in to your restored Wild Ones Passport. This private link works once for one hour.':invite?'Join us for AUREVA. Open your Passport to view your invitation and available tickets.':'Your NOCTURNE application was approved. Sign in to open your Passport. This link works once for one hour.',
  actionUrl,actionLabel:invite?'View invitation':'Open my Passport',
  note:invite?'To opt out of future invitations, email help@enterwildones.com.':'For a fresh link visit enterwildones.com/passport.'});
 const result=await trackedEmail({...mail,eventId,kind:'cohort_'+kind,to:destination||(await loginAddress(user.userId))?.email||user.email,key,sourceId:user.userId});
 const state=result.sent&&result.tracked!==false?'accepted':'review';
 await claim(s,'result/'+key,{at:now(),state});
 return state;
}
export async function invitations(){
 if(importEnabled()||!communityEnabled()||!certified()||env('WILDONES_COHORT_INVITES')!=='true')return;
 const live=async()=>runtimeEvent(getEvent(eventId));
 const event=await live();
 if(!event?.ticketSalesOpen||!(Date.parse(event.startsAt)>Date.now()))return;
 const s=cohort(),cert=await get(s,'certificate'),a=await snapshot();
 if(!invitationCertificate(cert,a,env('WILDONES_INVITATION_CERTIFICATE_SHA')))return;
 const pilot=await get(s,'pilot');
 if(!pilotReady(pilot,await get(s,'pilot-login'),await get(s,'pilot-loaded')))return;
 const prefix='invite-daily/'+now().slice(0,10)+'/';
 let slot=(await s.list({prefix})).blobs.length,sent=0;
 for(const id of cert.ids){
  if(sent>=3||slot>=10)break;
  // The grouped pair has unresolved historical purchases.
  if(id===pilot.secondary||id===pilot.id)continue;
  const activation=await get(s,'activated/'+id);
  if(activation?.digest!==a.digest||await get(s,'outbox/'+mailKey('aureva',id)))continue;
  const member=await get(s,'member/'+id);
  const {user,row}=await check(a,member);
  const address=normalizedEmail((await loginAddress(id))?.email||user.email);
  const available=async current=>{
   if((await loginUser(address))?.userId!==id)return false;
   const [tickets,apps]=await Promise.all([STORES.tickets,STORES.applications].map(store=>list(store,eventId+'/')));
   return inviteCandidate(row,current,activation,address,tickets,apps);
  };
  if(!await available(user))continue;
  const invitation=await ensureCommunityInvitation(event,user);
  if(!invitation||invitation.purchaseCount||!await communityInvitationAllowed(invitation,user))continue;
  if(!(await live())?.ticketSalesOpen||Date.parse(event.startsAt)<=Date.now())return;
  const {user:current}=await check(a,member);
  if(!await available(current))continue;
  if(!await claim(s,prefix+slot++,{at:now()}))return;
  if(!await claim(s,'invite-address/'+eventId+'/'+sha256(address),{at:now()}))continue;
  if(await send(current,'aureva',address)!=='accepted')return;
  sent++;
 }
}
export default async req=>{
 if(!production()||req.method!=='POST'||new URL(req.url).origin!==origin||req.headers.get('origin')!==origin||
 !sameOrigin(req)||!verifyAdminSession(parseCookies(req).wildones_admin||''))return json({error:'Production administrator required'},403);
 try{
  const b=await req.json(),a=await snapshot(),s=cohort(),digest=a.digest;
  const approved=a.records.filter(r=>r.status==='approved');
  const members=(await list('wildones-request-cohort-v1','member/')).filter(m=>m.initial&&m.digest===digest);
  const certificate=await get(s,'certificate');
  const pilot=await get(s,'pilot'),ready=pilotReady(pilot,await get(s,'pilot-login'),await get(s,'pilot-loaded'));
  if(b.action==='directory'){
   const events=listEvents({includeHidden:true});
   const [users,apps,invites,tickets,attendance]=await Promise.all([list(STORES.users,''),list(STORES.applications,''),list(STORES.invitations,''),list(STORES.tickets,''),list(STORES.checkins,'')]);
   const people=[];
   for(let i=0;i<users.length;i+=10)await Promise.all(users.slice(i,i+10).map(async u=>{
    const id=u.userId;if(!id)throw Error('Invalid identity');
    const [address,login,member]=await Promise.all([loginAddress(id),get(s,'activated/'+id),get(s,'member/'+id)]);
    const realms=events.map(e=>{
     const matches=x=>x.eventId===e.eventId&&x.userId===id;
     const states=[...apps.filter(matches).map(x=>'Request '+x.status),...invites.filter(matches).map(x=>'Invite '+x.status),...tickets.filter(matches).map(x=>'Ticket '+x.status)];
     if(attendance.some(matches))states.push('Check-in recorded');
     if(e.slug==='nocturne'&&member)states.push('2026 approved request');
     return [...new Set(states)].join(' · ');
    });
    people.push({id,name:u.fullName||u.preferredName||'Unnamed',email:address?.email||u.email,original:u.email,status:u.status,login:login?.at||null,realms});
   }));
   return json({people:people.sort((x,y)=>x.name.localeCompare(y.name)),events:events.map(e=>e.name),primary:pilot?.id,secondary:pilot?.secondary});
  }
  if(b.action==='report'){
   const tickets=await list(STORES.tickets,eventId+'/'),rows=[],review=[];
   for(let i=0;i<members.length;i+=10)await Promise.all(members.slice(i,i+10).map(async ({id})=>rows.push({id,tickets,activation:await get(s,'activated/'+id),
    delivery:await get(blobStore(STORES.emailDeliveries),eventId+'/send/'+sha256(mailKey('activation',id)))})));
   for(const r of a.records.filter(r=>r.status!=='approved')){
    const id=sha256(r.sourceId),decision=await get(s,'decision/'+id);
    review.push({id,name:r.fullName,status:r.status,decision:decision?.action,linked:!!await get(s,'linked/'+id)});
   }
   return json({digest,metrics:metrics(rows),review,certificate,ready,pilotConfigured:!!env("WILDONES_RECOVERY_APPROVAL")&&!pilot});
  }
  if(b.digest!==digest)return json({error:'Refresh the request snapshot'},409);
  if(!certified())return json({error:!PUBLISHED_BUILD_SHA?'Missing production build marker':'Check certified release against published build '+PUBLISHED_BUILD_SHA},409);
  if(b.action==='pilot'){
   if(importEnabled()||!certificate||pilot||!env('WILDONES_RECOVERY_APPROVAL'))return json({error:'Recovery unavailable'},409);
   const email=normalizedEmail(b.email),original=normalizedEmail(b.original),duplicate=normalizedEmail(b.duplicate);
   const approval=sha256(JSON.stringify(['group-v1',original,email,duplicate]));
   if(approval!==env('WILDONES_RECOVERY_APPROVAL'))return json({error:'Group authorization mismatch.'},403);
   const user=await loginUser(email),other=await loginUser(duplicate);
   if(!user||!other||user.email!==original||user.userId===other.userId||await loginUser(original)||
      !certificate.ids.includes(user.userId)||!certificate.ids.includes(other.userId)||certificate.digest!==digest||
      user.fullName.trim().toLowerCase()!==other.fullName.trim().toLowerCase())
    return json({error:'Check verified login, original address and second profile. No action taken.'},409);
   for(const u of [user,other])await check(a,await get(s,'member/'+u.userId));
   const id=user.userId,secondary=other.userId,proof=identityApproval(user);
   if(!proof||!user.loginVersion)return json({error:'Verified login change required.'},409);
   await audit('directory_group',id,{secondary,digest,approval});
   if(!await claim(s,'pilot',{id,secondary,proof,at:now()}))return json({error:'Already requested'},409);
   return json({state:await send(user,'activation')});
  }
  if(b.action==='provision'){
   if(!importEnabled()||!Number.isInteger(b.offset)||b.offset<0||b.offset>=118)return json({error:'Check migration settings and batch'},409);
   await audit(b.action,digest,{offset:b.offset});
   for(const r of approved.slice(b.offset,b.offset+5))await link(a,r);
  }else if(b.action==='certify'){
   if(importEnabled()||members.length!==118||new Set(members.map(m=>m.source)).size!==118||new Set(members.map(m=>m.id)).size!==118)
    return json({error:'Disable import and reconcile all 118 identities first'},409);
   for(let i=0;i<members.length;i+=10)await Promise.all(members.slice(i,i+10).map(m=>check(a,m)));
   const cert={digest,ids:members.map(m=>m.id).sort(),at:now(),sha:PUBLISHED_BUILD_SHA,requests:150,approved:118,remaining:32,importEnabled:false};
   await audit('certify',digest,{checksum:sha256(JSON.stringify(cert))});
   await claim(s,'certificate',cert);
  }else if(b.action==='activation'&&certificate?.digest===digest&&!importEnabled()){
   if(!ready)return json({error:'Complete the pilot sign-in and open the Passport first.'},409);
   await audit('activation',digest,{});
   for(const id of certificate.ids){
    if(id===pilot.secondary||id===pilot.id)continue;
    if(await get(s,'outbox/'+mailKey('activation',id)))continue;
    const {user}=await check(a,await get(s,'member/'+id));
    const day=now().slice(0,10);
    const prefix='daily/'+day+'/';
    const used=await s.list({prefix});
    const index=used.blobs.length;
    if(index>=60)return json({state:'daily_limit'});
    if(!await claim(s,prefix+index,{at:now()}))return json({error:'Another send in progress'},409);
    return json({state:await send(user,'activation')});
   }
   return json({state:'finished'});
  }else if(['approve','reject'].includes(b.action)&&certificate?.digest===digest){
   if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>32||!String(b.reason||'').trim())return json({error:'Select requests and enter a reason'},400);
   if(b.ids.some(id=>!a.records.some(x=>sha256(x.sourceId)===id&&['pending','shortlist'].includes(x.status))))return json({error:'Invalid selection'},409);
   const results=[];
   for(const id of new Set(b.ids)){
    const r=a.records.find(x=>sha256(x.sourceId)===id);
    if(!r||!['pending','shortlist'].includes(r.status))return json({error:'Ineligible record'},409);
    try{
     const decision={action:b.action,reason:String(b.reason).slice(0,500),at:now()};
     await audit(b.action,id,decision);
     await claim(s,'decision/'+id,decision);
     if((await get(s,'decision/'+id)).action!==b.action)throw Error('Conflict');
     if(b.action==='approve'){await link(a,r);await claim(s,'linked/'+id,{at:now()});}
     results.push({id,ok:true});
    }catch{results.push({id,ok:false});}
   }
   return json({results});
  }else return json({error:'Action unavailable'},409);
  return json({ok:true});
 }catch{return json({error:'Check archive, identity conflicts and saved progress before retrying.'},503);}
};
export const config={path:'/api/admin/passport-cohort'};

