import { adminDirectory, adminDirectoryStyles } from './_admin-navigation.mjs';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { createHmac,timingSafeEqual } from 'node:crypto';
import { writeAudit } from './_audit.mjs';
import { readBody } from './_response.mjs';
import { normalizedEmail,sha256 } from './_stores.mjs';
import { inspectPassportIdentity,repairPassportEmailIndex,validPassportEmail } from './_passport-identity-repair.mjs';
const ORIGIN='https://enterwildones.com';
const PATH='/admin/passport-identity';
// Bind form authorization to the authenticated HttpOnly session. A CSRF
// value is not a credential and cannot be used to establish a session.
function csrfFor(session){return createHmac('sha256',session).update('wildones:passport-identity:v1:'+ORIGIN+PATH).digest('hex');}
function validCsrf(value,expected){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(expected,'hex'));}
function trustedFormOrigin(req){
  const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
  if(site&&site!=='same-origin')return false;
  // Native form navigation under no-referrer can legitimately send null.
  // Only exact browser same-origin metadata permits that compatibility path.
  return origin===ORIGIN||((origin===null||origin==='null')&&site==='same-origin');
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
function page(content,status=200){
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Passport identity recovery | Enter Wild Ones</title><style>body{margin:0;background:#100d08;color:#fffaf0;font:16px/1.6 system-ui}main{max-width:760px;margin:auto;padding:24px}a{color:#e8c78b}section,form{border:1px solid #69563b;padding:18px;margin:18px 0;border-radius:8px}label{display:block;margin:12px 0}input,button{box-sizing:border-box;font:inherit;padding:10px;max-width:100%}input{width:100%}button{background:#e8c78b;color:#17110a;border:0;border-radius:4px;cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #fff;outline-offset:3px}dd{margin:0 0 12px;overflow-wrap:anywhere}h1{line-height:1.2}.note{color:#e8c78b}'+adminDirectoryStyles+'</style></head><body><main>'+adminDirectory('/admin/passport-identity')+'<h1>Passport identity recovery</h1>'+content+'</main></body></html>',{status,headers});
}
function form(email='',csrf=''){
  return '<p>Inspect an existing guest by email. The tool never creates a user or changes historical admission, payment or waiver records.</p><form method="post" action="'+PATH+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="action" value="diagnose"><label>Email address <input name="email" type="email" maxlength="254" required autocomplete="off" value="'+esc(email)+'"></label><button type="submit">Inspect identity</button></form>';
}
const descriptions={
  verified_login_alias:'The verified login address resolves to the original Passport. Historical identity and admissions remain unchanged.',
  login_alias_conflict:'The verified login address or original identity index does not agree. Automatic repair is blocked.',
  email_index_healthy:'The email index resolves to the existing active Passport user. Request a new sign-in link on the public Passport page.',
  missing_email_index:'The original identity and historical application evidence match. Only the absent email index may be restored.',
  invalid_email_index:'An existing email index is malformed. Automatic repair is blocked.',
  conflicting_user_records:'The existing index and deterministic user record conflict. Automatic repair is blocked.',
  indexed_user_missing:'The current email index points to a missing user. Automatic repair is blocked.',
  canonical_user_missing:'No deterministic original user record was located. Do not create a replacement user. Review the historical records separately.',
  user_identity_mismatch:'The stored user identity or email does not agree with the request. Automatic repair is blocked.',
  inactive_user:'The stored user is not active. This tool cannot reactivate accounts.',
  invalid_stored_phone:'The stored phone number cannot corroborate the user. Automatic repair is blocked.',
  historical_application_conflict:'Historical application identity or contact details conflict. Automatic repair is blocked.',
  phone_index_conflict:'The stored phone index points to another identity. Automatic repair is blocked.',
  insufficient_identity_evidence:'A matching phone index and at least one consistent historical application are required for automatic repair.'
};
function inspectionPanel(d,csrf){
  const rows=[['Email',d.email],['Original user ID',d.userId||'Not verified'],['User status',d.userStatus||'Unknown'],['Email index',d.indexPresent?'Present':'Missing'],['Phone index',d.phoneIndex],['Historical applications',d.applicationCount],['Matching applications',d.matchingApplications],['Diagnostic status',d.status]];
  let out='<section aria-label="Identity diagnostic"><h2>Diagnostic result</h2><dl>'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl><p class="note">'+esc(descriptions[d.status]||'Manual reconciliation required.')+'</p></section>';
  if(d.repairable)out+='<form method="post" action="'+PATH+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="action" value="repair"><input type="hidden" name="email" value="'+esc(d.email)+'"><input type="hidden" name="expectedUserId" value="'+esc(d.userId)+'"><p>This creates the missing email index only. It will not overwrite an existing index, change a user, or issue a ticket.</p><label>Type REPAIR EMAIL INDEX <input name="confirmation" required pattern="REPAIR EMAIL INDEX" autocomplete="off"></label><button type="submit">Restore existing email index</button></form>';
  if(['email_index_healthy','verified_login_alias'].includes(d.status))out+='<p><a href="/passport">Request a fresh Passport sign-in email</a>. The normal one-hour link and Turnstile protections remain in effect.</p>';
  return out;
}
async function audit(action,d){
  await writeAudit({action,actor:'admin',targetType:'passport_identity',targetId:d.userId||d.canonicalId,
    detail:{emailHash:sha256(d.email),status:d.status,matchingApplications:d.matchingApplications,phoneIndex:d.phoneIndex},strict:true});
}
export default async function handler(req){
  const session=parseCookies(req).wildones_admin||'';
  if(!verifyAdminSession(session)){
    // A cross-site top-level navigation can omit a SameSite=Strict cookie even
    // when the administrator already has a valid session. An ordinary link
    // from this document creates a fresh same-site navigation. Recheck the
    // existing session server-side; never disclose a diagnostic or bypass auth.
    if(req.method==='GET')return page('<p>Administrator authentication required. If you already signed in, your browser may have withheld the secure session on arrival from an external website.</p><p><a href="/admin/passport-identity">Continue with existing administrator session</a></p><p>If the session is still unavailable, <a href="/admin">sign in to Master Admin</a>, then return in the same browser tab.</p>',401);
    return page('<p>Administrator authentication required. <a href="/admin">Sign in to Master Admin</a>. No repair was performed.</p>',401);
  }
  if(new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')
    return page('<p>Identity recovery is restricted to published production.</p>',403);
  const csrf=csrfFor(session);
  if(req.method==='GET')return page(form('',csrf));
  if(req.method!=='POST')return page('<p>Method not allowed.</p>',405);
  if(!trustedFormOrigin(req))
    return page('<p>Explicit same-origin request required.</p>',403);
  let body;
  try{body=await readBody(req);}catch{return page('<p>Invalid request.</p>',400);}
  if(!validCsrf(body.csrf,csrf))return page('<p>Session form verification failed. Reload this page and try again.</p>'+form('',csrf),403);
  if(typeof body.email!=='string'||body.email.length>254||!validPassportEmail(normalizedEmail(body.email)))
    return page('<p>Enter a valid email address.</p>'+form('',csrf),400);
  const email=normalizedEmail(body.email);
  try{
    if(body.action==='diagnose'){
      const d=await inspectPassportIdentity(email);
      await audit('passport.identity_inspected',d);
      return page(form(email,csrf)+inspectionPanel(d,csrf));
    }
    if(body.action==='repair'){
      if(body.confirmation!=='REPAIR EMAIL INDEX'||typeof body.expectedUserId!=='string'||!/^usr_[a-f0-9]{32}$/.test(body.expectedUserId))
        return page('<p>Explicit identity repair confirmation is required.</p>'+form(email,csrf),403);
      const result=await repairPassportEmailIndex({email,expectedUserId:body.expectedUserId,audit});
      return page('<p role="status">'+(result.ok?'Email index restored and verified. Original user ID and historical records preserved.':'Repair blocked: '+esc(result.status)+'. No existing index was overwritten.')+'</p>'+form(email,csrf)+inspectionPanel(result.inspection,csrf),result.ok?200:409);
    }
    return page('<p>Unknown action.</p>'+form(email,csrf),400);
  }catch{
    console.error('Passport identity recovery could not complete safely');
    return page('<p>Operation could not be verified. If a repair was attempted, inspect again before retrying. No existing user or historical ticket was changed.</p>'+form(email,csrf),503);
  }
}
export const config={path:'/admin/passport-identity'};
