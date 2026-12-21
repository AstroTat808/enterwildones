import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {permalink,CANONICAL} from './_release-target.mjs';
import {confirmation} from './_release-grant-policy.mjs';
import {runtimeIdentity} from './_release-grant.mjs';
import {collectReleasePreflight,authorizePreparedRelease} from './_release-preflight.mjs';
const headers={'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PATH='/admin/release-handoff';
const page=(content,status=200,active=false)=>new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Release Handoff | Enter Wild Ones</title><style>'+adminDirectoryStyles+'body{background:#100d08;color:#fffaf0;font:16px/1.6 system-ui;max-width:760px;margin:auto;padding:32px}h1{font:38px Georgia,serif}code,input{overflow-wrap:anywhere}input{display:block;box-sizing:border-box;width:100%;color:#fff;background:#211b12;border:1px solid #c9aa68;padding:12px;margin:8px 0}button{background:#d9ad5b;color:#151006;font:inherit;font-weight:600;padding:12px 18px;border:0}a{color:#d9ad5b}</style></head><body><main>'+(active?adminDirectory(PATH):'')+'<h1>Release Handoff</h1>'+content+'</main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
export default async req=>{
  const url=new URL(req.url),cookie=parseCookies(req).wildones_admin||'';
  if(!verifyAdminSession(cookie))return page('<p>Master Admin sign-in required. <a href="/admin">Sign in</a>.</p>',401);
  if(!['GET','POST'].includes(req.method))return page('<p>Method not allowed.</p>',405);
  // The live canonical page is an authenticated, non-mutating explanation.
  // Only the exact unpublished candidate origin may prepare a grant.
  if(url.origin===CANONICAL&&globalThis.Netlify?.context?.deploy?.context==='production'){
    if(req.method!=='GET')return page('<p>Grant preparation is never available on the live site.</p>',403);
    return page('<p>Release handoff requires an independently certified, unpublished production deployment. The current live site cannot prepare or publish a candidate grant.</p><p><a href="/admin/deployments">Open Deployment Center</a> to verify the current deploy, publishing lock and candidate certification.</p>',200,true);
  }
  const i=runtimeIdentity();
  if(!i||i.published!==false||url.origin!==permalink(i.deployId))return page('<p>Use the verified unpublished production deployment permalink. Sales and publishing are untouched.</p>',403);
  if(!verifyAdminSession(cookie,{maxAgeSeconds:900}))return page('<p>Fresh Master Admin session required. <a href="/admin">Sign in on this exact deploy</a>.</p>',401);
  if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site'))return page('<p>Same-origin confirmation required.</p>',403);
  try{
    if(req.method==='POST'){
      const raw=await req.text();
      if(raw.length>512||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return page('<p>Invalid confirmation.</p>',400);
      const data=new URLSearchParams(raw);
      if([...data.keys()].length!==1||data.get('confirmation')!==confirmation(i))return page('<p>Exact owner confirmation required.</p>',400);
      const grant=await authorizePreparedRelease(data.get('confirmation'));
      return page('<h2>Candidate grant prepared</h2><p>Publication has not occurred. Grant expires if not activated by '+esc(grant.publishBy)+' UTC. Verify the live deployment is still locked and open before any separately authorized exact forward publish.</p><p>Original sales authorization, watch, campaign and event admission permissions are unchanged.</p>');
    }
    const p=await collectReleasePreflight();
    return page('<h2>Read-only checks passed</h2><p>Live incumbent: <code>'+esc(p.prior.deployId)+'</code></p><p>Candidate: <code>'+esc(i.deployId)+'</code> · <code>'+esc(i.sha)+'</code></p><p>This prepares a time-limited exact candidate grant, not a publish. It retains the original first-order deferral, deadline, sales scope and revocation anchor. It grants no campaign or event-admission permission.</p><p>Before proceeding, operator must independently verify that no migration or in-flight checkout incompatibility exists and have exclusive control of production publishing.</p><form method="post"><label for="confirmation">Type <code>'+esc(confirmation(i))+'</code></label><input id="confirmation" name="confirmation" required autocomplete="off"><button>Prepare exact release grant</button></form>');
  }catch(e){const code=/^[A-Z0-9_]{3,100}$/.test(e?.message||'')?e.message:'PREFLIGHT_EVIDENCE_UNAVAILABLE';return page('<p>Blocked: <strong>'+esc(code)+'</strong></p><p>No publication or sales change was requested. Resolve the missing proof and repeat the read-only check.</p>',409);}
};
export const config={path:'/admin/release-handoff'};

