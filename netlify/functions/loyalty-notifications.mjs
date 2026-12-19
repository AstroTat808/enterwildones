import {snapshot} from './admin-users.mjs';
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,eventKey} from './_stores.mjs';
import {listEvents} from './_events.mjs';
import {runtimeEvent} from './_sales-control.mjs';
import {accountSecurityEnabled,accountAllowed} from './_password-store.mjs';
import {loginUser} from './_passport-auth.mjs';
import {trackedEmail} from './_email-service.mjs';
import {eligible,unsubscribeToken,digest,address} from './_crm-policy.mjs';
import {milestones,loadRules,rewardStore,tierNotice} from './_reward-rules.mjs';
import {salePhase,guestLoyalty} from './_champion-access.mjs';
import {findRedeemedInvitationForUser} from './_checkout-access.mjs';
import {communityEnabled,currentMembership,communityInvitationAllowed} from './_community.mjs';
import {claimedEndorsement} from './_cycle-rewards.mjs';

const read=(store,key)=>store.get(key,{type:'json',consistency:'strong'});
async function canBuy(user,event,policy){
 if(Date.now()>=Date.parse(event.startsAt)||salePhase(await runtimeEvent(event),Date.now(),policy).phase!=='champion')return false;
 if(await read(blobStore(STORES.ticketIndexes),eventKey(event.eventId,'user/'+user.userId)))return false;
 const i=await findRedeemedInvitationForUser(event.eventId,user.userId,user.email);
 if(i)return i.status==='redeemed'&&!i.revokedAt&&!Number(i.purchaseCount)&&Number(i.maxTickets||1)===1&&
  (!i.expiresAt||Date.parse(i.expiresAt)>Date.now())&&await communityInvitationAllowed(i,user);
 return communityEnabled()&&((await currentMembership(user)).trusted||!!await claimedEndorsement(user,event));
}

export default async()=>{
 if(globalThis.Netlify?.context?.deploy?.context!=='production')return new Response('Disabled');
 const store=blobStore(rewardStore),policy=await loadRules(store);
 // Run one daily award sweep when email is off. Passport also awards on load.
 if(!policy.email&&(new Date().getUTCHours()!==19||new Date().getUTCMinutes()>=15))return new Response('Email off');
 const s=await snapshot();
 if(!s.policy||JSON.stringify(policy)!==JSON.stringify(s.policy))return new Response('Settings changed',{status:503});
 const members=s.profiles.filter(p=>p.status==='active'&&p.loyalty&&!p.staff?.blocked&&!p.security?.suspended);
 const footer=env('WILDONES_MARKETING_POSTAL_ADDRESS'),secret=env('WILDONES_ADMIN_SESSION_SECRET');
 const configured=policy.email&&footer&&secret&&env('RESEND_API_KEY')&&accountSecurityEnabled()&&!s.missing.length;
 const audience=new Set(configured?eligible(members,s.profiles,s.blocked):[]);
 const events=listEvents(),windows=[];
 if(configured)for(const event of events){
  const runtime=await runtimeEvent(event);
  if(salePhase(runtime,Date.now(),policy).phase==='champion')windows.push(event);
 }
 let sent=0,review=0;
 async function processGuest(p){
  await milestones(store,p.id,p.loyalty.tier);
  if(!audience.has(p))return;
  const tier=await tierNotice(store,p.id,p.loyalty.tier);
  const offers=p.loyalty.presale?windows.map(event=>({event,id:'access/'+event.eventId,subject:event.name+' early access is open',copy:'Your early ticket window for '+event.name+' is open. Admission is subject to availability.'})):[];
  for(const notice of [...offers,...(tier?[tier]:[])]){
   const key='notice/'+digest(p.id)+'/'+notice.id;
   if(await read(store,key))continue;
   const email=address(p),hash=digest(email),user=await loginUser(email);
   if(user?.userId!==p.id||!await accountAllowed(user))return;
   const live=await guestLoyalty(user,policy);
   if(!live||live.score.tier!==p.loyalty.tier)return;
   if(notice.event&&(!live.eligible||!await canBuy(user,notice.event,policy)))continue;
   const event=notice.event||events.find(e=>p.payments.some(x=>x.eventId===e.eventId)||p.tickets.some(x=>x.eventId===e.eventId))||events[0];
   if(!event||JSON.stringify(await loadRules(store))!==JSON.stringify(policy)||await read(blobStore('wildones-crm-optouts'),hash)||(await read(blobStore('wildones-crm-v1'),'staff/'+p.id))?.blocked)return;
   const day=new Date(Date.now()-36000000).toISOString().slice(0,10);
   const daily='daily/'+day+'/'+hash;
   if(!(await blobStore('wildones-crm-v1').setJSON(daily,{kind:'loyalty'},{onlyIfNew:true}))?.modified)return;
   if(!(await store.setJSON(key,{status:'reserved',at:Date.now()},{onlyIfNew:true}))?.modified)return;
   const url='https://enterwildones.com/unsubscribe/wildones?token='+unsubscribeToken(secret,hash);
   let status='review';
   try{
    const result=await trackedEmail({eventId:event.eventId,kind:'crm_loyalty',sourceId:p.id,to:email,subject:notice.subject,key:'loyalty-'+digest(key),
     text:'Aloha,\n\n'+notice.copy+'\nhttps://enterwildones.com/passport\n\nMahalo,\nWild Ones\n'+footer+'\nUnsubscribe: '+url});
    if(result.sent)status='accepted';
   }catch{}
   await store.setJSON(key,{status,at:Date.now()});
   if(status==='accepted')sent++;else review++;
   return;
  }
 }
 for(let i=0;i<members.length;i+=5)await Promise.all(members.slice(i,i+5).map(processGuest));
 return Response.json({sent,review},{status:review||policy.email&&!configured?503:200});
};
export const config={schedule:'*/15 * * * *'};
