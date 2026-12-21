import { createHash } from 'node:crypto';
import { getEvent } from './_events.mjs';
import { renderPassportActivationEmail,renderPassportSignInEmail,renderInvitationEmail } from './_mail-templates.mjs';
import { renderPurchaseConfirmation,renderDigitalReceipt } from './_purchase-email-templates.mjs';
import { aurevaInvitation } from './_aureva-invitation.mjs';
import { TRANSACTIONAL_SENDER } from './_email-sender.mjs';
const types=new Set(['vip_confirmation','receipt','activation','sign_in','invitation','first_light']);
const SAMPLE='PREVIEW GUEST',SAFE_LINK='https://example.invalid/preview-only',SAMPLE_LOGIN='https://example.invalid/passport/verify?token=NOT-A-REAL-TOKEN',SUPPORT='help@enterwildones.com';
export function transactionalPreview(eventId,type){
 const event=getEvent(eventId);
 if(!event||event.eventId!==eventId||!types.has(type)||(type==='first_light'&&event.slug!=='aureva'))return null;
 const ticket={ticketId:'WLD-'+event.invitationPrefix+'-TKT-0000000000000000'};
 const receipt={ref:'WO-'+event.invitationPrefix+'-00000000000000000000',ticketId:ticket.ticketId,
  total:15500,net:15500,refund:0,currency:'usd',state:'Paid',paidAt:'2026-12-21T20:00:00Z',test:true,
  lines:[{label:'Admission (illustrative)',amount:5500},{label:'Drink Package (illustrative)',amount:7500},{label:'Late Checkout (illustrative)',amount:2500}]};
 let mail;
 if(type==='vip_confirmation')mail=renderPurchaseConfirmation({event,name:SAMPLE,ticket,receipt,vip:{benefits:['Drink Package','Late Checkout']},support:SUPPORT});
 if(type==='receipt')mail=renderDigitalReceipt({event,name:SAMPLE,receipt,support:SUPPORT});
 if(type==='activation')mail=renderPassportActivationEmail({name:SAMPLE,link:SAMPLE_LOGIN,support:SUPPORT});
 if(type==='sign_in')mail=renderPassportSignInEmail({link:SAMPLE_LOGIN,support:SUPPORT});
 if(type==='invitation')mail=renderInvitationEmail({event,name:SAMPLE,code:'PREVIEW-NOT-VALID',expiresAt:'2027-01-09T23:59:59-10:00',site:'https://example.invalid',support:SUPPORT});
 if(type==='first_light')mail=aurevaInvitation(event,{scheduleComplete:true,priceCents:5500,name:'FIRST LIGHT RELEASE',phase:1,endsAt:'2027-01-10T10:00:00Z'},SAMPLE);
 // Use the exact candidate renderer; all hyperlink actions are inert in preview
 // and test messages. No real codes, receipt IDs, guest data or token generation.
 if(!mail?.html||!mail.text)throw Error('Template unavailable');
 const html=mail.html.replace(/\bhref\s*=\s*(["']).*?\1/gi,'href="'+SAFE_LINK+'"');
 const subject='[PREVIEW ONLY] '+mail.subject;
 const text='SYNTHETIC PREVIEW — no real ticket, payment or access.\n\n'+mail.text.replace(/https?:\/\/[^\s]+/g,SAFE_LINK);
 const result={eventId,type,sender:TRANSACTIONAL_SENDER,subject,html,text,testAllowed:!['invitation','first_light'].includes(type)};
 return {...result,digest:createHash('sha256').update(JSON.stringify(result)).digest('hex')};
}
export function previewHstDay(now=Date.now()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Honolulu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now)).replaceAll('/','-');
}
export function safeTestRecipient(value){return typeof value==='string'&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value)&&value.length<255;}
export function createPreviewHandler({admin,reauth,origin,settings,claim,send,audit,now=Date.now,respond=Response.json}){
 return async req=>{
  const reply=(data,status=200)=>respond(data,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
  if(!['GET','POST'].includes(req.method))return reply({error:'Method not allowed.'},405);
  if(!admin(req))return reply({error:'Administrator sign-in required.'},401);
  try{
   const config=settings(),to=config.recipient;
   const enabled=Boolean(config.enabled&&safeTestRecipient(to));
   const masked=enabled?to.replace(/^(.{1,2})[^@]*(@.*)$/,'$1***$2'):null;
   if(req.method==='GET'){
    const query=new URL(req.url).searchParams,mail=transactionalPreview(query.get('eventId'),query.get('type'));
    if(!mail)return reply({error:'Unknown template.'},404);
    return reply({...mail,testSendAvailable:enabled&&mail.testAllowed,recipient:masked});
   }
   if(!origin(req)||!reauth(req))return reply({error:'Same-origin request and recent administrator sign-in required.'},403);
   if(!enabled)return reply({error:'Owner-only test sending is not configured.'},409);
   if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'JSON required.'},415);
   let body;try{const raw=await req.text();if(raw.length>1500)return reply({error:'Invalid request.'},400);body=JSON.parse(raw);}catch{return reply({error:'Invalid request.'},400);}
   const mail=transactionalPreview(body?.eventId,body?.type);
   if(!mail||!mail.testAllowed||mail.digest!==body?.digest||body?.confirmation!=='SEND OWNER PREVIEW'||body?.headroomConfirmed!==true)return reply({error:'Review the current permitted preview, confirm free-tier headroom, and explicitly confirm.'},409);
   // No caller-provided recipients, HTML, links, or idempotency IDs. A durable
   // conditional claim caps all realms at one owner test per HST day.
   const day=previewHstDay(now()),key='owner-preview/'+day;
   if(!await claim(key,{day,digest:mail.digest,eventId:mail.eventId,type:mail.type}))return reply({error:'Daily owner test limit reached.'},429);
   await audit({eventId:mail.eventId,action:'email.owner_preview_requested',actor:'master-admin',targetType:'email_preview',targetId:mail.digest,detail:{type:mail.type,day},strict:true});
   const result=await send({eventId:mail.eventId,kind:'preview_test',to,subject:mail.subject,html:mail.html,text:mail.text,key:'wildones-'+key,retryable:false});
   // Accepted is not delivered. Only the existing verified webhook can confirm delivery.
   return result.sent?reply({accepted:true,tracked:result.tracked===true,status:'accepted'}):reply({error:'Provider did not confirm acceptance. No automatic retry; inspect Email Health.'},503);
  }catch{return reply({error:'Preview unavailable. No automatic send or retry.'},503);}
 };
}
