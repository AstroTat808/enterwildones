const q = selector => document.querySelector(selector);
const login = q('#login'), gate = q('#gate'), result = q('#result');
const token = q('#token'), mode = q('#scanMode');
const manual = q('#scanBtn'), cameraButton = q('#cameraBtn');
const hold = 'DO NOT ADMIT — verification unavailable. Check the gate record with the lead before retrying.';
let activeScan = null, camera = null, stopping = null, expiry;
result.setAttribute('role', 'status');
result.setAttribute('aria-live', 'polite');

async function api(body, signal) {
  const response = await fetch('/api/check-in', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal, cache: 'no-store'
  });
  return {response, data: await response.json()};
}

function display(message = '', status = '') {
  clearTimeout(expiry);
  result.className = status ? 'result ' + status : 'result';
  result.textContent = message;
  result.hidden = !message;
  if (status === 'ok') expiry = setTimeout(() => display(), 15000);
}

function controls() {
  manual.disabled = Boolean(activeScan);
  cameraButton.disabled = Boolean(activeScan || stopping);
}

// An aborted request may already have committed. Never repeat a POST or
// interpret loss of the response as either a successful or an unused ticket.
function invalidate(message = '') {
  const previous = activeScan;
  activeScan = null;
  previous?.abort();
  controls();
  display(message, message ? 'bad' : '');
}

function changed() {
  invalidate(activeScan ? hold : '');
}
token.oninput = changed;
mode.onchange = changed;
window.addEventListener('offline', () => {
  invalidate(hold);
  void stopCamera();
});
window.addEventListener('pagehide', () => {
  invalidate();
  void stopCamera();
});

function showDecision(response, data, action) {
  const expected = action === 'scan' ? 'valid' : 'late_stay_valid';
  const identified = typeof data?.guestName === 'string' && data.guestName.trim() &&
    typeof data.ticketId === 'string' && data.ticketId.trim();
  const confirmed = response.status === 200 && response.ok && data?.ok === true &&
    data.result === expected && identified && (action === 'late_stay' ||
      (typeof data.checkedInAt === 'string' && Number.isFinite(Date.parse(data.checkedInAt))));
  if (confirmed) {
    const text = action === 'scan' ? 'VALID - CHECKED IN' : 'LATE STAY AUTHORIZED — VERIFY PHOTO ID';
    display(text + ' · Registered guest: ' + data.guestName + (data.staffAlert ? ' · Staff only: ' + data.staffAlert : ''), 'ok');
    token.value = '';
    return;
  }
  if (data?.result === 'already_used') {
    display('ALREADY CHECKED IN — DO NOT ADMIT AGAIN', 'bad');
  } else if (response.status >= 400 && response.status < 500 && data?.ok !== true &&
             !['valid', 'late_stay_valid', 'retry'].includes(data?.result)) {
    display('DO NOT ADMIT — ' + (data?.message || data?.error || 'Credential rejected.'), 'bad');
  } else {
    display(hold, 'bad');
  }
}

async function scan() {
  if (activeScan) return;
  const value = token.value.trim(), action = mode.value;
  display('VERIFYING — DO NOT ADMIT');
  void stopCamera();
  if (!value || !['scan', 'late_stay'].includes(action)) {
    display('DO NOT ADMIT — check the credential and verification mode.', 'bad');
    return;
  }
  if (navigator.onLine === false) return invalidate(hold);
  const request = new AbortController();
  activeScan = request;
  controls();
  const timeout = setTimeout(() => {
    if (activeScan === request) invalidate(hold);
  }, 10000);
  try {
    const {response, data} = await api({action, token: value}, request.signal);
    if (activeScan !== request) return;
    if (navigator.onLine === false || token.value.trim() !== value || mode.value !== action) {
      return invalidate(hold);
    }
    showDecision(response, data, action);
  } catch {
    if (activeScan === request) display(hold, 'bad');
  } finally {
    clearTimeout(timeout);
    if (activeScan === request) {
      activeScan = null;
      controls();
    }
  }
}
manual.onclick = scan;

async function stopCamera() {
  if (!camera) return stopping;
  const reader = camera;
  camera = null; // Ignore repeated or late decoder callbacks immediately.
  q('#qrReader').hidden = true;
  cameraButton.textContent = 'Start Camera Scanner';
  stopping = (async () => {
    try { await reader.stop(); } catch {}
    try { reader.clear(); } catch {}
  })();
  controls();
  try { await stopping; } finally { stopping = null; controls(); }
}

cameraButton.onclick = async () => {
  if (activeScan || stopping) return;
  display();
  if (camera) return stopCamera();
  if (!window.Html5Qrcode || !window.Html5QrcodeSupportedFormats || !navigator.mediaDevices?.getUserMedia) {
    display('Camera scanning is unavailable. Use manual paste.', 'bad');
    return;
  }
  q('#qrReader').hidden = false;
  cameraButton.textContent = 'Stop Camera Scanner';
  let reader = null;
  try {
    reader = new Html5Qrcode('qrReader', {formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false});
    camera = reader;
    await reader.start({facingMode: 'environment'}, {
      fps: 10, aspectRatio: 1.333333,
      qrbox: (w, h) => {
        const side = Math.max(180, Math.floor(Math.min(w, h) * .72));
        return {width: side, height: side};
      }
    }, value => {
      if (reader !== camera || activeScan) return;
      token.value = value;
      return scan();
    }, () => {});
    // Permission may resolve after the operator has stopped or left the gate.
    if (camera !== reader) await reader.stop();
  } catch {
    if (reader !== camera) return;
    await stopCamera();
    q('#qrReader').hidden = true;
    cameraButton.textContent = 'Start Camera Scanner';
    display('Camera access failed. Check camera permission or use manual paste.', 'bad');
  }
};

function openGate(event) {
  login.hidden = true;
  gate.hidden = false;
  const status=q('#gateLoginStatus');
  if(status)status.textContent='';
  q('#activeEvent').textContent = 'ACTIVE EVENT: ' + event.name;
}
async function state() {
  try {
    const response = await fetch('/api/check-in', {cache: 'no-store'});
    if (response.ok) openGate((await response.json()).event);
    else if(response.status!==401&&q('#gateLoginStatus'))q('#gateLoginStatus').textContent='Gate session could not be verified.';
  } catch {
    if(q('#gateLoginStatus'))q('#gateLoginStatus').textContent='Gate service unavailable. Check the connection.';
    invalidate(hold);
  }
}
q('#loginBtn').onclick = async () => {
  const password = q('#password'), status=q('#gateLoginStatus'), button=q('#loginBtn');
  if(button.disabled)return;
  button.disabled=true;
  if(status)status.textContent='Verifying staff access…';
  password.setCustomValidity('');
  try {
    const {response, data} = await api({action: 'login', eventId: q('#event').value, password: password.value});
    if (response.ok && data.ok === true && data.event?.name) {
      invalidate();
      password.value = '';
      return openGate(data.event);
    }
    const error=data.error || 'Gate login failed.';
    if(status)status.textContent=error;
    password.setCustomValidity(error);
  } catch {
    if(status)status.textContent='Gate login unavailable. Check the connection.';
    password.setCustomValidity('Gate login unavailable. Check the connection.');
  }finally{button.disabled=false;}
  password.reportValidity();
};
q('#logoutBtn').onclick = async () => {
  invalidate();
  void stopCamera();
  token.value = '';
  try {
    const {response, data} = await api({action: 'logout'});
    if (response.ok && data.ok === true) return location.reload();
  } catch {}
  display('Logout unconfirmed. Keep this device secured and retry.', 'bad');
};
state();
