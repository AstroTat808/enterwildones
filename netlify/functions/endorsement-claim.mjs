import { accountAllowed,accountSecurityEnabled,credentialState,loginHistory } from './_password-store.mjs';
import { env } from './_env.mjs';
import { rewardsEnabled,getEndorsement,claimEndorsement } from './_cycle-rewards.mjs';
import { readEndorsementToken } from './_endorsement-token.mjs';
import { currentMembership,importIdentity,inspectIdentity } from './_community.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,normalizedPhone } from './_stores.mjs';
import { findUserByEmail,createPassportSession,passportCookie } from './_passport-auth.mjs';
import { getEvent } from './_events.mjs';
const ORIGIN='https://enterwildones.com';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(body,status=200){return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Claim Wild Ones endorsement</title><link rel="stylesheet" href="/assets/css/transactional-hero.css"></head><body class="tx-generated-page"><main class="tx-generated-shell"><section class="tx-generated-card"><h1>Claim your Wild Ones endorsement</h1>'+body+'</section></main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':"default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});}
const unavailable=()=>page('<p>This invitation is not available. If you have already claimed it, <a href="/passport">sign in to your Passport</a>.</p>',409);
export default async req=>{
  if(!rewardsEnabled()||new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return unavailable();
  if(!['GET','POST'].includes(req.method))return page('<p>Method not allowed.</p>',405);
  try{
    let token,form;
    if(req.method==='GET')token=new URL(req.url).searchParams.get('token');
    else{
      const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
      if(origin!==ORIGIN&&!(site==='same-origin'&&(origin===null||origin==='null')))return page('<p>Origin not allowed.</p>',403);
      form=await req.formData();token=String(form.get('token')||'');
    }
    const id=readEndorsementToken(token,env('WILDONES_PASSPORT_SESSION_SECRET'));if(!id)return unavailable();
    const grant=await getEndorsement(id),event=getEvent(grant?.event_id);
    if(!grant||grant.state!=='issued'||Date.parse(grant.expires_at)<=Date.now()||!event?.ticketSalesOpen||Date.now()>=Date.parse(event.startsAt))return unavailable();
    const sponsor=await blobStore(STORES.users).get(grant.sponsor_id,{type:'json'}),member=await currentMembership(sponsor);
    if(!sponsor||sponsor.status!=='active'||!member.complete||member.cycleId!==grant.cycle_id)return unavailable();
    if(req.method==='GET')return page('<p>You have been endorsed for '+esc(event.name)+'. Claiming access does not purchase or reserve a ticket.</p><form method="post" action="/endorsement/claim"><input type="hidden" name="token" value="'+esc(token)+'"><p><label>Full name <input name="fullName" required maxlength="120" autocomplete="name"></label></p><p><label>Preferred name <input name="preferredName" maxlength="120" autocomplete="nickname"></label></p><p><label>Mobile number <input name="phone" type="tel" required maxlength="40" autocomplete="tel"></label></p><p><label><input type="checkbox" name="age" required> I am at least '+esc(event.minimumAge||21)+' years old and understand photo ID may be required.</label></p><p><label><input type="checkbox" name="conduct" required> I agree to respect personal boundaries, follow staff directions and comply with event rules.</label></p><p><label><input type="checkbox" name="privacy" required> I acknowledge that my contact information is used for event administration, access decisions, safety and event communications. Marketing is optional.</label></p><p><label><input type="checkbox" name="selection" required> I understand endorsement does not guarantee admission, and normal ticket, waiver and capacity rules apply.</label></p><button type="submit">Claim access and open Passport</button></form>');
    if(!['age','conduct','privacy','selection'].every(k=>form.get(k)==='on'))return page('<p>Accept all required acknowledgements before continuing.</p>',400);
    const fullName=String(form.get('fullName')||'').trim(),preferredName=String(form.get('preferredName')||'').trim(),phone=normalizedPhone(form.get('phone'));
    if(!fullName||fullName.length>120||preferredName.length>120||phone.length!==10)return page('<p>Valid contact information is required. Return to your invitation and try again.</p>',400);
    const user=await claimEndorsement(id,grant.sponsor_id,async row=>{
      const i=await inspectIdentity({email:row.guest_email,phone,fullName});if(i.error)throw Error('Identity conflict.');
      if(i.user&&(i.user.source!=='endorsement'||i.user.endorsementId!==id))throw Error('Existing identity requires review.');
      const u=await importIdentity({email:row.guest_email,phone,fullName,preferredName},{source:'endorsement',endorsementId:id});
      if(u.source!=='endorsement'||u.endorsementId!==id)throw Error('Existing identity requires review.');
      return u;
    },'endorsement-v1');
    if(!await accountAllowed(user))return unavailable();
    const security=accountSecurityEnabled()?await credentialState(user.userId):{version:0};
    await loginHistory(user.userId,'endorsement_login','success');
    const session=createPassportSession(user,{amr:'endorsement',credentialVersion:security.version});
    return new Response(null,{status:303,headers:{Location:'/passport','Set-Cookie':passportCookie(session),'Cache-Control':'no-store'}});
  }catch{return unavailable();}
};
export const config={path:'/endorsement/claim'};
