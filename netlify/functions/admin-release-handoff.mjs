import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {permalink,CANONICAL} from './_release-target.mjs';
import {confirmation,digest} from './_release-grant-policy.mjs';
import {runtimeIdentity} from './_release-grant.mjs';
import * as operations from './_release-preflight.mjs';
const headers={'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self' https://app.netlify.com; frame-ancestors 'none'; base-uri 'none'"};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PATH='/admin/release-handoff';
const page=(content,status=200,active=false)=>new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Release Handoff | Enter Wild Ones</title><style>'+adminDirectoryStyles+'body{background:#100d08;color:#fffaf0;font:16px/1.6 system-ui;max-width:760px;margin:auto;padding:32px}h1{font:38px Georgia,serif}code,input{overflow-wrap:anywhere}input{display:block;box-sizing:border-box;width:100%;color:#fff;background:#211b12;border:1px solid #c9aa68;padding:12px;margin:8px 0}button{background:#d9ad5b;color:#151006;font:inherit;font-weight:600;padding:12px 18px;border:0}a{color:#d9ad5b}</style></head><body><main>'+(active?adminDirectory(PATH):'')+'<h1>Release Handoff</h1>'+content+'</main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
function preparedPage(grant,i,cookie){
  if(grant?.candidate?.deployId!==i.deployId||grant.candidate.sha!==i.sha||
    !(Date.parse(grant.publishBy)>Date.now())||!verifyAdminSession(cookie,{maxAgeSeconds:900}))
    return page('<p>Recheck the candidate and session.</p>',409);
      return page('<h2>Candidate grant prepared</h2><p>Verified deployment <code>'+esc(i.deployId)+'</code>. The grant expires at '+esc(grant.publishBy)+'.</p>'+
        '<form method="post"><button id="dc-netlify-review" data-until="'+esc(grant.publishBy)+'" name="review"  value="'+esc(digest(grant))+'">Recheck and open in Netlify</button></form><script type="module" src="/assets/js/admin-deployments.js"></script>'+
        '<p>Publication has not occurred. Use an authorized owner session to confirm this exact deployment separately. Keep automatic publishing locked. Do not publish after expiry or if the live release or sales status changes.</p>');
}
export function handoffHandler({identify=runtimeIdentity,service=operations}={}){
 return async req=>{
  const url=new URL(req.url),cookie=parseCookies(req).wildones_admin||'';
  if(!verifyAdminSession(cookie))return page('<p>Master Admin sign-in required. <a href="/admin">Sign in</a>.</p>',401);
  if(!['GET','POST'].includes(req.method))return page('<p>Method not allowed.</p>',405);
  // The live canonical page is an authenticated, non-mutating explanation.
  // Only the exact unpublished candidate origin may prepare a grant.
  if(url.origin===CANONICAL&&globalThis.Netlify?.context?.deploy?.context==='production'){
    if(req.method!=='GET')return page('<p>Grant preparation is never available on the live site.</p>',403);
    return page('<p>Release handoff requires an independently certified, unpublished production deployment. The current live site cannot prepare or publish a candidate grant.</p><p><a href="/admin/deployments">Open Deployment Center</a> to verify the current deploy, publishing lock and candidate certification.</p>',200,true);
  }
  const i=identify();
  if(!i||i.published!==false||url.origin!==permalink(i.deployId))return page('<p>Use the verified unpublished production deployment permalink. Sales and publishing are untouched.</p>',403);
  if(!verifyAdminSession(cookie,{maxAgeSeconds:900}))return page('<p>Fresh Master Admin session required. <a href="/admin">Sign in on this exact deploy</a>.</p>',401);
  if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site'))return page('<p>Same-origin confirmation required.</p>',403);
  try{
    if(req.method==='POST'){
      const raw=await req.text();
      if(raw.length>512||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return page('<p>Invalid confirmation.</p>',400);
      const data=new URLSearchParams(raw);
      if([...data.keys()].length===1&&data.has('review')){
        const ref=data.get('review');
        if(!/^[a-f0-9]{64}$/.test(ref)||req.headers.get('sec-fetch-site')!=='same-origin')return page('<p>Invalid review request.</p>',403);
        const candidate=await service.reviewPreparedDeployment(ref);
        if(!candidate||candidate.deployId!==i.deployId||candidate.sha!==i.sha||candidate.published!==false||
           !/^[a-f0-9]{24}$/.test(candidate.deployId)||!verifyAdminSession(cookie,{maxAgeSeconds:900}))
          return page('<p>The session or candidate changed. Repeat review.</p>',409);
        return new Response(null,{status:303,headers:{...headers,Location:'https://app.netlify.com/projects/enterwildones/deploys/'+candidate.deployId}});
      }
      if([...data.keys()].length!==1||data.get('confirmation')!==confirmation(i))return page('<p>Exact owner confirmation required.</p>',400);
      const grant=await service.authorizePreparedRelease(data.get('confirmation'));
      return preparedPage(grant,i,cookie);
    }
    const p=await service.collectReleasePreflight();
    const grant=await service.preparedForReview(p);
    if(grant)return preparedPage(grant,i,cookie);
    return page('<h2>Read-only checks passed</h2><p>Live incumbent: <code>'+esc(p.prior.deployId)+'</code></p><p>Candidate: <code>'+esc(i.deployId)+'</code> · <code>'+esc(i.sha)+'</code></p><p>This prepares a time-limited exact candidate grant, not a publish. It retains the original first-order deferral, deadline, sales scope and revocation anchor. It grants no campaign or event-admission permission.</p><p>Before proceeding, operator must independently verify that no migration or in-flight checkout incompatibility exists and have exclusive control of production publishing.</p><form method="post"><label for="confirmation">Type <code>'+esc(confirmation(i))+'</code></label><input id="confirmation" name="confirmation" required autocomplete="off"><button>Prepare exact release grant</button></form>');
  }catch(e){const code=/^[A-Z0-9_]{3,100}$/.test(e?.message||'')?e.message:'PREFLIGHT_EVIDENCE_UNAVAILABLE';return page('<p>Blocked: <strong>'+esc(code)+'</strong></p><p>No publication or sales change was requested. Resolve the missing proof and repeat the read-only check.</p>',409);}
 };
}
export default handoffHandler();
export const config={path:'/admin/release-handoff'};

