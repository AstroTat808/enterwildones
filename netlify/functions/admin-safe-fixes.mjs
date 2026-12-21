import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {ORIGIN} from './_platform-evidence-policy.mjs';
import {listEvidence} from './_platform-evidence.mjs';
import {blobStore} from './_blob-store.mjs';
import {dryRunSafeFix} from './_safe-fix-service.mjs';
const PATH='/admin/safe-fixes';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const page=(body,status=200)=>new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Safe fixes · Enter Wild Ones</title><style>${adminDirectoryStyles}</style></head><body><main>${body}</main></body></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'},status});
async function preview(){
 const {records}=await listEvidence({kind:'scan',size:1});if(!records.length)return null;
 return dryRunSafeFix({scan:records[0],store:blobStore('wildones-derived-admin-index-v1')});
}
export function safeFixHandler({readPreview=preview}={}){
 return async req=>{
  if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<h1>Master Admin sign-in required</h1><p><a href="/admin">Sign in</a></p>',401);
  const url=new URL(req.url);
  if(url.origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<h1>Published production required</h1>',403);
  if(req.method!=='GET')return page('<h1>Safe-fix execution unavailable</h1><p>Individually verified authority and separately reviewed execution are required.</p>',405);
  const head=adminDirectory(PATH)+'<h1>Fix All Safe Issues</h1><p>Preview-only. The current allowlist covers rebuilding the derived Admin scan summary from a verified historical scan. It cannot repair service outages, underlying source evidence or CI failures.</p><p>No payment, guest, sales, secret, CI, settings or provider actions are permitted. Confirmation and rollback remain disabled until verified individual Master Admin identity and CSRF support are available.</p><p><a href="/admin/safe-fixes?view=preview">Preview reversible change</a> · <a href="/admin/interface-health">Return to Interface Health</a></p>';
  if(url.searchParams.get('view')!=='preview')return page(head);
  try{
   const plan=await readPreview();
   if(!plan)return page(head+'<p>Requires a verified stored scan. No eligible change identified.</p>');
   return page(head+`<section><h2>Dry-run result</h2><p>${plan.changes?'Derived summary differs':'No change needed'} · source scan digest <code>${esc(plan.sourceDigest)}</code></p><p>Historical snapshot only; no current release or readiness decision is asserted here.</p><h3>Before</h3><pre>${esc(JSON.stringify(plan.before,null,2))}</pre><h3>After</h3><pre>${esc(JSON.stringify(plan.after,null,2))}</pre><p>Plan digest: <code>${esc(plan.planDigest)}</code></p><p>Execution unavailable. Any future authorized confirmation must re-read the source and revision, reauthenticate and verify CSRF, append an audit record and rescan.</p></section>`);
  }catch{return page(head+'<p role="alert">Preview unavailable. No source or derived record was changed.</p>',503);}
 };
}
export default safeFixHandler();
export const config={path:'/admin/safe-fixes'};
