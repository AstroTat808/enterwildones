import {createHash} from 'node:crypto';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies,sameOrigin } from './_security.mjs';
import { adminDirectory } from './_admin-navigation.mjs';
import { blobStore } from './_blob-store.mjs';
import { readArchive } from './admin-request-archive.mjs';
import { LEGACY_STORE } from './_community.mjs';
import { directory,allRecords } from './_passport-health.mjs';
import { buildPeopleDirectory,pagePeople } from './_people-directory.mjs';
import { guestHistoryCSV } from './_people-report.mjs';
import { json } from './_response.mjs';

const PATH='/admin/people',ORIGIN='https://enterwildones.com';
const headers={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const page=(body,status=200)=>new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>People · Wild Ones</title><link rel="stylesheet" href="/assets/css/admin-surface.css"><link rel="stylesheet" href="/assets/css/admin-people.css"></head><body><main>'+body+'</main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
const reply=(body,status=200)=>json(body,status,headers);
const landing=()=>adminDirectory(PATH)+`<header class="people-head"><div><p class="people-kicker">MASTER ADMIN · GUEST MANAGEMENT</p><h1>People</h1><p>Original NOCTURNE applications, verified memberships, Passport identities and realm activity.</p></div><div class="people-links"><a href="/admin/users">User management</a><a href="/admin/community">Migration &amp; archive</a><a href="/admin/passport-health">Passport health</a></div></header>
<section aria-labelledby="peopleTotalsTitle"><h2 id="peopleTotalsTitle">People overview</h2><div id="peopleTotals" class="people-metrics"></div><p id="peopleIntegrity" role="status">Loading verified sources…</p></section>
<section class="intelligence-section" aria-labelledby="intelligenceTitle"><div class="intelligence-heading"><div><h2 id="intelligenceTitle">Guest Intelligence</h2><p>Recorded lifetime value, attendance, earned loyalty and next-realm purchase propensity.</p></div><div class="people-links"><button id="intelligenceLoad" type="button">Load guest intelligence</button><button id="intelligenceExport" type="button" disabled>Export snapshot CSV</button></div></div><p id="intelligenceStatus" role="status" aria-live="polite">Private, on-demand analytics. No campaigns or rewards are issued.</p><div id="intelligenceResults" hidden><div id="intelligenceMetrics" class="people-metrics"></div><div id="intelligenceRosters" class="intelligence-rosters"></div><div class="people-filters"><label>Search guest<input id="intelligenceQuery" type="search" maxlength="200" autocomplete="off"></label><label>Rank by<select id="intelligenceSort"><option value="spending">Recorded spending</option><option value="attendance">Verified attendance</option><option value="loyalty">Earned loyalty</option><option value="propensity">Next-realm propensity</option><option value="founding">Founding membership</option></select></label></div><p id="intelligenceMethod" class="intelligence-note"></p><div id="intelligenceRows"></div><div class="people-pagination"><button id="intelligencePrev" type="button" disabled>Previous</button><span id="intelligencePages" role="status"></span><button id="intelligenceNext" type="button" disabled>Next</button></div></div></section>
<section aria-labelledby="peopleDirectoryTitle"><h2 id="peopleDirectoryTitle">Unified directory</h2><form id="peopleFilter" class="people-filters"><label>Search people<input id="peopleQuery" type="search" autocomplete="off" maxlength="200" placeholder="Name, email, phone or record ID"></label><label>Filter by status<select id="peopleFilterStatus"><option value="all">All records</option><option value="approved">Approved requests</option><option value="pending">Pending requests</option><option value="shortlist">Shortlisted requests</option><option value="declined">Declined requests</option><option value="founding">Founding Wild Ones</option><option value="approved-history">Approved historical membership</option><option value="passport">Passport holders</option><option value="archive-only">Archive only</option><option value="review">Identity review / shared contacts</option></select></label><button type="submit">Search</button></form><p id="peopleStatus" role="status" aria-live="polite">Loading people…</p><div id="peopleRows"></div><div class="people-pagination"><button id="peoplePrevious" type="button" disabled>Previous</button><button id="peopleNext" type="button" disabled>Next</button></div></section>
<script src="/assets/js/admin-people.js" defer></script><script src="/assets/js/guest-intelligence.js" defer></script>`;
export default async req=>{
  if(!['GET','POST'].includes(req.method))return page('<p>Method not allowed.</p>',405);
  if(!verifyAdminSession(parseCookies(req).wildones_admin||''))return req.method==='GET'?page('<h1>People</h1><p>Administrator sign-in required. <a href="/admin">Sign in to Master Admin</a>.</p>',401):reply({error:'Administrator sign-in required.'},401);
  if(new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return req.method==='GET'?page('<p>People is restricted to production.</p>',403):reply({error:'Production required.'},403);
  if(req.method==='GET')return page(landing());
  if(req.headers.get('origin')!==ORIGIN||!sameOrigin(req))return reply({error:'Same-origin request required.'},403);
  if(!/^application\/json\b/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required.'},415);
  const body=await req.json().catch(()=>null);
  const intelligence=['intelligence','intelligence-export'].includes(body?.action);
  if(intelligence&&(!body||Object.keys(body).length!==1))return reply({error:'Invalid intelligence request.'},400);
  const report=body?.action==='report';
  if(report&&(Object.keys(body).some(k=>!['action','key'].includes(k))||typeof body.key!=='string'||body.key.length>250||!/^(passport|request):.+$/.test(body.key)))return reply({error:'Invalid report request.'},400);
  const timeline=body?.action==='timeline';
  if(timeline&&(Object.keys(body).some(k=>!['action','key','offset','snapshot'].includes(k))||typeof body.key!=='string'||body.key.length>250||! /^(passport|request):.+$/.test(body.key)||!Number.isSafeInteger(body.offset??0)||(body.offset??0)<0||(body.offset>0&&!/^[a-f0-9]{64}$/.test(body.snapshot||''))||body.snapshot!==undefined&&typeof body.snapshot!=='string'))return reply({error:'Invalid timeline request.'},400);
  if(!timeline&&!report&&!intelligence&&(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['query','filter','offset'].includes(k))||
     (body.query!==undefined&&(typeof body.query!=='string'||body.query.length>200))))return reply({error:'Invalid directory request.'},400);
  try{
    const [people,archive,claims]=await Promise.all([directory({includeLegacy:true,includeActivity:timeline||report||intelligence}),readArchive(blobStore('wildones-historical-requests')),allRecords(LEGACY_STORE,'source/')]);
    if(!archive)return reply({error:'Historical archive unavailable. No partial totals are shown.'},503);
    const model=buildPeopleDirectory(people,archive,claims);
    if(intelligence){
      const {loadGuestIntelligence}=await import('./_guest-intelligence-source.mjs');
      const result=await loadGuestIntelligence(model,people.activity);
      if(body.action==='intelligence-export'){
        const {intelligenceCSV}=await import('./_guest-intelligence.mjs');
        const csv=intelligenceCSV(result);
        if(Buffer.byteLength(csv)>4*1024*1024)return reply({error:'Snapshot is too large for a single export.'},413);
        return new Response(csv,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="wild-ones-guest-intelligence.csv"'}});
      }
      if(Buffer.byteLength(JSON.stringify(result))>2*1024*1024)return reply({error:'Analysis exceeds the private response limit.'},413);
      return reply(result);
    }
    if(timeline||report){
      const entry=model.rows.find(row=>row.key===body.key);
      if(!entry)return reply({error:'People entry not found. Refresh the directory.'},404);
      const {loadPeopleTimeline}=await import('./_people-timeline-source.mjs');
      const result=await loadPeopleTimeline(entry,people.activity);
      if(report){
        const csv=guestHistoryCSV(entry,result);
        if(Buffer.byteLength(csv)>4*1024*1024)return reply({error:'History is too large for a single export. Review activity in the directory.'},413);
        return new Response(csv,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="wild-ones-guest-history.csv"'}});
      }
      const offset=body.offset??0;
      const snapshot=createHash('sha256').update(JSON.stringify(result)).digest('hex');
      if(offset>0&&body.snapshot!==snapshot)return reply({error:'Activity changed while paging. Reload the timeline to see the latest records.'},409);
      if(offset>result.events.length)return reply({error:'Invalid timeline page.'},400);
      return reply({...result,snapshot,events:result.events.slice(offset,offset+50),total:result.events.length,offset,nextOffset:offset+50<result.events.length?offset+50:null});
    }
    try{return reply(pagePeople(model,body));}catch{return reply({error:'Invalid directory filter or page.'},400);}
  }catch{return reply({error:'People records could not be verified. Retry; no incomplete counts are shown.'},503);}
};
export const config={path:'/admin/people'};

