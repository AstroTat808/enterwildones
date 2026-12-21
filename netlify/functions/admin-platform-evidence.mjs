import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { adminDirectory,adminDirectoryStyles } from './_admin-navigation.mjs';
import { runtimeIdentity,scanEvidence,listEvidence } from './_platform-evidence.mjs';
import { ORIGIN,VERSION } from './_platform-evidence-policy.mjs';
const PATH='/admin/platform-evidence';
const headers={'Cache-Control':'no-store, private, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const page=(body,status=200)=>new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Platform evidence · Enter Wild Ones</title><style>'+adminDirectoryStyles+'\n.health-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px}.health-grid>article{border:1px solid #514533;border-radius:12px;padding:16px}.state{font-weight:700}.state[data-state=passed]{color:#baf1ce}.state[data-state=failed]{color:#ffc1b3}td{border-bottom:1px solid #514533}@media print{.actions,form{display:none}}</style></head><body><main>'+body+'</main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
const data=(value,status=200,download=false)=>Response.json(value,{status,headers:{...headers,...(download?{'Content-Disposition':'attachment; filename="wildones-release-evidence.json"'}:{})}});
const link=(url,name)=>/^https:\/\/github\.com\/AstroTat808\/enterwildones\/actions\/runs\/\d+(\/job\/\d+)?$/.test(url||'')?`<a href="${esc(url)}" rel="noopener noreferrer">${esc(name)}</a>`:esc(name);
function releaseHtml(r){return `<section><h2>Technical release certification</h2><p><strong>${esc(r.decision)}</strong> · SHA <code>${esc(r.sha||'Unknown')}</code></p><p>Published URL: ${esc(r.url)} · Deployment: ${esc(r.deployId||'Unknown')} · Verified identity: ${esc(r.verifiedAt||'Unknown')} · Evidence as of ${esc(r.checkedAt)}</p><p>Separate from operational and admission readiness. A technical GO does not authorize sales, admission or finance changes.</p><div class="table"><table><thead><tr><th>Check</th><th>Result</th><th>Applicability / source</th></tr></thead><tbody>${r.rows.map(x=>`<tr><td>${link(x.url,x.name)}</td><td class="state" data-state="${esc(x.status)}">${esc(x.status.replaceAll('_',' '))}</td><td>${esc(x.reason||x.workflow||'Exact SHA')}</td></tr>`).join('')}</tbody></table></div></section>`;}
function healthHtml(h){return `<section><h2>Platform readiness score</h2><p><strong>${h.score===null?'Unknown':esc(h.score)+' / 100'}</strong> · ${esc(h.color.toUpperCase())} · ${esc(h.decision)} · Coverage ${esc(h.coverage)}% · supported score range ${esc(h.lower)}–${esc(h.upper)}</p><p>${esc(h.version)} · No missing evidence is treated as zero or renormalized. Synthetic CI coverage is not live operational evidence.</p><div class="health-grid">${h.components.map(c=>`<article><h3>${esc(c.name)} · ${c.weight}%</h3><p>Known weight ${esc(c.knownWeight.toFixed(2))} / ${c.weight}</p><details><summary>Probe weights and evidence</summary>${c.probes.map(p=>`<p>${esc(p.id)} (${esc(p.weight.toFixed(2))}%): <strong>${esc(p.status)} (${esc(p.evidenceState)})</strong><br><small>${esc(p.at||'No verified sample')} · ${esc(p.maxAgeMs===null?'Exact SHA':p.maxAgeMs/60000+' min freshness')} · ${link(p.source,p.source||'No source')}</small></p>`).join('')}</details></article>`).join('')}</div></section>`;}
export default async(req,context)=>{
 if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<h1>Master Admin sign-in required</h1><p><a href="/admin">Sign in</a></p>',401);
 if(req.method!=='GET')return page('<h1>Read-only evidence</h1>',405);
 const url=new URL(req.url);
 if(url.origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<h1>Published production required</h1>',403);
 const nav=adminDirectory(PATH),head='<h1>Platform evidence</h1><p>Release certificates, health score, and historical Admin Interface Health evidence. Read-only; no sales or operational approvals.</p><div class="actions"><a href="'+PATH+'?view=current">Verify current release</a><a href="'+PATH+'?view=history">Release history</a><a href="'+PATH+'?view=scans">Scan history</a><a href="'+PATH+'?view=alerts">Dry-run alerts</a><a href="/admin/interface-health">Interface Health</a></div>';
 const view=url.searchParams.get('view')||'';
 if(!view)return page(nav+head+'<section><h2>Evidence scope</h2><p>Release and synthetic browser evidence only. Operational probes without fresh verified sources remain unknown. Certificate history is application create-only, not digitally signed or independently retention-locked.</p></section>');
 try{
  if(view==='current'){
   const local=runtimeIdentity(context?.deploy?context:globalThis.Netlify?.context),scan=await scanEvidence({local});
   if(url.searchParams.get('format')==='json')return data(scan,200,true);
   return page(nav+head+`<p><a href="${PATH}?view=current&amp;format=json">Download current evidence (JSON)</a></p>`+releaseHtml(scan.release)+healthHtml(scan.health));
  }
  const kinds={history:'certificate',scans:'scan',alerts:'alert'};if(!Object.hasOwn(kinds,view))return page(nav+head+'<p>Unknown evidence view.</p>',400);
  const number=Number(url.searchParams.get('page')||1);
  const listing=await listEvidence({kind:kinds[view],page:number});
  if(url.searchParams.get('format')==='json')return data(listing,200,true);
  const urlFor=p=>`${PATH}?view=${view}&amp;page=${p}`;
  return page(nav+head+`<p>${listing.total} verified stored records · <a href="${urlFor(number)}&amp;format=json">Download this page (JSON)</a></p><p>Historical evidence is not proof of current readiness. Check the exact current deployment above.</p>`+listing.records.map(r=>`<section><h2>${esc(r.kind)} · ${esc(r.release?.decision||r.delivery||'')}</h2><p>${esc(r.createdAt||r.checkedAt||r.detectedAt)} · ${esc(r.sha)}</p><p>Integrity digest: <code>${esc(r.digest)}</code></p><details><summary>View immutable evidence</summary><pre>${esc(JSON.stringify(r,null,2))}</pre></details></section>`).join('')+`<p>${number>1?`<a href="${urlFor(number-1)}">Previous</a> · `:''}Page ${number}${number*listing.size<listing.total?` · <a href="${urlFor(number+1)}">Next</a>`:''}</p>`);
 }catch{return page(nav+head+'<p role="alert">Evidence could not be verified. No current certification or score is asserted.</p>',503);}
};
export const config={path:'/admin/platform-evidence'};
