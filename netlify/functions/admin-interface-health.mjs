import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { adminDirectory, adminDirectoryStyles, ADMIN_GROUPS } from './_admin-navigation.mjs';
import { PUBLISHED_BUILD_SHA } from './_published-build.mjs';
import { readAdminInterfaceEvidence, readLogoIntegrityEvidence } from './_admin-interface-evidence.mjs';
import { json } from './_response.mjs';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { PUBLIC_LOGOS,WALLET_LOGOS,inspectPng } from '../../site/assets/js/logo-integrity.js';
const PATH='/admin/interface-health';
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
function page(body,status=200,active=false){
 return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Admin Interface Health · Enter Wild Ones</title><style>'+adminDirectoryStyles+`
.health-hero{margin:32px 0 20px}.health-label{font-size:11px;text-transform:uppercase;letter-spacing:.17em;color:#e3c38b;font-weight:700}
.health-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px;margin:20px 0}
.health-metric{padding:18px;border:1px solid #514533;border-radius:12px;background:#181510;min-width:0}
.health-metric span{display:block;font-size:12px;color:#cdbda5}.health-metric strong{display:block;font:34px/1.15 Georgia,serif;margin:8px 0}
.health-evidence{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;align-items:start}.health-evidence a{display:inline-flex;align-items:center;min-height:44px}
.health-state{display:inline-flex;align-items:center;border:1px solid #695b47;padding:5px 10px;border-radius:999px;font-weight:650;font-size:12px;line-height:1.4;max-width:100%;white-space:normal;background:#211a11;color:#e9c98e}
.health-state[data-state=passed],.health-state[data-state=reachable]{color:#baf1ce;background:#12251a;border-color:#3b6146}
.health-state[data-state=failed]{color:#ffc1b3;background:#381f1b;border-color:#84493e}
.health-state[data-state=pending]{color:#f2d39a}.health-table{width:100%;min-width:560px}.health-table td:first-child{max-width:320px}.health-route{display:block;color:#b4a48b;font-size:12px}
.health-list{padding-left:1.25rem}.health-list li{margin:10px 0;overflow-wrap:anywhere}
.health-filters{display:flex;align-items:end;flex-wrap:wrap;gap:12px;margin:16px 0}.health-filters label{display:grid;gap:6px;min-width:0}
#health-progress{width:100%;height:10px;accent-color:#e8c78b}
@media(max-width:560px){.health-evidence{grid-template-columns:minmax(0,1fr)}.health-filters label{flex:1 1 100%}.health-table{min-width:0}.health-table thead{display:none}.health-table tbody,.health-table tr,.health-table td{display:block}.health-table tr{padding:12px;border-bottom:1px solid #514533}.health-table td{padding:4px 0;border:0}.health-table td:first-child{max-width:none}}
</style></head><body><main>`+body+'</main>'+(active?'<script type="module" src="/assets/js/admin-interface-health.js"></script>':'')+'</body></html>',{status,headers});
}
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Allowlisted read-only checks. No checkout, email, refunds, downloads, or POST requests.
const READ_APIS=[
 ['Admin session','/api/admin/auth'], ['Applications','/api/admin/applications?eventId=aureva-2026'],
 ['Overview','/api/admin/overview'], ['Guest operations','/api/admin/operations?eventId=aureva-2026'],
 ['Package report','/api/admin/package-report?eventId=aureva-2026'], ['Email health','/api/admin/email-health?eventId=aureva-2026'],
 ['Launch readiness','/api/admin/readiness?eventId=aureva-2026']
];
function row(label,path,kind,check=true){
 const url=esc(path),name=kind==='page'?'<a href="'+url+'">'+esc(label)+'</a>':esc(label);
 return '<tr data-health-row data-kind="'+kind+'"'+(check?' data-health-path="'+url+'"':'')+'><td><strong>'+name+'</strong><span class="health-route">'+url+'</span></td><td><span class="health-state" data-state="unverified">'+(check?'Not checked':'CI / staff verification')+'</span></td><td data-health-detail>'+(check?'Awaiting read-only scan.':'No live mutation or staff login attempted.')+'</td></tr>';
}
export async function readWalletLogoIntegrity(read=readFile){
 return Promise.all(WALLET_LOGOS.map(async asset=>{
  try{
   const bytes=await read(new URL('./wallet-assets/'+asset.name,import.meta.url));
   const parsed=inspectPng(bytes,asset);
   const size=(asset.width*4+1)*asset.height;
   const decoded=inflateSync(Buffer.concat(parsed.idat),{maxOutputLength:size});
   if(decoded.length!==size)throw Error('Unexpected PNG scanline size.');
   for(let row=0;row<asset.height;row++)if(decoded[row*(asset.width*4+1)]>4)throw Error('Invalid PNG scanline filter.');
   return {name:asset.name,state:'passed',detail:asset.width+' × '+asset.height+' PNG verified.'};
  }catch(error){return {name:asset.name,state:'failed',detail:error.code==='ENOENT'?'Included Wallet asset missing.':String(error.message).slice(0,180)};}
 }));
}
export default async req=>{
 if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<h1>Master Admin sign-in required</h1><p><a href="/admin">Sign in</a></p>',401);
 if(req.method!=='GET')return page('<h1>Method not allowed</h1>',405);
 const url=new URL(req.url);
 if(url.origin!=='https://enterwildones.com'||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<h1>Published production required</h1>',403);
 if(url.searchParams.get('format')==='release')return json(await readAdminInterfaceEvidence({sha:PUBLISHED_BUILD_SHA,production:true}));
 if(url.searchParams.get('format')==='logo-release')return json(await readLogoIntegrityEvidence({sha:PUBLISHED_BUILD_SHA,production:true}));
 if(url.searchParams.get('format')==='wallet-logos')return json({assets:await readWalletLogoIntegrity()});
 const routes=ADMIN_GROUPS.flatMap(([,entries])=>entries).filter(([path])=>path!=='/');
 const rows=routes.map(([path,label])=>row(label.replaceAll('&amp;','&'),path,'page')).join('')+READ_APIS.map(([label,path])=>row(label,path,'api')).join('')+[
 ['Community cohort','/api/admin/passport-cohort'],['Legacy migration','/api/admin/legacy-migration'],['Community launch','/api/admin/community-launch'],['Archive requests','/api/admin/request-archive'],['Invite creation','/api/admin/create-invites'],['Gate staff verification','/api/check-in'],['Bar staff verification','/api/bar']
 ].map(([label,path])=>row(label,path,'protected',false)).join('')+PUBLIC_LOGOS.map(logo=>row(logo.label,logo.path,'logo')).join('')+row('Apple Wallet logo and icon bundle','/admin/interface-health?format=wallet-logos','wallet-logo');
 return page(adminDirectory(PATH)+`
<header class="health-hero"><p class="health-label">Master Admin · Quality assurance</p><h1>Interface Health</h1><p>Verify administrative destinations, read-only API reachability, brand asset integrity, and browser certification for the exact published release.</p></header>
<div class="health-metrics" aria-label="Live scan totals"><div class="health-metric"><span>Reachable</span><strong id="health-ok">—</strong></div><div class="health-metric"><span>Issues found</span><strong id="health-failed">—</strong></div><div class="health-metric"><span>Not verified</span><strong id="health-pending">—</strong></div><div class="health-metric"><span>Browser QA</span><strong id="health-browser">—</strong></div></div>
<p><a href="/admin/platform-evidence">Release certificates, weighted health score and historical scan evidence</a> · <a href="/admin/safe-fixes">Fix All Safe Issues (preview)</a></p>
<section aria-labelledby="release-heading"><div class="health-evidence"><div><h2 id="release-heading">Exact-build certification</h2><p>Deployed commit: <code id="health-sha">${esc(PUBLISHED_BUILD_SHA||'Unverified')}</code></p><p id="health-release-status" role="status">Checking release evidence…</p></div><button id="health-refresh-release" type="button">Refresh certification</button></div><p><a id="health-job" hidden rel="noopener noreferrer" target="_blank">Open exact-build QA job &amp; screenshots</a></p><ul id="health-findings" class="health-list"></ul><p>Buttons, links, scripts, authentication boundaries, layout spacing, mobile overflow and selected non-mutating interactions are checked against synthetic records. Visual screenshots and detailed failures are attached to the GitHub job. A passing result is not proof that every business action works with real guests.</p></section>
<section aria-labelledby="logo-evidence-heading"><div class="health-evidence"><div><h2 id="logo-evidence-heading">Daily logo integrity</h2><p id="health-logo-status" role="status">Checking latest exact-production logo scan…</p><p id="health-logo-time"></p><p><a id="health-logo-job" hidden rel="noopener noreferrer" target="_blank">Open logo integrity job and report</a></p></div><button id="health-refresh-logo" type="button">Refresh logo evidence</button></div><ul id="health-logo-findings" class="health-list"></ul><p>The daily automated job verifies the approved artwork manifest, public image responses and source Wallet package. Failed checks block release certification; stale or unavailable results never count as a pass.</p></section><section aria-labelledby="live-heading"><h2 id="live-heading">Live reachability scan</h2><p>Only approved GET destinations are contacted, with bounded concurrency and timeouts. Guest response bodies are not displayed or stored. Logo checks validate the actual public artwork dimensions, decoding, PNG checksums, and transparent edge clearance. Wallet asset checks read the packaged PNGs only. Production writes, payments, emails and staff logins are never tested by this dashboard.</p><div class="actions"><button type="button" id="health-run">Run read-only scan</button><button type="button" id="health-retry" disabled>Retry failed checks</button></div><progress id="health-progress" value="0" max="1" aria-label="Scan progress"></progress><p id="health-status" role="status" aria-live="polite">Ready to scan.</p><div class="health-filters"><label>Search routes<input id="health-filter" type="search" placeholder="e.g. Passport or logo" autocomplete="off"></label><label>Show<select id="health-view"><option value="all">All checks</option><option value="failed">Issues only</option><option value="unverified">Not verified</option></select></label></div><div class="table"><table class="health-table"><thead><tr><th scope="col">Destination</th><th scope="col">Status</th><th scope="col">Observation</th></tr></thead><tbody>${rows}</tbody></table></div></section>`,200,true);
};
export const config={path:'/admin/interface-health'};
