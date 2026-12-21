import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies,sameOrigin } from './_security.mjs';
import { env } from './_env.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES } from './_stores.mjs';
import { trackedEmail } from './_email-service.mjs';
import { writeAudit } from './_audit.mjs';
import { createPreviewHandler } from './_transactional-preview.mjs';
const cookie=req=>parseCookies(req).wildones_admin||'';
export default createPreviewHandler({
 admin:req=>verifyAdminSession(cookie(req)),
 reauth:req=>verifyAdminSession(cookie(req),{maxAgeSeconds:600}),
 origin:req=>{const origin=req.headers.get('origin');return Boolean(origin&&sameOrigin(req)&&(origin===new URL(req.url).origin||origin==='https://enterwildones.com'));},
 settings:()=>({
  enabled:globalThis.Netlify?.context?.deploy?.context==='production'&&env('WILDONES_TRANSACTIONAL_PREVIEW_TEST_ENABLED')==='true',
  recipient:env('WILDONES_TRANSACTIONAL_PREVIEW_TEST_RECIPIENT')
 }),
 claim:async(key,value)=>Boolean((await blobStore(STORES.rateLimits).setJSON(key,value,{onlyIfNew:true}))?.modified),
 send:trackedEmail,audit:writeAudit
});
export const config={path:'/api/admin/transactional-preview'};
