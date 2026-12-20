import {createHash} from 'node:crypto';
import {adminDirectory,adminDirectoryStyles} from './_admin-navigation.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies} from './_security.mjs';
import {catalog,editable} from './_settings-catalog.mjs';
import {snapshot,commit} from './_settings-runtime.mjs';
import {validate} from './_settings-validation.mjs';
import {rawEnv} from './_env.mjs';
const path='/admin/settings',origin='https://enterwildones.com';
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reply=(content,status=200,html=false)=>new Response(content,{status,headers:{
  'Content-Type':(html?'text/html':'text/plain')+'; charset=utf-8','Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'"
}});
function page({values,revision,history},commissioned) {
  const groups=new Map(), counts={configured:0,missing:0,review:0,optional:0};
  for(const {group,key,description,type,optional} of catalog.values()){
    const stored=Object.hasOwn(values,key), present=!!rawEnv(key).trim();
    const status=type==='legacy'?'review':stored||present?'configured':optional?'optional':'missing';
    counts[status]++;
    const value=commissioned&&editable(key)?esc(values[key]??rawEnv(key)):'';
    const label=stored?'Admin override':present?'Netlify':optional?'Optional · unset':'Missing';
    const input=commissioned&&editable(key)?`<div><textarea rows="${type==='notes'?4:1}" aria-label="${key}" data-key="${key}" maxlength="2000">${value}</textarea>
      ${stored?'<label><input type="checkbox"> Reset to Netlify or unset</label>':''}</div>`:'';
    groups.set(group,(groups.get(group)||'')+`<article data-status="${status}"><div><b>${key}</b><p>${esc(description)}</p>
      <small>${status==='review'?'Review · ':''}${label}</small></div>${input}</article>`);
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Environment &amp; Settings · Wild Ones</title><style>${adminDirectoryStyles}
  *{box-sizing:border-box}body{background:#0e1016;color:#f4f1ea;font:16px/1.45 system-ui;margin:auto;padding:1rem;max-width:1060px}
  h1{font:clamp(2rem,5vw,3.3rem) Georgia;margin:.6em 0}a,small{color:#ebce97}p{color:#bcc2ce;margin:.3em 0}
  summary{min-height:44px;font-size:1.15rem;cursor:pointer;padding:.9rem 0}details{border-top:1px solid #393d48}
  article{display:grid;grid-template-columns:1.2fr 1fr;gap:1rem;background:#191d27;margin-bottom:.6rem;padding:1rem;border-radius:.65rem;overflow-wrap:anywhere}
  [hidden]{display:none}b{font:600 .88rem monospace}textarea,input,select,button{font:inherit;padding:.6rem;border-radius:.4rem;border:1px solid #585f71;background:#10131a;color:inherit;max-width:100%;min-height:44px}
  textarea{width:100%;resize:vertical}button{cursor:pointer;color:#17120c;background:#ebce97;font-weight:600}
  footer{position:sticky;bottom:0;padding:.8rem 0;background:#0e1016}output{display:block;color:#ebce97}
  [data-status=missing] small{color:#ffaba2} [data-status=configured] small{color:#96dfc2}
  @media(max-width:680px){article{grid-template-columns:minmax(0,1fr)}}
  </style>${adminDirectory(path)}<main data-revision="${revision}"><h1>Environment &amp; Settings</h1>
  <p>${commissioned?'Revision '+revision:'Read only'} · ${counts.configured} configured · ${counts.missing} missing · ${counts.optional} optional unset · ${counts.review} for review</p>
  <p>Presence does not confirm connectivity. <a href="/admin/launch">Launch checks</a> · <a href="/admin/email">Email health</a></p>
  <p>${commissioned?'Prices use cents. Tiered pricing takes precedence. AUREVA’s certified terms are enforced. Use a verified sender. Reset removes an override.':'Runtime changes are locked pending commissioning. This catalog reports presence only. It cannot change sales, email delivery or event terms.'}</p>
  <p><input id="search" type="search" placeholder="Search settings" aria-label="Search settings"> <select aria-label="Status" id="filter">
  <option value="">All settings</option>${Object.keys(counts).map(k=>'<option>'+k+'</option>').join('')}</select></p>
  ${[...groups].map(([g,rows])=>'<details class="group" '+(g==='Platform'?'open':'')+'><summary>'+g+'</summary>'+rows+'</details>').join('')}
  <details><summary>Recent changes</summary>${history.map(h=>'<p>'+esc(h.at+' · session '+h.actor+' · '+h.fields.join(', '))+'</p>').join('')||(commissioned?'No changes yet.':'History unavailable until commissioning.')}</details>
  ${commissioned?'<footer><button id="save">Review changes</button> <output role="status"></output></footer>':''}</main>
  <script src="/assets/js/admin-settings.js" defer></script></html>`;
}
// The route is bound at module load. Request parameters cannot enable writes.
export const settingsHandler=({commissioned=false}={})=>async req=>{
  const session=parseCookies(req).wildones_admin||'';
  if(!verifyAdminSession(session))return reply('Master Admin sign-in required',401);
  if(globalThis.Netlify?.context?.deploy?.context!=='production'||new URL(req.url).origin!==origin)return reply('Production only',403);
  try{
    if(req.method==='GET'){
      const state=commissioned?await snapshot():{values:{},history:[],revision:0};
      return reply(page(state,commissioned),200,true);
    }
    if(req.method!=='POST')return reply('Method not allowed',405);
    if(!commissioned||!verifyAdminSession(session,{maxAgeSeconds:900}))return reply('Changes are locked or fresh sign-in is required.',403);
    if(req.headers.get('origin')!==origin||req.headers.get('content-type')!=='application/json'||req.headers.get('x-settings')!=='reviewed')return reply('Forbidden',403);
    const body=await req.text();
    if(body.length>48000)return reply('Request too large',413);
    let data;
    try{data=JSON.parse(body);}catch{return reply('Invalid request',400);}
    const state=await snapshot();
    const conflict=()=>reply('Settings changed. Reload before saving.',409);
    if(data?.revision!==state.revision)return conflict();
    const next=validate(state.values,data.changes);
    if(typeof next==='string')return reply(next,422);
    const actor=createHash('sha256').update(session).digest('hex').slice(0,12);
    if(!await commit(state,next,Object.keys(data.changes),actor))return conflict();
    return reply('Saved');
  }catch{return reply('Settings unavailable. Reload to verify the current revision.',503);}
};
export default settingsHandler();
export const config={path:'/admin/settings'};
