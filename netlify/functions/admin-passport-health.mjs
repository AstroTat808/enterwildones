import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {scanHealth,campaignReport,allRecords,HEALTH_STORE} from './_passport-health.mjs';
import {TRANSACTIONAL_SENDER} from './_email-sender.mjs';
import {env} from './_env.mjs';
const PATH='/admin/passport-health',ORIGIN='https://enterwildones.com';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(body,status=200){return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Passport Health · Enter Wild Ones</title><style>body{margin:0;background:#100d08;color:#fffaf0;font:16px/1.5 system-ui}main{max-width:1150px;margin:auto;padding:24px}a{color:#e8c78b}section{border:1px solid #69563b;border-radius:12px;padding:18px;margin:20px 0}h1,h2{line-height:1.2}.score{font-size:clamp(2rem,9vw,4rem);font-weight:bold}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:12px}.metric{border:1px solid #69563b;border-radius:8px;padding:12px}.metric strong{display:block;font-size:1.6rem}progress{width:100%;accent-color:#e8c78b}.table{overflow:auto}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:8px;border-bottom:1px solid #69563b;overflow-wrap:anywhere}.hint{color:#e8c78b}'+adminDirectoryStyles+'</style></head><body><main>'+adminDirectory(PATH)+'<h1>Passport Health</h1>'+body+'</main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});}
const table=(headers,rows)=>'<div class="table"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const metric=(label,value)=>'<div class="metric"><strong>'+esc(value)+'</strong>'+esc(label)+'</div>';
export default async req=>{
 if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return page('<p>Administrator sign-in required. <a href="/admin">Sign in to Master Admin</a> or <a href="'+PATH+'">continue with existing session</a>.</p>',401);
 if(req.method!=='GET')return page('<p>Method not allowed.</p>',405);
 if(new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<p>Published production only.</p>',403);
 try{
  const [health,campaign,history]=await Promise.all([scanHealth(),campaignReport(),allRecords(HEALTH_STORE,'daily/').catch(()=>null)]);
  if(new URL(req.url).searchParams.get('format')==='json')return Response.json({health,campaign,history:history?.map(x=>x.row)||null},{headers:{'Cache-Control':'no-store, private','X-Robots-Tag':'noindex'}});
  const score=health.score,trend=(history||[]).map(x=>x.row).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,30);
  const categories=Object.entries(health.categories).map(([k,v])=>[k,v.weight,v.complete?v.checked:'Unavailable',v.complete?v.affected:'Unavailable']);
  const issues=health.issues.slice(0,200);
  const scope='<p>'+esc(health.scope)+'</p><p>Scan time: '+esc(health.at)+' UTC. Critical issues independently block release.</p>';
  return page('<section><div class="score">'+esc(score===null?'Unverified':score+'/100')+'</div>'+
   (score===null?'Some sources could not be verified.': '<progress aria-label="Health score" max="100" value="'+score+'"></progress>')+scope+
   '<div class="grid">'+metric('Critical findings',health.critical)+metric('Passport records',health.sources.users.count??'Unknown')+
   metric('Historical requests',health.sources.archive.count??'Unknown')+'</div>'+table(['Category','Weight','Records checked','Affected'],categories)+'</section>'+
   '<section><h2>Source reconciliation</h2>'+table(['Source','Status','Records'],Object.entries(health.sources).map(([k,v])=>[k,v.complete?'Read':'Unverified',v.count??'Unknown']))+'<a href="?format=json">View complete reconciliation JSON</a></section>'+
   '<section><h2>Diagnostics</h2>'+table(['Category','Record ID','Finding'],issues.map(x=>[x.category,x.id,x.reason]))+
   '<p>Showing '+issues.length+' of '+health.issues.length+' findings. <a href="/admin/passport-identity">Protected identity repair</a> · <a href="/admin/community#directory">Passport directory and verified grouping</a> · <a href="/admin/account-security">Account security</a></p></section>'+
   '<section><h2>Activation Campaign Control Center</h2><p>Sender: '+esc(TRANSACTIONAL_SENDER)+' · '+(env('WILDONES_EMAIL_FROM')===TRANSACTIONAL_SENDER?'Configured':'Align production sender configuration before certification')+'</p><p>'+esc(campaign.authorized?'Authorized': 'Paused or uncertified')+' · Pilot '+(campaign.ready?'verified':'pending')+'</p>'+
   '<div class="grid">'+metric('Linked recipients',campaign.total)+metric('Provider accepted',campaign.accepted)+metric('Delivered',campaign.delivered)+metric('Activated',campaign.activated)+Object.entries(campaign.counts).map(([k,v])=>metric(k.replaceAll('_',' '),v)).join('')+'</div>'+
   '<p><a href="/admin/community#cohort">Manage authorization, pause and eligible retries</a> · <a href="/admin/email">Provider delivery history</a></p>'+
   table(['Passport ID','State','Attempts','Latest tracked event'],campaign.rows.map(r=>[r.id,r.state,r.attempts,r.latest||'—']))+'</section>'+
   '<section><h2>Daily score history (UTC)</h2>'+(history===null?'<p>History unavailable.</p>':trend.length?table(['Recorded','Score','Critical findings'],trend.map(x=>[x.at,x.score??'Unverified',x.critical])):'<p>No scheduled scans recorded yet.</p>')+'</section>');
 }catch{return page('<p>Health data unavailable. No incomplete result is presented as healthy.</p><p><a href="'+PATH+'">Refresh</a></p>');}
};
export const config={path:'/admin/passport-health'};
