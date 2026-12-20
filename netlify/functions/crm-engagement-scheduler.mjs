import {snapshot} from './admin-users.mjs';
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,eventKey} from './_stores.mjs';
import {listEvents} from './_events.mjs';
import {runtimeEvent} from './_sales-control.mjs';
import {stripeGet,stripeMode} from './_stripe.mjs';
import {accountSecurityEnabled,accountAllowed} from './_password-store.mjs';
import {loginUser} from './_passport-auth.mjs';
import {trackedEmail} from './_email-service.mjs';
import {eligible,unsubscribeToken,digest,address} from './_crm-policy.mjs';
import {nextMessage} from './_crm-engagement.mjs';


const get=(name,key)=>blobStore(name).get(key,{type:'json',consistency:'strong'});
async function recheck(p,plan,email,hash){
 const {event,order,kind}=plan;
 const user=await loginUser(email);
 if(user?.userId!==p.id||!await accountAllowed(user)||await get('wildones-crm-optouts',hash))return false;
 const flags=await get('wildones-crm-v1','staff/'+p.id);
 if(flags?.blocked||flags?.revision!==p.staff?.revision)return false;
 if(kind==='birthday')return true;
 const id=event.eventId;
 if(!(await runtimeEvent(event)).ticketSalesOpen||await get(STORES.ticketIndexes,eventKey(id,'user/'+p.id)))return false;
 const invite=await get(STORES.invitations,eventKey(id,plan.invite.invitationId));
 if(!invite||invite.userId!==p.id||invite.revokedAt||invite.status!==plan.invite.status||Number(invite.purchaseCount)||Date.parse(invite.expiresAt)<=Date.now())return false;
 const latest=await get(STORES.payments,eventKey(id,'checkout-latest/'+invite.invitationId));
 if(!order)return !latest;
 if(!latest||latest.paymentId!==order.paymentId||latest.userId!==p.id)return false;
 if(stripeMode()!=='live')return false;
 const session=await stripeGet('checkout/sessions/'+encodeURIComponent(order.paymentId));
 return session?.id===order.paymentId&&session.livemode===true&&session.status==='expired'&&session.payment_status==='unpaid'&&session.metadata?.user_id===p.id&&session.metadata?.event_id===id;
}
export default async()=>{
 const enabled=Object.fromEntries(['birthday','invitation','checkout'].map(k=>[k,env('WILDONES_CRM_'+k.toUpperCase())==='true']));
 if(globalThis.Netlify?.context?.deploy?.context!=='production'||!Object.values(enabled).some(Boolean))return new Response('Disabled');
 const secret=env('WILDONES_ADMIN_SESSION_SECRET'),footer=env('WILDONES_MARKETING_POSTAL_ADDRESS');
 if(!secret||!footer||!env('RESEND_API_KEY')||!accountSecurityEnabled())return new Response('Configuration incomplete',{status:503});
 const s=await snapshot();
 if(s.missing.length)return new Response('Incomplete audience data',{status:503});
 const events=await Promise.all(listEvents().map(e=>runtimeEvent(e)));
 const store=blobStore('wildones-crm-v1'),now=Date.now(),today=new Date(now-36000000).toISOString().slice(0,10);
 let accepted=0,review=0;
 const queue=eligible(s.profiles,s.profiles,s.blocked);
 for(let i=0;i<queue.length;i+=6)await Promise.all(queue.slice(i,i+6).map(async p=>{
  if(enabled.birthday){
   const member=await get('wildones-member-profile-v1',p.id);
   if(member)p.staff={...p.staff,birthday:member.birthday};
  }
  const plan=nextMessage(p,events,now,enabled);if(!plan)return;
  const {event,kind,period}=plan,email=address(p),hash=digest(email);
  const key='auto/'+kind+'/'+period+'/'+digest(p.id),daily='daily/'+today+'/'+hash;
  if(await get('wildones-crm-v1',key)||!await recheck(p,plan,email,hash))return;
  if(!(await store.setJSON(daily,{kind},{onlyIfNew:true}))?.modified)return;
  if(!(await store.setJSON(key,{status:'reserved',at:new Date().toISOString()},{onlyIfNew:true}))?.modified)return;
  const name=(p.preferredName||p.name||'Wild One').replace(/[\r\n]/g,' ').slice(0,80);
  const copy={
   birthday:['Happy birthday from Wild Ones','We’re celebrating you today. Thank you for being part of our community.'],
   invitation:['Your invitation to '+event.name,'You’re invited to '+event.name+'. Use your original invitation code at https://enterwildones.com/invite to continue. Admission is subject to availability.'],
   checkout:['Still interested in '+event.name+'?','Your previous checkout expired. Sign in at https://enterwildones.com/passport to check availability and current prices.']
  }[kind];
  const url='https://enterwildones.com/unsubscribe/wildones?token='+unsubscribeToken(secret,hash);
  let status='review';
  try{
   const delivery=await trackedEmail({eventId:event.eventId,kind:'crm_'+kind,sourceId:p.id,to:email,subject:copy[0],key:'crm-'+digest(key),text:'Aloha '+name+',\n\n'+copy[1]+'\n\nMahalo,\nWild Ones\n'+footer+'\nUnsubscribe: '+url});
   if(delivery.sent)status='accepted';
  }catch{}
  if(status==='accepted')accepted++;else review++;
  await store.setJSON(key,{status,at:new Date().toISOString()});
 }));
 return Response.json({accepted,review},{status:review?503:200});
};
export const config={schedule:'0 19 * * *'};
