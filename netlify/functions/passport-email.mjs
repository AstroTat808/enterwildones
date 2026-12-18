import {randomInt,randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import {readVerifiedPassportSession,clearPassportCookie} from './_passport-auth.mjs';
import {sameOrigin} from './_security.mjs';
import {json,readBody} from './_response.mjs';
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES,emailIndexKey,normalizedEmail,sha256} from './_stores.mjs';
import {renderBrandedNoticeEmail} from './_mail-templates.mjs';
import {writeAudit} from './_audit.mjs';
const opt={type:'json',consistency:'strong'};
const code=()=>String(randomInt(10000000,100000000));
const mac=(id,a,b)=>createHmac('sha256',env('WILDONES_PASSPORT_SESSION_SECRET')).update(JSON.stringify([id,a,b])).digest();
async function deliver(to,pin){
 const mail=renderBrandedNoticeEmail({name:'Wild One',subject:'Verify your Passport email change',title:'Confirm your sign-in email change',
  message:'Enter '+pin+' in your signed-in Passport within 15 minutes. Never share this code. If you did not request this change, ignore this message.'});
 const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env('RESEND_API_KEY'),'Content-Type':'application/json'},body:JSON.stringify({from:env('WILDONES_EMAIL_FROM'),to:[to],...mail})});
 if(!res.ok)throw Error('Delivery failed');
}
const businessHandler = async req=>{
 if(req.method!=='POST'||!sameOrigin(req)||req.headers.get('origin')!=='https://enterwildones.com'||!req.headers.get('content-type')?.startsWith('application/json'))return json({error:'Same-origin POST required.'},403);
 try{
  const session=await readVerifiedPassportSession(req);
  if(!session)return json({error:'Sign in again.'},401);
  const id=session.userId,b=await readBody(req),email=normalizedEmail(b.email);
  const users=blobStore(STORES.users),indexes=blobStore(STORES.userIndexes),addresses=blobStore('wildones-login-address'),pending=blobStore('wildones-email-confirmations');
  const u=await users.get(id,opt),current=await addresses.getWithMetadata(id,opt);
  if(u?.status!=='active'||u.email!==session.email||(current?.data?.version||'')!==(session.loginVersion||''))return json({error:'Session changed. Sign in again.'},403);
  const from=current?.data?.email||u.email;
  if(email===from||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split('@').length!==2)return json({error:'Enter a different valid address.'},400);
  const ek=emailIndexKey(email),ref=await indexes.get(ek,opt),original=await users.get('usr_'+sha256(email).slice(0,32),opt);
  if((ref&&ref.userId!==id)||(original&&original.userId!==id))return json({error:'Address unavailable. No accounts were combined.'},409);
  const binding=sha256(JSON.stringify([id,session.iat,session.loginVersion||'',from,email]));
  if(b.action==='request'){
   const previous=await pending.getWithMetadata(id,opt);
   if(previous?.data?.created>Date.now()-120000)return json({error:'Wait two minutes before requesting another pair.'},429);
   const a=code(),z=code(),nonce=randomUUID();
   const challenge={binding,nonce,created:Date.now(),hash:mac(nonce,a,z).toString('hex'),tries:0};
   if(!(await pending.setJSON(id,challenge,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})).modified)throw Error();
   await deliver(from,a);await deliver(email,z);
   return json({message:'Check both inboxes. Enter the codes here within 15 minutes.'});
  }
  if(b.action!=='confirm')return json({error:'Unknown action.'},400);
  const row=await pending.getWithMetadata(id,opt),r=row?.data;
  if(!r||r.binding!==binding||r.used||r.tries>=5||Date.now()-r.created>=900000)return json({error:'Request fresh codes in this session.'},409);
  const valid=timingSafeEqual(Buffer.from(r.hash,'hex'),mac(r.nonce,b.current,b.next));
  if(!(await pending.setJSON(id,{...r,tries:r.tries+1,used:valid},{onlyIfMatch:row.etag})).modified)throw Error();
  if(!valid)return json({error:'Codes did not match. Check both inboxes.'},400);
  await writeAudit({actor:'passport',action:'passport.login_email_change_authorized',targetType:'user',targetId:id,detail:{from:sha256(from),to:sha256(email)},strict:true});
  if(!ref&&!(await indexes.setJSON(ek,{userId:id,loginOnly:true,createdAt:new Date().toISOString()},{onlyIfNew:true})).modified)throw Error();
  if((await indexes.get(ek,opt))?.userId!==id)throw Error();
  const saved=await addresses.setJSON(id,{email,version:r.nonce,changedAt:new Date().toISOString()},current?{onlyIfMatch:current.etag}:{onlyIfNew:true});
  if(!saved.modified)throw Error();
  return json({message:'Email changed. Sign in using your new address.'},200,{'Set-Cookie':clearPassportCookie()});
 }catch{return json({error:'Unable to verify the change. Refresh your Passport before retrying.'},503);}
};
export const config={path:'/api/passport/change-email'};

import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
