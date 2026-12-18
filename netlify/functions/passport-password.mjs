import {activated} from './_passport-cohort.mjs';
import { passwordsEnabled,passwordRecord,ratePassword,enrollPassword,loginHistory } from './_password-store.mjs';
import { hashPassword,verifyPassword,validPassword } from './_password-crypto.mjs';
import { findUserByEmail,loginUser,readVerifiedPassportSession,createPassportSession,passportCookie } from './_passport-auth.mjs';
import { normalizedEmail } from './_stores.mjs';
import { verifyTurnstile } from './_turnstile.mjs';
import { json,readBody,clientIp } from './_response.mjs';
import { sameOrigin } from './_security.mjs';
const generic='Email or password is incorrect.';
export default async req=>{
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  if(!passwordsEnabled())return json({error:'Password sign-in is not available.'},404);
  if(!sameOrigin(req)||!req.headers.get('origin'))return json({error:'Origin not allowed.'},403);
  let b;try{b=await readBody(req);}catch{return json({error:'Invalid request.'},400);}
  try{
    if(b.action==='login'){
      const email=normalizedEmail(b.email),password=b.password;
      if(email.length>254||!email||typeof password!=='string'||Buffer.byteLength(password)>512)return json({error:generic},401);
      const bot=await verifyTurnstile(req,b.turnstileToken,'passport_login');
      if(!bot.ok)return json({error:bot.error},403);
      if(!await ratePassword(email,clientIp(req)))return json({error:'Too many attempts. Try again later.'},429,{'Retry-After':'900'});
      const user=await loginUser(email),record=user?.status==='active'?await passwordRecord(user.userId):null;
      const valid=await verifyPassword(password,record?.password_hash);
      if(!valid||!user||!record||record.suspended){if(user)await loginHistory(user.userId,'password_login','denied');return json({error:generic},401);}
      await loginHistory(user.userId,'password_login','success');await activated(user);
      const token=createPassportSession(user,{amr:'password',credentialVersion:Number(record.version)});
      return json({ok:true},200,{'Set-Cookie':passportCookie(token)});
    }
    if(b.action==='enroll'){
      const session=await readVerifiedPassportSession(req);
      if(!session||session.amr!=='email'||!session.enrollmentTokenId||Date.now()/1000-session.iat>900)return json({error:'Use a fresh email sign-in link before creating or resetting your password.'},403);
      const user=await findUserByEmail(session.email);
      if(!user||user.status!=='active'||user.userId!==session.userId)return json({error:'Account is not available.'},403);
      if(!validPassword(b.password))return json({error:'Choose a password of 15–128 characters.'},400);
      const hash=await hashPassword(b.password);
      const version=await enrollPassword({userId:user.userId,tokenId:session.enrollmentTokenId,version:Number(session.credentialVersion||0),hash});
      const token=createPassportSession(user,{loginVersion:session.loginVersion||'',amr:'password',credentialVersion:version});
      return json({ok:true},200,{'Set-Cookie':passportCookie(token)});
    }
    return json({error:'Invalid action.'},400);
  }catch(e){if(e.message==='Fresh email confirmation required.')return json({error:'Use a fresh email sign-in link to set your password.'},403);return json({error:'Password service is temporarily unavailable.'},503);}
};
export const config={path:'/api/passport/password'};
