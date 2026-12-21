import { adminDirectory,adminDirectoryStyles } from './_admin-navigation.mjs';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { HISTORY_TYPES,listLaunchHistory,readLaunchHistoryRecord,historyDigest } from './_launch-history.mjs';
import { salesAuthorization,runtimeEvent } from './_sales-control.mjs';
import { getEvent } from './_events.mjs';
import { verifiedLaunchReport } from './_final-launch-report.mjs';
const PATH='/admin/launch-history',ORIGIN='https://enterwildones.com';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const labels={commissioning_certificate:'Commissioning certificate',sales_open_requested:'Sales opening requested',sales_open_verified:'Sales authorization verified',sales_close_requested:'Sales closure requested',sales_close_verified:'Sales closure verified',sandbox_prepared:'Sandbox reconciliation prepared',sandbox_verified:'Sandbox reconciliation verified',used_rehearsal_classified:'Used rehearsal classified',purchase_deferral_approved:'Owner-approved purchase deferral',purchase_deferral_verified:'First real order verified',purchase_deferral_blocked:'First real order verification blocked',sales_exception_approved:'Owner-approved sales-only exception'};
function page(content,status=200){
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Launch History | Enter Wild Ones</title><style>body{margin:0;background:#100d08;color:#fffaf0;font:15px/1.6 system-ui}main{max-width:1100px;margin:auto;padding:24px}a{color:#e8c78b}h1{font:40px Georgia,serif}h2{font:26px Georgia,serif}section,article,form{border:1px solid #69563b;padding:18px;margin:16px 0;border-radius:10px}summary{cursor:pointer;min-height:44px}label{display:block;margin-bottom:8px}select,button{font:inherit;min-height:44px;padding:6px 12px;max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 monospace;color:#e4dac8}code{overflow-wrap:anywhere}small{color:#bcb2a0}.go{color:#a9e3b9}.blocked{color:#ffc28e}a:focus-visible,button:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid #fff;outline-offset:3px}'+adminDirectoryStyles+'</style></head><body><main>'+adminDirectory(PATH)+'<h1>Launch History</h1><p><a href="/admin/launch">Return to Launch Control</a></p>'+content+'</main></body></html>',{status,headers});
}
// Presentation only. Never change persisted decisions, their digests, or authorization.
function certificateDisplay(details) {
  const alreadyOpen = details.decision==='NO-GO' && details.salesOpen===true &&
    details.release?.ready===true && Array.isArray(details.reasons) &&
    details.reasons.length===1 && details.reasons[0]==='Sales are already open.';
  if(alreadyOpen)return '<p class="go"><strong>SALES ALREADY OPEN</strong> · Repeat-opening check; no new opening authorization was issued. Original NO-GO remains in the verified record.</p>';
  return '<p class="'+(details.decision==='GO'?'go':'blocked')+'"><strong>'+esc(details.decision)+(details.salesScope==='sales-only'?' — SALES ONLY; EVENT ADMISSION NOT CERTIFIED':'')+'</strong> · Evidence at time of certification, not current sales permission.</p>';
}
const href=(type,page,format='')=>PATH+'?'+new URLSearchParams({...(type?{type}:{}),page:String(page),...(format?{format}:{})}).toString();
export default async req=>{
  if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<p>Master Admin authentication required.</p>',401);
  if(req.method!=='GET')return page('<p>Read-only history.</p>',405);
  const url=new URL(req.url);
  if(globalThis.Netlify?.context?.deploy?.context!=='production'||url.origin!==ORIGIN)return page('<p>Launch history is restricted to published production.</p>',403);
  const type=url.searchParams.get('type')||'',number=Number(url.searchParams.get('page')||1);
  try{
    if(url.searchParams.get('format')==='final'){
      const a=await salesAuthorization();
      if(a?.open!==true)return page('<p>Final launch report is not available until sales are verified open.</p>',409);
      const event=getEvent('aureva-2026');
      if(!event||(await runtimeEvent(event)).ticketSalesOpen!==true)return page('<p>Runtime sales are not verified open. No final report is issued.</p>',409);
      const [certificate,requested,verified]=await Promise.all([
        readLaunchHistoryRecord('commissioning_certificate',a.certificateId),
        readLaunchHistoryRecord('sales_open_requested',a.operationId),
        readLaunchHistoryRecord('sales_open_verified',a.operationId)
      ]);
      // Re-read the live authorization before exporting to detect an intervening closure/reopen.
      const latest=await salesAuthorization();
      if(latest?.operationId!==a.operationId||latest?.open!==true||(await runtimeEvent(event)).ticketSalesOpen!==true)return page('<p>Sales state changed. Refresh before exporting.</p>',409);
      const report=verifiedLaunchReport({authorization:latest,certificate,requested,verified,runtimeOpen:true});
      return Response.json({...report,reportDigest:historyDigest(report)},{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="aureva-final-launch-certificate.json"'}});
    }
    const [history,authorization]=await Promise.all([listLaunchHistory({type,page:number}),salesAuthorization()]);
    if(url.searchParams.get('format')==='json')return Response.json(history,{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="aureva-launch-history-page-'+number+'.json"'}});
    const options=['<option value="">All activity</option>',...HISTORY_TYPES.map(t=>'<option value="'+esc(t)+'"'+(t===type?' selected':'')+'>'+esc(labels[t])+'</option>')].join('');
    const rows=history.records.map(r=>'<article><h2>'+esc(labels[r.type])+'</h2><p><small>'+esc(r.createdAt)+' · '+esc(r.buildSha||'Build not recorded')+'</small></p>'+(r.type==='commissioning_certificate'?certificateDisplay(r.details):'')+'<details><summary>View verified record and digest</summary><p>Record '+esc(r.id)+'</p><code>'+esc(r.digest)+'</code><pre>'+esc(JSON.stringify(r.details,null,2))+'</pre></details></article>').join('');
    const pagination='<p>'+ (history.page>1?'<a href="'+esc(href(type,history.page-1))+'">Previous page</a> · ':'')+'Page '+history.page+' of '+history.pages+(history.page<history.pages?' · <a href="'+esc(href(type,history.page+1))+'">Next page</a>':'')+'</p>';
    return page('<p>Permanent, append-only application evidence for AUREVA. Requested actions are distinct from verified outcomes. A GO certificate never opens sales by itself. The integrity digest is checked on every read; independent retention locking depends on the configured archive policy.</p><section><h2>Recorded authorization</h2><p>'+esc(authorization?.open===true?'Open authorization recorded; runtime gates still apply.':'No open authorization recorded for the active production build.')+'</p><small>'+esc(authorization?.updatedAt||'No authorization timestamp')+'</small>'+(authorization?.open===true?'<p><a href="/admin/launch-history?format=final">Download verified final launch report (JSON)</a> — available only while the exact runtime authorization is open.</p>':'')+'</section><form method="get" action="'+PATH+'"><label for="historyType">Filter history</label><select id="historyType" name="type">'+options+'</select> <button type="submit">Apply filter</button></form><p>'+history.total+' verified records · <a href="'+esc(href(type,number,'json'))+'">Download this page (JSON)</a></p>'+pagination+(rows||'<p>No records have been created by this launch-history version yet.</p>')+pagination);
  }catch{return page('<p class="blocked">History could not be verified or loaded. No records were changed.</p>',503);}
};
export const config={path:'/admin/launch-history'};
