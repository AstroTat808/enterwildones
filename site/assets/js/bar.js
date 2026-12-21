const q = selector => document.querySelector(selector);
const login = q('#login'), bar = q('#bar'), result = q('#result'), controls = q('#controls');
const token = q('#token'), wristband = q('#wristband'), loginStatus = q('#loginStatus');
const lookupButton = q('#lookupBtn'), cameraButton = q('#cameraBtn'), activateButton = q('#activateBtn'), redeemButton = q('#redeemBtn');
let verifiedToken = '', pending = null, qrScanner = null, scannerBusy = false;
const uncertainty = 'REDEMPTION UNCONFIRMED — do not serve or repeat the redemption. Reload the package and verify its credit ledger with the lead.';
const verified = () => verifiedToken && token.value.trim() === verifiedToken;
function buttons() {
  lookupButton.disabled = !!pending;
  cameraButton.disabled = !!pending;
  activateButton.disabled = redeemButton.disabled = !!pending || !verified();
}
function clearPackage() {
  verifiedToken = '';
  controls.hidden = true;
  wristband.value = '';
  buttons();
}
function show(message, ok = false) {
  result.className = 'result ' + (ok ? 'ok' : 'bad');
  result.textContent = message;
  result.hidden = !message;
}
function packageMessage(data) {
  const p = data.package;
  return (data.guestName || 'Guest') + ' · ' + p.creditsRemaining + ' credits remaining · ' +
    (p.wristbandActivatedAt ? 'Wristband: ' + (p.wristbandCode || 'ACTIVE') : 'Wristband not activated');
}
async function api(body, signal) {
  const response = await fetch('/api/bar', {method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), cache:'no-store', signal});
  return {response, data:await response.json()};
}
function openBar(event) {
  login.hidden = true;
  bar.hidden = false;
  q('#password').value = '';
  loginStatus.textContent = '';
  q('#activeEvent').textContent = 'ACTIVE EVENT: ' + event.name;
}
async function state() {
  try {
    const r = await fetch('/api/bar', {cache:'no-store'});
    if (r.ok) {
      const d = await r.json();
      if (d.authenticated === true && d.event?.name) openBar(d.event);
    } else if (r.status !== 401) loginStatus.textContent = 'Session could not be verified. Check the connection.';
  } catch { loginStatus.textContent = 'Bar service unavailable. Check the connection.'; }
}
q('#loginBtn').onclick = async () => {
  const button = q('#loginBtn');
  if (button.disabled) return;
  button.disabled = true;
  loginStatus.textContent = 'Verifying staff access…';
  try {
    const {response, data} = await api({action:'login', eventId:q('#event').value, password:q('#password').value});
    if (response.ok && data.ok === true && data.event?.name) openBar(data.event);
    else loginStatus.textContent = data.error || 'Bar login failed.';
  } catch { loginStatus.textContent = 'Bar login unavailable. Check the connection.'; }
  finally { button.disabled = false; }
};

// Mutations can settle even if the response is lost; never retry one automatically.
function invalidate(message = '') {
  const previous = pending;
  pending = null;
  previous?.controller.abort();
  clearPackage();
  show(previous?.action === 'redeem' ? uncertainty : message);
}
token.oninput = () => invalidate();
async function perform(action) {
  if (pending) return;
  const value = token.value.trim();
  if (!value || (action !== 'lookup' && !verified())) { clearPackage(); return show('Load and verify a drink package first.'); }
  if (navigator.onLine === false) { clearPackage(); return show('Bar service offline. No credits verified.'); }
  const body = {action, token:value};
  if (action === 'activate') {
    body.wristbandCode = wristband.value.trim();
    if (!body.wristbandCode) return show('Enter the matching wristband identifier.');
  }
  if (action === 'lookup') clearPackage();
  const work = {action, controller:new AbortController()};
  pending = work;
  buttons();
  show('Verifying package activity…');
  const timeout = setTimeout(() => {
    if (pending === work) invalidate('Verification timed out. Reload the package before continuing.');
  }, 10000);
  try {
    const {response, data} = await api(body, work.controller.signal);
    if (pending !== work) return;
    if (token.value.trim() !== value || navigator.onLine === false) return invalidate('Credential changed or connection lost. Reload the package.');
    if (response.status === 401) {
      clearPackage(); login.hidden = false; bar.hidden = true;
      loginStatus.textContent = 'Session expired. Sign in again.'; return;
    }
    if (!response.ok || data.ok !== true) {
      clearPackage();
      return show(action === 'redeem' && response.status >= 500 ? uncertainty : (data.error || 'Operation rejected. Reload the package.'));
    }
    if (action === 'redeem') {
      if (data.result !== 'redeemed' || !Number.isInteger(data.creditsRemaining) || data.creditsRemaining < 0) {
        clearPackage(); return show(uncertainty);
      }
      clearPackage();
      return show('CREDIT REDEEMED · ' + data.creditsRemaining + ' credits remaining. Reload the package before another redemption.', true);
    }
    if (!data.package || !Number.isInteger(data.package.creditsRemaining) || data.package.creditsRemaining < 0) {
      clearPackage(); return show('Package could not be verified. Reload before continuing.');
    }
    verifiedToken = value;
    wristband.value = data.package.wristbandCode || '';
    controls.hidden = false;
    show(packageMessage(data), true);
  } catch {
    if (pending === work) { clearPackage(); show(action === 'redeem' ? uncertainty : 'Connection unavailable. Reload the package before continuing.'); }
  } finally {
    clearTimeout(timeout);
    if (pending === work) { pending = null; buttons(); }
  }
}
lookupButton.onclick = () => perform('lookup');
activateButton.onclick = () => perform('activate');
redeemButton.onclick = () => perform('redeem');
async function stopCamera() {
  const reader = qrScanner;
  qrScanner = null;
  q('#qrReader').hidden = true;
  cameraButton.textContent = 'Start Camera Scanner';
  if (reader) { try { await reader.stop(); } catch {} try { reader.clear(); } catch {} }
}
window.addEventListener('offline', () => { invalidate('Bar service offline. Reload the package before continuing.'); void stopCamera(); });
window.addEventListener('pagehide', () => { invalidate(); void stopCamera(); });
q('#logoutBtn').onclick = async () => {
  invalidate();
  await stopCamera();
  token.value = '';
  try {
    const {response, data} = await api({action:'logout'});
    if (response.ok && data.ok === true) return location.reload();
  } catch {}
  show('Logout unconfirmed. Keep this device secured and retry.');
};
cameraButton.onclick = async () => {
  if (pending) return;
  if (qrScanner) return stopCamera();
  clearPackage();
  if (!window.Html5Qrcode || !window.Html5QrcodeSupportedFormats || !navigator.mediaDevices?.getUserMedia)
    return show('Camera scanner unavailable. Use manual paste.');
  q('#qrReader').hidden = false;
  show('');
  cameraButton.textContent = 'Stop Camera Scanner';
  let reader;
  try {
    reader = new Html5Qrcode('qrReader', {formatsToSupport:[Html5QrcodeSupportedFormats.QR_CODE], verbose:false});
    qrScanner = reader;
    await reader.start({facingMode:'environment'}, {fps:10,qrbox:(w,h)=>{
      const side=Math.max(180,Math.floor(Math.min(w,h)*.72)); return {width:side,height:side};
    },aspectRatio:1.333333}, async value => {
      if (reader !== qrScanner || scannerBusy || pending) return;
      scannerBusy = true;
      try { await stopCamera(); token.value = value; await perform('lookup'); }
      finally { scannerBusy = false; }
    },()=>{});
    if (qrScanner !== reader) await reader.stop();
  } catch {
    if (qrScanner !== reader) return;
    await stopCamera(); show('Camera access failed. Check permission or use manual paste.');
  }
};
clearPackage();
state();
