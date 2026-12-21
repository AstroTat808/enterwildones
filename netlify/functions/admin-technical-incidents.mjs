import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {ORIGIN} from './_platform-evidence-policy.mjs';
import {listTechnicalIncidents} from './_technical-incidents.mjs';
const PATH='/admin/technical-incidents';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeLink=(url,label)=>/^https:\/\/github\.com\/AstroTat808\/enterwildones\/actions\/runs\/\d+\/job\/\d+$/.test(url||'')?`<a href="${esc(url)}" rel="noopener noreferrer">${esc(label)}</a>`:esc(label);
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline' 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const page=(body,status=200)=>new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Technical incidents · Enter Wild Ones</title><style>${adminDirectoryStyles}\n.incident-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:1rem}.incident-grid article{padding:1rem;border:1px solid #65533d;border-radius:12px;overflow-wrap:anywhere}.observations{padding-inline-start:1.4rem}</style></head><body><main>${body}</main></body></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'},status});
const cards=records=>records.map(r=>`<article><h2>${esc(r.component)}</h2><p><strong>${esc(r.severity)} · ${esc(r.state)}</strong> · ${esc(r.realm)}</p><p>${esc(r.symptom)}</p><p>Probable cause: ${esc(r.probableCause)} · confidence: ${esc(r.confidence)} · confirmed: ${r.confirmedCause?'yes':'no'}</p><p>Customer impact: ${r.criticalImpact?'verified critical':'not verified as critical; customer telemetry may be unknown'}</p><p>Detected: ${esc(r.detectedAt)}<br>Last seen: ${esc(r.lastDetectedAt)}<br>SHA: <code>${esc(r.sha||'Unknown')}</code></p><p>${r.occurrenceCount} distinct observations · ${r.buildCount} builds · recurrence: ${r.recurrence?'yes':'not observed'}</p><p>Assignee: unassigned · resolution / MTTR: unknown</p><p>${esc(r.remediation)}</p><details><summary>Append-only evidence history</summary><ol class="observations">${r.history.map(h=>`<li>${esc(h.detectedAt)} · ${safeLink(h.evidenceUrl,h.symptom)} · ${esc(h.sha||'Unknown')} · ${esc(h.checksum)}</li>`).join('')}</ol></details></article>`).join('');
export function technicalIncidentHandler({read=listTechnicalIncidents}={}){
 return async req=>{
  if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<h1>Master Admin sign-in required</h1><p><a href="/admin">Sign in</a></p>',401);
  const url=new URL(req.url);
  if(url.origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<h1>Published production required</h1>',403);
  if(req.method!=='GET')return page('<h1>Protected incident actions unavailable</h1><p>Individually verified actor identity and scoped authority are required. No mutation performed.</p>',405);
  const head=adminDirectory(PATH)+'<h1>Technical incidents</h1><p>Read-only technical evidence; separate from the <a href="/admin/incidents">legal/safety incident register</a>. A failed CI job is not proof of a customer outage.</p><p>Assignment, acknowledgement and resolution are blocked until individually verified authority is supported. No automated remediation or sales changes.</p>';
  try{
   const pageNo=Number(url.searchParams.get('page')||1),data=await read({page:pageNo});
   if(url.searchParams.get('format')==='json')return Response.json(data,{headers:{...headers,'Content-Disposition':'attachment; filename="wildones-technical-incidents.json"'}});
   return page(head+`<p>${esc(data.coverage)}</p><p>${data.total} recorded incident groups; ${data.observationCount} distinct observations. Empty evidence is not proof of zero incidents. <a href="${PATH}?page=${pageNo}&amp;format=json">Download page (JSON)</a></p><section class="incident-grid" aria-label="Technical incident records">${cards(data.records)}</section><p>${pageNo>1?`<a href="${PATH}?page=${pageNo-1}">Previous</a> · `:''}Page ${pageNo}${pageNo*data.size<data.total?` · <a href="${PATH}?page=${pageNo+1}">Next</a>`:''}</p>`);
  }catch{return page(head+'<p role="alert">Technical incident history is unavailable or incomplete. State unknown.</p>',503);}
 };
}
export default technicalIncidentHandler();
export const config={path:'/admin/technical-incidents'};
