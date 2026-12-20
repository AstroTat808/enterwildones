import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { adminDirectory, adminDirectoryStyles } from './_admin-navigation.mjs';

const PATH = '/admin/rehearsal-lab';
const ORIGIN = 'https://enterwildones.com';
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store, private, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
  // Even if the rehearsal adapter fails to load, the real scanner cannot make
  // a network request to the production check-in or any other API.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
};
const respond = (html, status = 200) => new Response(html, {status, headers});

export default async request => {
  if (!verifyAdminSession(parseCookies(request).wildones_admin || ''))
    return respond('<p>Master Admin authentication required.</p>', 401);
  if (request.method !== 'GET') return respond('<p>Read-only lab entry.</p>', 405);
  const url = new URL(request.url);
  if (url.origin !== ORIGIN || globalThis.Netlify?.context?.deploy?.context !== 'production')
    return respond('<p>Published production origin required.</p>', 403);
  const supplied = url.searchParams.get('fixture');
  if (supplied !== null && !/^[a-f0-9]{32}$/.test(supplied))
    return respond('<p>Invalid synthetic fixture.</p>', 400);
  const fixture = supplied ?? randomBytes(16).toString('hex');
  const credential = 'EWOQA1-' + fixture;
  let qr;
  try { qr = await QRCode.toDataURL(credential,{width:300, margin:4,errorCorrectionLevel:'M'}); }
  catch { return respond('<p>Unable to create the synthetic QR. No data changed.</p>',503); }
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(qr)) return respond('<p>Unable to create synthetic QR.</p>',503);
  return respond(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>No-Charge Rehearsal Lab · ENTER WILD ONES</title>
  <style>
  :root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#110e0a;color:#fff8e8;font:16px/1.55 system-ui,sans-serif}main{max-width:1000px;margin:auto;padding:24px 16px 48px}h1,h2{font-family:Georgia,serif;line-height:1.2}h1{font-size:clamp(2rem,5vw,3rem)}h2{font-size:1.5rem}a{color:#f4cf8c}section{border:1px solid #725c3d;background:#19140e;padding:18px;margin:18px 0;border-radius:12px}.banner{position:sticky;top:0;z-index:3;background:#754517;color:#fff;padding:12px;border:2px solid #f5cd82;text-align:center;font-weight:800;letter-spacing:.06em}.actions{display:flex;flex-wrap:wrap;gap:8px}button,input,select{font:inherit;min-height:44px;padding:8px 12px;border:1px solid #a98a56;background:#292016;color:#fff8e8;border-radius:7px;max-width:100%}button{cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}input[type=checkbox]{min-height:24px;width:24px;vertical-align:middle}label{display:block;margin:10px 0}input:not([type=checkbox]),select{width:100%}img{max-width:100%;height:auto}code{overflow-wrap:anywhere}p{margin:.6rem 0}.result{white-space:pre-wrap;border:2px solid #a98a56;padding:12px;margin:12px 0}.result.ok{color:#b5f6bf;border-color:#88c99c}.result.bad{color:#ffd0a2;border-color:#c78345}pre{max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}#qrReader{max-width:100%;overflow:hidden}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #fff;outline-offset:3px}[hidden]{display:none!important}
  ${adminDirectoryStyles}</style></head>
  <body data-fixture="${fixture}"><div class="banner">REHEARSAL ONLY — NOT VALID FOR ADMISSION</div><main>${adminDirectory(PATH)}
  <h1>No-charge rehearsal lab</h1><p>Use synthetic AUREVA credentials on an authorized physical device. The lab has no production API connection, payment form, inventory, guest data, waiver signature or automatic certification. State resets on reload and is independent on each device.</p><p><a href="/admin/rehearsal">Return to checklist</a> · <a href="${PATH}">New isolated fixture</a></p>
  <section><h2>1. Synthetic checkout</h2><p>Choose a mocked outcome. No Stripe session or payment is created.</p><label><input type="checkbox" id="withLate"> Include simulated late stay</label><div class="actions"><button id="cancel">Cancel checkout</button><button id="decline">Fail checkout</button><button id="paid">Simulate paid order</button><button id="reset">Reset scenario</button></div><p id="state" role="status" aria-live="polite"></p></section>
  <section><h2>2. Waiver and QR demonstration</h2><p>These controls simulate acceptance; they are not legal signatures. An active late-stay add-on requires both simulated waivers.</p><div class="actions"><button id="participant">Simulate participant acceptance</button><button id="lateWaiver">Simulate late-stay acceptance</button></div><p id="qrStatus" role="status"></p><div id="qrPanel" hidden><img alt="Synthetic rehearsal QR; never an admission credential" src="${qr}" width="300" height="300"><p><code id="syntheticToken">${credential}</code></p><p>Open this same <a href="${PATH}?fixture=${fixture}">synthetic fixture link</a> on a second authenticated device and repeat its checkout/waiver setup before scanning. Duplicate detection is within one scanner session, not shared across devices.</p><button id="copyToken">Use synthetic token for manual scan</button></div></section>
  <section><h2>3. Actual scanner interface (simulated backend)</h2><p>Use the real staff scanner component. Scan the synthetic QR on another screen, repeat to check duplicate rejection, then disconnect/reconnect the device to check fail-closed behavior. In late-stay mode, confirm a simulated ID check; do not enter ID numbers or names.</p>
  <div id="login" hidden><input id="password" disabled><select id="event" disabled><option value="aureva-2026">AUREVA rehearsal</option></select><button id="loginBtn" disabled>Unavailable</button></div>
  <div id="gate" hidden><p id="activeEvent"></p><label for="token">Synthetic rehearsal token</label><input id="token" autocomplete="off" spellcheck="false" placeholder="EWOQA1-…"><label for="scanMode">Verification mode</label><select id="scanMode"><option value="scan">Admission check-in</option><option value="late_stay">Late-stay verification</option></select><label><input id="photoId" type="checkbox"> Simulated photo-ID check completed</label><div class="actions"><button id="scanBtn">Validate synthetic credential</button><button id="cameraBtn">Start Camera Scanner</button></div><div id="qrReader" hidden></div><div id="result" class="result" hidden></div><button id="logoutBtn" hidden>End rehearsal</button></div>
  <label><input type="checkbox" id="networkFault"> Simulate backend unreachable (no network requests)</label></section>
  <section><h2>4. Simulated refunds</h2><p>Refunds use synthetic amounts only; reset to an unused scenario before testing. No provider settlement occurs.</p><div class="actions"><button id="refundDrink">Simulate $75 drink refund</button><button id="refundLate">Simulate $25 late-stay refund</button><button id="refundAdmission">Simulate admission refund</button></div></section>
  <section><h2>5. Local evidence</h2><p>Review or download the synthetic activity log. It is not signed production proof and cannot change launch gates. Physical staff observations must be documented separately.</p><button id="exportEvidence">Download rehearsal evidence (JSON)</button><pre id="log" aria-live="polite"></pre></section>
  </main><script defer src="/assets/js/rehearsal-lab-model.js"></script><script defer src="/assets/js/rehearsal-lab.js"></script><script defer src="/assets/vendor/html5-qrcode.min.js"></script><script defer src="/assets/js/check-in.js"></script></body></html>`);
};
export const config = {path: '/admin/rehearsal-lab'};
