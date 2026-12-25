import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { adminDirectory } from './_admin-navigation.mjs';
import { blobStore } from './_blob-store.mjs';
import { env } from './_env.mjs';
import { STORES } from './_stores.mjs';
import { LEGACY_STORE,importEnabled,communityEnabled } from './_community.mjs';
import { legacyVerified } from './_community-policy.mjs';
import { getEvent } from './_events.mjs';
import { runtimeEvent } from './_sales-control.mjs';
import { communitySalesStatus } from './_community-sales-status.mjs';
import { neon } from '@neondatabase/serverless';
import { json } from './_response.mjs';
const ORIGIN='https://enterwildones.com';
const page=(body,status=200)=>new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Community Management · Wild Ones</title><link rel="stylesheet" href="/assets/css/admin-community.css"><link rel="stylesheet" href="/assets/css/admin-surface.css"></head><body><main>'+body+'</main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff'}});
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function authenticated(req){return verifyAdminSession(parseCookies(req).wildones_admin||'');}
async function summary(){
  const store=blobStore(LEGACY_STORE),users=blobStore(STORES.users);
  const {blobs}=await store.list({prefix:'member/'});
  const counts={imported:0,founding:0,approvedNoShow:0,revoked:0,campaignEligible:0,identityExceptions:0};
  for(const {key} of blobs||[]){
    const row=await store.get(key,{type:'json'});if(!row)continue;
    counts.imported++;
    if(row.revokedAt){counts.revoked++;continue;}
    if(!legacyVerified(row)){counts.approvedNoShow++;continue;}
    counts.founding++;
    const user=await users.get(row.userId,{type:'json'});
    if(!user||user.status!=='active'){counts.identityExceptions++;continue;}
    if(row.marketingOptIn===true)counts.campaignEligible++;
  }
  let rewards=null;
  try{
    const sql=neon(env('DATABASE_URL'));
    rewards=await sql`SELECT reward_type,state,count(*)::int AS count,coalesce(sum(amount_cents),0)::int AS total_cents FROM wildones_cycle_rewards GROUP BY reward_type,state ORDER BY reward_type,state`;
  }catch{/* Table may not yet be commissioned. */}
  return {counts,rewards,migrationEnabled:importEnabled(),communityEnabled:communityEnabled(),...await communitySalesStatus(getEvent('aureva-2026'),runtimeEvent),campaignSendingEnabled:false};
}
const requestArchive = `
<section aria-labelledby="requestsTitle">
  <h2 id="requestsTitle">NOCTURNE access requests</h2>
  <p>Private history for all review statuses. Importing creates no Passports, admissions, invitations or marketing subscriptions. Shared contacts stay separate.</p>
  <label>Search by name, email, phone, status or submission ID <input id="historyQuery" type="search" autocomplete="off"></label>
  <div class="actions"><button type="button" id="historyFind">Search history</button>
  <button type="button" id="historyNext" hidden>Next page</button></div>
  <p id="historyCount" role="status"></p>
  <div id="historyRows"></div>
  <details>
    <summary>Import a complete request archive</summary>
    <p>Use Export all requests for Enter Wild Ones in <a href="https://nocturnefestival.com/admin" rel="noreferrer">NOCTURNE Admin</a>. Select the encrypted JSON file within 24 hours. The existing archive cannot be replaced.</p>
    <label>Signed request file <input id="requestFile" type="file" accept=".json,application/json"></label>
    <button type="button" id="requestReview" disabled>Run read-only review</button>
    <p id="requestStatus" role="status"></p>
    <pre id="requestSummary"></pre>
    <label><input type="checkbox" id="requestConfirm" disabled> I reviewed all batches and approve storing the application history only.</label>
    <button type="button" id="requestSave" disabled>Import reviewed requests</button>
  </details>
</section><script src="/assets/js/admin-request-archive.js" defer></script>`;
export default async req=>{
  if(req.method!=='GET')return page('<p>Method not allowed.</p>',405);
  if(!authenticated(req))return page('<h1>Community Management</h1><p>Administrator sign-in required. <a href="/admin">Sign in to Master Admin</a>.</p><p><a href="/admin/community">Continue with existing session</a></p>',401);
  if(new URL(req.url).origin!==ORIGIN||globalThis.Netlify?.context?.deploy?.context!=='production')return page('<p>Community Management is restricted to published production.</p>',403);
  if(new URL(req.url).searchParams.get('format')==='json'){try{return json(await summary());}catch{return json({error:'Community data could not be verified.'},503);}}
  return page(adminDirectory('/admin/community')+'<p class="eyebrow">MASTER ADMIN · COMMUNITY</p><h1>Community Management</h1><p>Founding Wild Ones, legacy migration, Master Cycle rewards and campaign readiness. <a href="/admin/people">Open the unified People directory</a>.</p><section><h2>Community totals</h2><p id="communityStatus" role="status">Loading verified records…</p><dl id="communityCounts"></dl><h3>Master Cycle reward ledger</h3><pre id="rewardCounts"></pre></section>'+requestArchive+'<section><h2>NOCTURNE membership migration</h2><p>Use a signed production export from NOCTURNE’s existing administrator applications endpoint with legacyExport=1. Do not upload the manifest to GitHub or share it by email.</p><label>Signed NOCTURNE JSON export <input id="manifest" type="file" accept=".json,application/json"></label><button id="dryRun" type="button" disabled>Review all records (dry run)</button><p id="migrationStatus" role="status" aria-live="polite"></p><pre id="migrationResult"></pre><label><input id="confirmImport" type="checkbox" disabled> I reviewed the full dry run and authorize importing only eligible records. Exceptions stay unresolved.</label><button id="applyImport" type="button" disabled>Import reviewed eligible guests</button></section><section><h2>Founding Wild One campaign</h2><p id="campaignStatus">Checking launch gates…</p><p>Personalized recipient name, original NOCTURNE recognition, direct purchase access, 2026 Realm IV credit and AUREVA dates. Only verified active founding members with recorded marketing permission are included in the campaign count. Sending is disabled pending final release and campaign authorization.</p><p>Draft: <strong>Welcome back, Founding Wild One.</strong> Sign in to your original Passport email. Your verified NOCTURNE attendance counts toward the first Master Cycle.</p><h3>Protected launch sequence</h3><button id="verifyMigration" type="button" disabled>Verify migrated Passport identities</button><p id="launchStatus" role="status" aria-live="polite"></p><pre id="launchResults"></pre><label>Type AUTHORIZE FOUNDING CAMPAIGN <input id="campaignConfirmation" autocomplete="off" disabled></label><button id="authorizeCampaign" type="button" disabled>Authorize reviewed campaign audience</button><p>No emails are sent by this action. Sales must already be open, inventory commissioned, readiness green and the exact deployed release explicitly certified.</p></section><section id="directory"><h2>Passport directory</h2><p>Search all realms by name, original email, sign-in address or ID. Approval history does not grant admission.</p><label>Find a Passport <input id="passportFind" type="search"></label><label>Realm activity <select id="passportRealm"><option value="">All realms</option></select></label><button id="loadDirectory">Load directory</button><p id="directoryCount" role="status"></p><div id="people"></div><details><summary>Review duplicate Passport records</summary><p>Review both existing identities without moving or deleting any records. Grouping does not transfer admission or account access.</p><label>Primary verified login <input type="email" id="mergePrimary" autocomplete="off"></label><label>Secondary verified login <input type="email" id="mergeSecondary" autocomplete="off"></label><button type="button" id="mergeReview">Preview Merge Accounts</button><pre id="mergeReport" aria-live="polite"></pre></details></section><section id="cohort"><h2>Passport activation</h2><p id="cohortStatus" role="status"></p><div id="cohortMetrics"></div><div class="actions"><button data-op="report">Refresh</button><button data-op="provision">Link approved Passports</button><button data-op="certify">Verify and certify</button></div><fieldset id="pilotRecovery" hidden><legend>Group verified records for one activation</legend><label>Original email <input id="pilotOriginal" type="email"></label><label>Verified login <input id="pilotEmail" type="email"></label><label>Secondary email to exclude <input id="pilotDuplicate" type="email"></label><button data-op="pilot">Group records and send one activation</button></fieldset><p id="pilotState"></p><label>Activation batch size (1–60) <input type="number" id="batchSize" min="1" max="60" value="60"></label><div class="actions"><button data-op="authorize-campaign">Authorize activation campaign</button><button class="secondary-action" data-op="pause-campaign">Pause campaign</button><button data-op="activation" disabled>Send activation batch</button></div><h3>Delivery control center</h3><div id="campaignMetrics"></div><div id="campaignRows"></div><p><a href="/admin/passport-health">Passport health &amp; full reconciliation report</a></p><button data-op="download">Download reconciliation</button><h3>Historical review</h3><p>Original decisions stay in the archive. Declined applications are read-only.</p><div id="cohortRows"></div><label>Decision reason <input id="cohortReason" maxlength="500"></label><div class="actions"><button data-op="approve">Approve selected</button><button class="secondary-action" data-op="reject">Reject selected</button></div></section><script src="/assets/js/cohort.js" defer></script><script src="/assets/js/admin-community.js" defer></script>');
};
export const config={path:'/admin/community'};
