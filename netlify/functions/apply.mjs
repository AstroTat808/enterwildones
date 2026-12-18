import { env } from './_env.mjs';
import { renderBrandedNoticeEmail } from './_mail-templates.mjs';import { blobStore } from './_blob-store.mjs';import { resolveEvent } from './_events.mjs';import { findOrCreateUser } from './_identity.mjs';import { clean,clientIp,json,readBody } from './_response.mjs';import { STORES,eventEmailIndexKey,eventKey,eventPhoneIndexKey,normalizedEmail,normalizedPhone,sha256 } from './_stores.mjs';import { verifyTurnstile } from './_turnstile.mjs';const MAX={fullName:120,preferredName:120,email:254,phone:40,location:160,instagram:120,referral:160,community:1500,whyAttend:2000,groupNames:1000};const RATE_WINDOW_MS=3600000,RATE_MAX=5;function validate(f){if(!clean(f.fullName,MAX.fullName))return'Full name is required.';const email=normalizedEmail(f.email);if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return'A valid email address is required.';if(normalizedPhone(f.phone).length!==10)return'A valid 10-digit mobile number is required.';if(!clean(f.location,MAX.location))return'Location is required.';if(!clean(f.referral,MAX.referral))return'Referral source is required.';if(clean(f.whyAttend,MAX.whyAttend).length<30)return'Tell us a little more about why you want to attend.';if(f.conductAck!==true&&f.conductAck!=='yes')return'The Code of Conduct acknowledgement is required.';if(f.selectionAck!==true&&f.selectionAck!=='yes')return'The selection acknowledgement is required.';if(f.privacyAck!==true&&f.privacyAck!=='yes')return'The Privacy Notice acknowledgement is required.';return null;}function spamScore(f){const text=[f.fullName,f.preferredName,f.location,f.instagram,f.referral,f.community,f.whyAttend,f.groupNames].map(v=>clean(v,5000).toLowerCase()).join('\n');let score=0;const urls=text.match(/(?:https?:\/\/|www\.)\S+/g)||[];if(urls.length>=2)score+=3;else if(urls.length===1)score+=1;for(const signal of['telegram','t.me/','wa.me/','whatsapp','bulk messages','contact form messages'])if(text.includes(signal))score+=2;return score;}async function rate(req,eventId,email){const store=blobStore(STORES.rateLimits);const now=Date.now();const ipKey=`apply/${eventId}/ip/${sha256(clientIp(req))}`,emailKey=`apply/${eventId}/email/${sha256(normalizedEmail(email))}`;const[ipState,emailState]=await Promise.all([store.get(ipKey,{type:'json'}).catch(()=>null),store.get(emailKey,{type:'json'}).catch(()=>null)]);const current=ipState&&Number(ipState.windowStart)>now-RATE_WINDOW_MS?ipState:{windowStart:now,count:0};if(Number(current.count)>=RATE_MAX)return{blocked:true,retryAfter:Math.max(60,Math.ceil((Number(current.windowStart)+RATE_WINDOW_MS-now)/1000))};if(emailState&&Number(emailState.lastSubmittedAt)>now-1800000)return{blocked:true,retryAfter:1800};await Promise.all([store.setJSON(ipKey,{windowStart:Number(current.windowStart),count:Number(current.count)+1,updatedAt:now}),store.setJSON(emailKey,{lastSubmittedAt:now})]);return{blocked:false};}async function reserve(eventId,applicationId,email,phone){const indexes=blobStore(STORES.applicationIndexes);const ek=eventEmailIndexKey(eventId,email),pk=eventPhoneIndexKey(eventId,phone);const[e,p]=await Promise.all([indexes.get(ek,{type:'json'}).catch(()=>null),indexes.get(pk,{type:'json'}).catch(()=>null)]);if(e||p)return false;await Promise.all([indexes.setJSON(ek,{applicationId,eventId}),indexes.setJSON(pk,{applicationId,eventId})]);return true;}async function release(eventId,email,phone){const indexes=blobStore(STORES.applicationIndexes);await Promise.allSettled([indexes.delete(eventEmailIndexKey(eventId,email)),indexes.delete(eventPhoneIndexKey(eventId,phone))]);}async function notify(application,event){
  if(!env('RESEND_API_KEY')||!env('WILDONES_EMAIL_FROM')||!env('WILDONES_APPLICATION_NOTIFY_TO'))return;
  const site=(env('WILDONES_SITE_URL')||'https://enterwildones.com').replace(/\/$/,'');
  const mail=renderBrandedNoticeEmail({
    event,
    name:'Wild Ones Team',
    title:'New Access Request',
    subject:`${event.name} access request - ${application.fullName}`,
    preview:`New ${event.name} access request is ready for review.`,
    introduction:'An access request has entered the review queue.',
    message:`Review this ${event.name} application in the secure event admin dashboard.`,
    details:[
      {label:'Event',value:event.name+' ('+event.eventId+')'},
      {label:'Name',value:application.fullName},
      {label:'Email',value:application.email},
      {label:'Phone',value:application.phone},
      {label:'Location',value:application.location},
      ...(application.instagram?[{label:'Instagram',value:application.instagram}]:[]),
      {label:'Referral',value:application.referral},
      {label:'Why attend',value:application.whyAttend}
    ],
    actionUrl:site+'/admin',
    actionLabel:'Review Access Request',
    note:'For authorized Wild Ones administrators only.',
    support:env('WILDONES_HELP_EMAIL','help@enterwildones.com')
  });
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',
    headers:{Authorization:`Bearer ${env('RESEND_API_KEY')}`,'Content-Type':'application/json'},
    body:JSON.stringify({
      from:env('WILDONES_EMAIL_FROM'),
      to:[env('WILDONES_APPLICATION_NOTIFY_TO')],
      subject:mail.subject,
      text:mail.text,
      html:mail.html
    })
  });
  if(!response.ok)console.error('Application notification failed:',response.status);
}
const businessHandler = async(req)=>{if(req.method!=='POST')return json({error:'Method not allowed.'},405);let f;try{f=await readBody(req);}catch{return json({error:'Invalid application request.'},400);}const event=resolveEvent({eventId:f.eventId,slug:f.event||f.slug});if(!event||event.visibility!=='public')return json({error:'Event not found.'},404);if(!event.applicationOpen)return json({error:`Access requests for ${event.name} are not open yet.`,code:'applications_closed'},403);if(!event.routes.apply)return json({error:`${event.name} does not currently use access requests.`,code:'applications_unavailable'},400);if(clean(f.website,100))return json({ok:true},201);const ve=validate(f);if(ve)return json({error:ve},400);const turnstile=await verifyTurnstile(req,f.turnstileToken||f['cf-turnstile-response']);if(!turnstile.ok)return json({error:turnstile.error},403);if(spamScore(f)>=4)return json({ok:true},201);try{const r=await rate(req,event.eventId,f.email);if(r.blocked)return json({error:'Too many access requests. Try again later.'},429,{'Retry-After':String(r.retryAfter)});}catch{return json({error:'Your request could not be verified.'},503);}let user;try{user=await findOrCreateUser({email:f.email,phone:f.phone,fullName:f.fullName,preferredName:f.preferredName});}catch{return json({error:'This contact information conflicts with an existing Wild Ones profile. Contact support.',code:'identity_conflict'},409);}const applicationId=`app_${sha256(`${event.eventId}|${normalizedEmail(f.email)}`).slice(0,32)}`;let reserved=false;try{reserved=await reserve(event.eventId,applicationId,f.email,f.phone);}catch{return json({error:'Your request could not be checked for an existing submission.'},503);}if(!reserved)return json({error:`An access request for ${event.name} already exists with this contact information.`,code:'duplicate_application'},409);const createdAt=new Date().toISOString();const application={applicationId,eventId:event.eventId,userId:user.userId,createdAt,updatedAt:createdAt,status:'pending',decision:null,decidedAt:null,decidedBy:null,invitationId:null,fullName:clean(f.fullName,MAX.fullName),preferredName:clean(f.preferredName,MAX.preferredName),email:normalizedEmail(f.email),phone:normalizedPhone(f.phone),location:clean(f.location,MAX.location),instagram:clean(f.instagram,MAX.instagram),referral:clean(f.referral,MAX.referral),community:clean(f.community,MAX.community),whyAttend:clean(f.whyAttend,MAX.whyAttend),groupNames:clean(f.groupNames,MAX.groupNames),conductAck:true,selectionAck:true,privacyAck:true,marketingOptIn:f.marketingOptIn===true||f.marketingOptIn==='yes'};const applications=blobStore(STORES.applications);try{await applications.setJSON(eventKey(event.eventId,applicationId),application);}catch{await release(event.eventId,f.email,f.phone);return json({error:'Your access request could not be stored.'},500);}notify(application,event).catch(()=>{});return json({ok:true,applicationId,eventId:event.eventId,eventName:event.name,status:'pending'},201);};export const config={path:'/api/apply'};
import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
