import {maintenanceActive,MAINTENANCE_UNTIL} from './_maintenance-release.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
import {identity,validSha,validDeploy,CANONICAL} from './_release-target.mjs';
import {rawEnv} from './_env.mjs';
import {deploymentCenter,releaseQueue} from './_deployment-center.mjs';
const PATH='/admin/deployments';
const headers={'Cache-Control':'no-store, private, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
function page(content,status=200,active=false){
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Deployment Center · Enter Wild Ones</title><style>'+adminDirectoryStyles+`
.dc-header{display:flex;align-items:end;justify-content:space-between;gap:20px;flex-wrap:wrap;margin:30px 0 20px}.dc-header h1{margin:0 0 8px}.dc-header p{margin:0;color:#c9bbab}
.dc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:14px}.dc-metric{padding:18px;border:1px solid #514533;border-radius:13px;background:#16130f}
.dc-metric span{font-size:12px;color:#cdbda5;display:block}.dc-metric strong{display:block;font:clamp(22px,3vw,30px)/1.2 Georgia,serif;margin:10px 0}.dc-metric small{color:#c4b9aa;display:block;overflow-wrap:anywhere}
.dc-good{color:#a9e3b9!important}.dc-bad{color:#ffb6a2!important}.dc-warn{color:#f2d39a!important}.dc-muted{color:#c4b9aa}.dc-progress{width:100%;height:9px;accent-color:#dfbc7e}.dc-table{width:100%;min-width:560px}
.dc-table td,.dc-table th{border-bottom:1px solid #514533}.dc-list{padding-left:1.25rem}.dc-list li{margin:8px 0}.dc-sub{margin-top:0;color:#cdbda5}.dc-state{font-size:.85rem;font-weight:650}
.dc-empty{color:#c4b9aa}.dc-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.dc-two section{margin:0}.dc-code{font-family:ui-monospace,monospace;font-size:.9rem}
.dc-pr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.dc-pr a{min-height:44px;display:inline-flex;align-items:center}
@media(max-width:720px){.dc-two{grid-template-columns:1fr}}
@media(max-width:560px){.dc-table{min-width:0}.dc-table thead{display:none}.dc-table tr,.dc-table tbody,.dc-table td{display:block}.dc-table tr{padding:12px;border-bottom:1px solid #514533}.dc-table td{padding:4px 0;border:0}.dc-header button{width:100%}.dc-grid{grid-template-columns:minmax(0,1fr)}}

.dc-readiness{margin-block:22px;padding:clamp(16px,3vw,28px);border:1px solid #665336;border-radius:16px;background:linear-gradient(125deg,#211b12,#121210 60%);overflow-wrap:anywhere}
.dc-readiness h2,.dc-readiness h3{margin:0 0 8px}.dc-overline{margin:0 0 10px;letter-spacing:.14em;text-transform:uppercase;font-size:12px;color:#e3c287}
.dc-readiness-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.dc-number{font:26px Georgia,serif;color:#f6dda9}
.dc-rail{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;margin:14px 0}.dc-rail span{height:8px;background:#665f56;border-radius:3px}
.dc-rail .verified{background:#8ccfa8}.dc-rail .blocked{background:#ef997d}.dc-rail .pending{background:#e4bd74}
.dc-line{display:flex;align-items:start;justify-content:space-between;gap:10px;border-top:1px solid #423729;padding:14px 0}
.dc-line p{line-height:1.5;font-size:14px;margin:5px 0 0;color:#d1c5b4}.dc-tag{flex:none;font-weight:650;font-size:12px;border:1px solid currentColor;padding:4px 9px;border-radius:16px}
.dc-readiness summary{cursor:pointer;min-height:44px;line-height:1.5;padding:10px 0;color:#ead1a5}.dc-readiness li{line-height:1.55}
.dc-evidence{border-left:3px solid #bc985d;padding:6px 14px;margin:14px 0;line-height:1.5}
.dc-evidence a{display:inline-flex;align-items:center;min-height:44px}
#dc-candidate-link[hidden]{display:none!important}
@media(max-width:420px){.dc-line{flex-direction:column-reverse;gap:6px}.dc-readiness{padding:14px}.dc-tag{font-size:12px}}

.dc-plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;margin-block:16px}
.dc-plan div{padding:14px 16px;border:1px solid #5e4b32;border-radius:12px;background:#211c14}
.dc-plan span{display:block;color:#dbb978;text-transform:uppercase;font-size:12px;letter-spacing:.13em;margin-bottom:6px}
.dc-queue-row{border-top:1px solid #514533;padding-block:9px;overflow-wrap:anywhere}
.dc-queue-row summary{cursor:pointer;min-height:48px;padding:10px 0;color:#f8eacf}
.dc-queue-row small{display:block;font-size:13px;line-height:1.6;color:#cdbda5}
.dc-queue-row progress{max-width:160px;vertical-align:middle;margin-right:10px}
.dc-queue-row a{display:inline-flex;align-items:center;min-height:44px}
#dc-order{color:#d8be93;font-size:14px}
</style></head><body><main>`+(active?adminDirectory(PATH):'')+content+'</main>'+(active?'<script type="module" src="/assets/js/admin-deployments.js"></script>':'')+'</body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
export function deploymentCenterHandler({read=deploymentCenter,queue=releaseQueue}={}){
  return async req=>{
    if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<h1>Master Admin sign-in required</h1><p><a href="/admin">Sign in</a></p>',401);
    if(req.method!=='GET')return page('<h1>Read-only deployment monitoring</h1>',405);
    const url=new URL(req.url),context=globalThis.Netlify?.context;
    if(url.origin!==CANONICAL||context?.deploy?.context!=='production'||context?.deploy?.published===false)return page('<h1>Published production required</h1>',403);
    if(url.searchParams.get('format')==='queue'){
      if(context.deploy.published!==true)return page('<h1>Published production required</h1>',403);
      try{return Response.json(await queue(undefined,{token:rawEnv('WILDONES_NETLIFY_RELEASE_READ_TOKEN'),runtime:identity(context,PUBLISHED_BUILD_SHA)}),{headers});}
      catch{return Response.json({error:'Release queue unavailable.'},{status:503,headers});}
    }
    if(url.searchParams.get('format')==='json'){
      try{
        const runtime=identity(context,PUBLISHED_BUILD_SHA)||(validSha(PUBLISHED_BUILD_SHA)?{sha:PUBLISHED_BUILD_SHA,deployId:validDeploy(context?.deploy?.id)?context.deploy.id:null,published:null}:null);
        const data=await read({reviewedTree:rawEnv('RELEASE_164_REVIEWED_TREE'),token:rawEnv('WILDONES_NETLIFY_RELEASE_READ_TOKEN'),runtime});
        return Response.json(data,{headers});
      }catch{return Response.json({error:'Deployment evidence is unavailable.'},{status:503,headers});}
    }
    return page(`
<header class="dc-header"><div><h1>Deployment Center</h1><p>Release health, exact-build certification and production history.</p></div><button id="dc-refresh" type="button">Refresh evidence</button></header>
<section class="dc-readiness" aria-labelledby="dc-maintenance-title"><h2 id="dc-maintenance-title">Maintenance Release Mode</h2><p>${maintenanceActive()?'Time-limited maintenance window configured through '+MAINTENANCE_UNTIL+' (UTC).':'Inactive; normal protected release checks apply.'}</p><p>Use Launch Control to deliberately close sales. Candidate builds require public sales to be verified closed before and after building. Keep Netlify auto-publication locked. Review exact deploy certification before manually publishing. Reopen only with a fresh authorized production launch report.</p><div class="actions"><a href="/admin/launch">Open protected sales controls</a><a href="https://app.netlify.com/projects/enterwildones/deploys" target="_blank" rel="noopener noreferrer">Verify Netlify publication lock</a></div></section>
<p id="dc-status" role="status" aria-live="polite" class="dc-muted">Waiting for current observations. No publication is authorized by this view.</p>
<div class="dc-grid"><article class="dc-metric"><span>AUREVA ticket sales</span><strong id="dc-sales">Unverified</strong><small>Canonical runtime</small></article>
<article class="dc-metric"><span>Published deployment</span><strong id="dc-serving">Unverified</strong><small id="dc-serving-sha">Provider identity pending</small></article>
<article class="dc-metric"><span>Auto-publish protection</span><strong id="dc-lock">Unverified</strong><small>Incumbent lock</small></article>
<article class="dc-metric"><span>Live release certification</span><strong id="dc-certified">Unverified</strong><small>Exact SHA evidence</small></article></div>
<section class="dc-readiness" aria-labelledby="dc-check-title">
<p class="dc-overline">Release security</p>
<div class="dc-readiness-head"><h2 id="dc-check-title">Deployment readiness</h2><strong class="dc-number" id="dc-count">Unverified</strong></div>
<div class="dc-rail" id="dc-rail" aria-hidden="true"></div>
<p id="dc-totals" class="dc-sub" role="status">Waiting for evidence</p>
<div id="dc-unresolved"></div>
<details id="dc-complete" hidden><summary id="dc-complete-title">Verified checks</summary><div id="dc-verified"></div></details>
<div class="dc-evidence" id="dc-native"></div>
<h3>Protected handoff</h3><p class="dc-sub">Confirm these steps separately on the exact candidate. They are outside the progress count.</p>
<ol id="dc-protected" class="dc-list"><li>Protected review required.</li></ol>
</section>
<section><h2>Production release decision</h2><p class="dc-sub">All planned production releases must pass this center and the protected exact-candidate handoff. No dashboard observation grants publication permission.</p><div class="dc-grid"><article class="dc-metric"><span>Release decision</span><strong id="dc-decision">HOLD</strong><small id="dc-decision-detail">Evidence not loaded</small></article><article class="dc-metric"><span>Sales interruption risk</span><strong id="dc-risk">Unverified</strong><small id="dc-attempt">No production attempt evidence</small></article></div><ul id="dc-risk-findings" class="dc-list"><li>Evidence not loaded.</li></ul></section>
<section><h2>Publication readiness</h2><p class="dc-sub">A deployment can be technically ready without permission to replace live production.</p><ul class="dc-list" id="dc-blockers"><li>Evidence not loaded.</li></ul><div class="actions"><a href="/admin/release-handoff">Release handoff instructions</a><a id="dc-candidate-link" hidden target="_blank" rel="noopener noreferrer">Open exact candidate handoff</a><a href="/admin/launch-history">Launch authorization history</a></div></section>
<section aria-labelledby="dc-queue-title">
<p class="dc-overline">Release order</p><h2 id="dc-queue-title">Release queue</h2>
<div class="dc-plan"><div><span>01 · Deployment protection</span><strong id="dc-first">Verify #164 first</strong></div>
<div><span>02 · Master Platform Release</span><strong id="dc-combined">Combined release pending</strong></div></div>
<p class="dc-sub">Source PRs are integrated together. Their sequence shows dependency order only. Each progress bar covers the four core PR workflows and additional tracked runs. Production certification is separate.</p>
<h3>Protected release sequence</h3><p class="dc-sub">Automatic dependency review. Live history requires independently matched and attested production evidence; ancestry is not feature-level certification. This sequence cannot merge or publish.</p><div id="dc-sequence"></div><p id="dc-order" role="status">Loading all open pull requests…</p><div id="dc-prs"></div><div id="dc-pr-checks"></div></section>
<div class="dc-two"><section><h2>Live release checks</h2><p id="dc-live-sha" class="dc-code">SHA not verified.</p><progress class="dc-progress" id="dc-live-progress" value="0" max="1" aria-label="Live release check progress"></progress><p id="dc-live-count" class="dc-sub">No evidence.</p><div id="dc-live-checks"></div></section>
<section><h2>Current main candidate</h2><p id="dc-main-sha" class="dc-code">SHA not verified.</p><progress class="dc-progress" id="dc-main-progress" value="0" max="1" aria-label="Candidate release check progress"></progress><p id="dc-main-count" class="dc-sub">No candidate evidence.</p><div id="dc-main-checks"></div></section></div>

<section><h2>Production deployment history</h2><p class="dc-sub">Most recent 20 provider deployments for main. A ready build is not necessarily published.</p><div class="table"><table class="dc-table"><thead><tr><th scope="col">Deployment</th><th scope="col">Build</th><th scope="col">State</th><th scope="col">Created (HST)</th><th scope="col">Published (HST)</th></tr></thead><tbody id="dc-history"><tr><td colspan="5">History not verified.</td></tr></tbody></table></div></section>
`,200,true);
  };
}
export default deploymentCenterHandler();
export const config={path:'/admin/deployments'};

