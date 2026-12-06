import { env } from './_env.mjs';
import { clean, clientIp } from './_response.mjs';

// Only the canonical production site may authenticate. Deployment metadata,
// arbitrary environment URLs and forwarded request headers cannot extend trust.
const PRODUCTION_ORIGINS = new Set(['https://enterwildones.com', 'https://www.enterwildones.com']);
const PRODUCTION_HOSTS = new Set(['enterwildones.com', 'www.enterwildones.com']);

export async function verifyTurnstile(req, token, action = 'access_request') {
  const secret = clean(env('WILDONES_TURNSTILE_SECRET_KEY'), 500);
  const siteKey = clean(env('WILDONES_TURNSTILE_SITE_KEY'), 500);
  if (!secret || !siteKey) return {ok:false,error:'Bot protection is temporarily unavailable.'};
  const responseToken = clean(token, 4096);
  if (!responseToken) return {ok:false,error:'Complete the security check and try again.'};
  let origin = '';
  try { origin = new URL(req.url).origin; } catch {}
  if (!PRODUCTION_ORIGINS.has(origin)) return {ok:false,error:'The security check came from an unexpected host.'};
  let response;
  try {
    response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({secret,response:responseToken,remoteip:clientIp(req)}),
      signal:AbortSignal.timeout(10000)
    });
  } catch { return {ok:false,error:'The security check could not be verified.'}; }
  const result = await response.json().catch(()=>({}));
  if (!response.ok || result.success !== true) return {ok:false,error:'The security check could not be verified.'};
  if (result.action !== action) return {ok:false,error:'The security check was invalid.'};
  if (!PRODUCTION_HOSTS.has(result.hostname)) return {ok:false,error:'The security check came from an unexpected host.'};
  return {ok:true};
}
