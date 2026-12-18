import { createHmac,timingSafeEqual } from 'node:crypto';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { adminDirectory,adminDirectoryStyles } from './_admin-navigation.mjs';
import { findUserByEmail } from './_passport-auth.mjs';
import { accountSecurityEnabled,credentialState,accountHistory,adminAccountAction } from './_password-store.mjs';
const ORIGIN='https://enterwildones.com',PATH='/admin/account-security';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(body,status=200){return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Account Security · Wild Ones</title><style>body{margin:0;background:#100d08;color:#fffaf0;font:16px/1.5 system-ui}main{max-width:900px;margin:auto;padding:24px}a{color:#e8c78b}form,section{border:1px solid #69563b;padding:18px;margin:18px 0;border-radius:8px}label{display:block;margin:10px 0}input,select,button,textarea{font:inherit;max-width:100%;box-sizing:border-box;padding:8px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #69563b;text-align:left;overflow-wrap:anywhere}.table{overflow:auto}'+adminDirectoryStyles+'</style></head><body><main>'+adminDirectory(PATH)+'<h1>Passport Account Security</h1>'+body+'</main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff'}});
}
const csrf=s=>createHmac('sha256',s).update('wildones:account-security:v1:'+PATH).digest('hex');
const check=(a,b)=>typeof a==='string'&&/^[a-f0-9]{64}$/.test(a)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
const search=token=>'<form method="post" action="'+PATH+'">'+hidden('csrf',token)+hidden('action','inspect')+'<label>Passport email <input type="email" name="email" required maxlength="254" autocomplete="off"></label><button type="submit">Inspect account</button></form>';
async function detail(user,token){
 const state=await credentialState(user.userId),history=await accountHistory(user.userId);
 return '<section><h2>'+esc(user.fullName||'Wild One')+'</h2><p>Email: '+esc(user.email)+'</p><p>Account: '+esc(user.status)+(state.suspended?' · Security suspended':'')+' · Password: '+(state.passwordSet?'Configured':'Not configured')+' · Session revision: '+state.version+'</p><p>Security actions preserve all paid tickets, attendance, waivers and payment history. They do not refund or cancel admissions. Reset invalidates the password and existing sessions; the guest requests a new verified email link.</p><form method="post" action="'+PATH+'">'+hidden('csrf',token)+hidden('email',user.email)+hidden('userId',user.userId)+hidden('version',state.version)+'<label>Action <select name="action"><option value="revoke_sessions">Revoke all Passport sessions</option><option value="reset_password">Reset password and revoke sessions</option><option value="suspend">Suspend account sign-in and future checkout</option><option value="reinstate">Reinstate security access</option></select></label><label>Reason <textarea name="reason" minlength="8" maxlength="500" required></textarea></label><label>Type AUTHORIZE ACCOUNT ACTION <input name="confirm" pattern="AUTHORIZE ACCOUNT ACTION" required autocomplete="off"></label><button type="submit">Apply security action</button></form><h2>Recent security history (up to 100)</h2><div class="table"><table><thead><tr><th>UTC time</th><th>Action</th><th>Outcome</th><th>Actor</th><th>Reason</th></tr></thead><tbody>'+history.map(r=>'<tr>'+[new Date(r.created_at).toISOString(),r.action,r.outcome,r.actor,r.reason||''].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></section>';
}
export default async req=>{
 const session=parseCookies(req).wildones_admin||'';
 if(!verifyAdminSession(session))return page('<p>Administrator sign-in required. <a href="/admin">Sign in</a> or <a href="'+PATH+'">continue with your existing session</a>.</p>',401);
 if(new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<p>Published production only.</p>',403);
 if(!accountSecurityEnabled())return page('<p>Account security is disabled until schema and release certification are complete.</p>');
 const token=csrf(session);if(req.method==='GET')return page(search(token));
 if(req.method!=='POST')return page('<p>Method not allowed.</p>',405);
 const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
 if(site&&site!=='same-origin'||origin!==ORIGIN&&!(site==='same-origin'&&(origin===null||origin==='null')))return page('<p>Origin denied.</p>',403);
 try{
  const b=Object.fromEntries((await req.formData()).entries());if(!check(b.csrf,token))return page('<p>Session form verification failed.</p>',403);
  if(typeof b.email!=='string'||b.email.length>254)return page(search(token)+'<p>Invalid email.</p>',400);
  const user=await findUserByEmail(b.email);if(!user)return page(search(token)+'<p>No matching verified identity.</p>',404);
  if(b.action==='inspect')return page(search(token)+await detail(user,token));
  if(b.confirm!=='AUTHORIZE ACCOUNT ACTION'||b.userId!==user.userId||!/^\d+$/.test(String(b.version)))return page('<p>Explicit authorization and exact account revision required.</p>',409);
  await adminAccountAction({userId:user.userId,expectedVersion:Number(b.version),action:b.action,reason:b.reason});
  return page('<p role="status">Security action recorded. Paid admission and history were preserved.</p>'+search(token)+await detail(user,token));
 }catch{return page('<p>Action could not be verified. Inspect the account before retrying.</p>'+search(token),409);}
};
export const config={path:'/admin/account-security'};
