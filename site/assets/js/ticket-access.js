const params = new URLSearchParams(location.search);
const event = params.get('event') || '';
const name = document.querySelector('#name');
const realm = document.querySelector('#realm');
const release = document.querySelector('#release');
const price = document.querySelector('#price');
const countdown = document.querySelector('#releaseCountdown');
const status = document.querySelector('#status');
const buy = document.querySelector('#buy');
const picker = document.querySelector('#bundle-picker');
const options = document.querySelector('#addon-options');
const admissionLabel = document.querySelector('#bundle-admission-label');
const admissionPrice = document.querySelector('#bundle-admission-price');
const extrasPrice = document.querySelector('#bundle-addon-price');
const totalPrice = document.querySelector('#bundle-total-price');
const money = cents => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2
}).format(Number(cents || 0) / 100);

let countdownTimer = null;
let offerPrice = null;
let catalog = [];
let vipOffer = null;
const vipButton = document.querySelector('#vip-select');
const standardButton = document.querySelector('#standard-select');
const passOptions = document.querySelector('#pass-options');
const vipPrice = document.querySelector('#vip-price');
const vipDescription = document.querySelector('#vip-description');
const summaryLabel = document.querySelector('#bundle-total-label');
const vipTypes = ['drink_package', 'late_stay'];
function vipSelected() { return Boolean(vipOffer && vipTypes.every(type => chosen.has(type))); }
function selectPass(vip) {
  if (checkoutPending || (vip && !vipOffer)) return;
  chosen.clear();
  if (vip) vipTypes.forEach(type => chosen.add(type));
  for (const checkbox of options.querySelectorAll('input')) checkbox.checked = chosen.has(checkbox.value);
  renderTotals();
  updateDisclosure();
}
vipButton.addEventListener('click', () => selectPass(true));
standardButton.addEventListener('click', () => selectPass(false));
const chosen = new Set();
const disclosurePanel=document.querySelector('#waiver-disclosure'),participantAck=document.querySelector('#participant-waiver-ack'),lateAck=document.querySelector('#late-waiver-ack'),latePanel=document.querySelector('#late-waiver-disclosure');
let disclosure=null,checkoutPending=false;
function updateDisclosure(){latePanel.hidden=!chosen.has('late_stay');buy.disabled=checkoutPending||!disclosure?.participant||!participantAck.checked||(chosen.has('late_stay')&&(!disclosure?.late_stay||!lateAck.checked));}
participantAck.addEventListener('change',updateDisclosure);lateAck.addEventListener('change',updateDisclosure);

function countdownText(ms) {
  if (ms <= 0) return 'Transitioning to the next release…';
  const seconds = Math.floor(ms / 1000);
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${d}D ${String(h).padStart(2, '0')}H ${String(m).padStart(2, '0')}M ${String(s).padStart(2, '0')}S`;
}

function renderCountdown(offer) {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = null;
  if (!offer?.endsAt) {
    countdown.hidden = true;
    return;
  }
  const target = Date.parse(offer.endsAt);
  countdown.hidden = false;
  const tick = () => {
    const left = target - Date.now();
    countdown.textContent = `${offer.phase===1?'FIRST LIGHT':'FULL RADIANCE'} FADES IN ${countdownText(left)}`;
    if (left <= 0) {
      clearInterval(countdownTimer);
      countdownTimer = null;
      setTimeout(load, 800);
    }
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

function renderTotals() {
  const addOnCents = catalog
    .filter(item => chosen.has(item.addonType))
    .reduce((sum, item) => sum + item.priceCents, 0);
  const vip = vipSelected();
  const standard = chosen.size === 0;
  vipButton.setAttribute('aria-pressed', String(vip));
  standardButton.setAttribute('aria-pressed', String(standard));
  summaryLabel.textContent = vip ? 'VIP PASS TOTAL' : 'YOUR ORDER TOTAL';
  buy.textContent = vip ? 'Continue to VIP Checkout' : 'Continue to Secure Checkout';
  admissionPrice.textContent = offerPrice === null ? '—' : money(offerPrice);
  extrasPrice.textContent = money(addOnCents);
  totalPrice.textContent = offerPrice === null ? '—' : money(offerPrice + addOnCents);
}

function createOption(item) {
  const label = document.createElement('label');
  label.className = 'bundle-option';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.name = 'addons';
  checkbox.value = item.addonType;
  checkbox.checked = chosen.has(item.addonType);
  checkbox.setAttribute('aria-label', `Add ${item.name} for ${money(item.priceCents)}`);

  const copy = document.createElement('span');
  copy.className = 'bundle-option-copy';
  const head = document.createElement('span');
  head.className = 'bundle-option-head';
  const title = document.createElement('strong');
  title.className = 'bundle-option-title';
  title.textContent = item.name;
  const amount = document.createElement('span');
  amount.className = 'bundle-option-price';
  amount.textContent = '+ ' + money(item.priceCents);
  head.append(title, amount);
  const description = document.createElement('span');
  description.className = 'bundle-option-description';
  description.textContent = item.description;
  copy.append(head, description);
  label.append(checkbox, copy);
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) chosen.add(item.addonType);
    else chosen.delete(item.addonType);
    renderTotals();updateDisclosure();
  });
  return label;
}

function renderOptions(items, offer, vip) {
  catalog = Array.isArray(items) ? items
    .filter(item => item?.enabled && typeof item.addonType === 'string' &&
      Number.isInteger(item.priceCents) && item.priceCents >= 50)
    .slice(0, 2) : [];
  for (const type of [...chosen]) {
    if (!catalog.some(item => item.addonType === type)) chosen.delete(type);
  }
  const both = vipTypes.every(type => catalog.some(item => item.addonType === type));
  const fullPrice = offerPrice === null ? null : offerPrice + catalog.filter(item => vipTypes.includes(item.addonType)).reduce((sum, item) => sum + item.priceCents, 0);
  vipOffer = both && offerPrice !== null && vip?.priceCents === fullPrice && fullPrice > offerPrice ? vip : null;
  passOptions.hidden = !vipOffer;
  if (vipOffer) {
    vipPrice.textContent = money(vipOffer.priceCents);
    vipDescription.textContent = `Admission, ${vipOffer.drinkCredits} drink credits, and late checkout / car camping until ${vipOffer.departureTime}.`;
    document.querySelector('#standard-price').textContent = money(offerPrice);
  }
  admissionLabel.textContent = `${offer?.name || 'General'} admission`;
  options.replaceChildren(...catalog.map(createOption));
  picker.hidden = catalog.length === 0;
  renderTotals();
}

async function load() {
  if (checkoutPending) return;
  try {
    const response = await fetch(`/api/ticket/access?event=${encodeURIComponent(event)}`, { cache: 'no-store' });
    const info = await response.json().catch(() => ({ error: 'Could not verify ticket access.' }));
    if (info.event) {
      window.WildOnesBrand?.set(info.event);
      name.textContent = info.event.name;
      realm.textContent = info.event.copy.eyebrow;
    }
    if (info.offer?.name) {
      release.hidden = false;
      release.textContent = info.offer.name;
      renderCountdown(info.offer);
    } else {
      release.hidden = true;
      renderCountdown(null);
    }
    offerPrice = Number.isInteger(info.priceCents) ? info.priceCents : null;
    price.textContent = offerPrice === null ? 'PRICE PENDING' : money(offerPrice)+(info.rewardCreditCents===2000?' · $20 Master Cycle credit applied':'');
    buy.hidden = true;
    picker.hidden = true;disclosurePanel.hidden=true;
    if (!response.ok || !info.eligible) {
      status.textContent = info.existingTicketId
        ? 'A ticket has already been issued for this invitation.'
        : info.error || (!info.event?.ticketSalesOpen
          ? 'Ticket sales are not open yet.'
          : 'This invitation is not currently eligible for checkout.');
      return;
    }
    if(!info.waiverDisclosure?.participant||!info.waiverDisclosure?.late_stay){status.textContent='Agreement disclosure unavailable. Reload before purchasing.';return;}
    if(JSON.stringify(disclosure)!==JSON.stringify(info.waiverDisclosure)){participantAck.checked=false;lateAck.checked=false;}
    disclosure=info.waiverDisclosure;disclosurePanel.hidden=false;
    document.querySelector('#participant-waiver-preview').href='/waiver-preview?eventId='+encodeURIComponent(info.event.eventId)+'&kind=participant';
    document.querySelector('#late-waiver-preview').href='/waiver-preview?eventId='+encodeURIComponent(info.event.eventId)+'&kind=late_stay';
    renderOptions(info.addons, info.offer, info.vip);updateDisclosure();
    status.textContent = vipOffer ? 'Your invitation is verified. Choose general admission, VIP, or individual upgrades, then pay once.' : 'Your invitation is verified. Choose any optional upgrades above, then pay once for your complete order.';
    buy.hidden = false;
  } catch {
    status.textContent = 'We could not verify this invitation. Check your connection and try again.';
    buy.hidden = true;
    picker.hidden = true;
  }
}

buy.addEventListener('click', async () => {
  if (offerPrice === null || buy.disabled) return;
  checkoutPending=true;buy.disabled = true;participantAck.disabled=true;lateAck.disabled=true;
  status.textContent = 'Preparing your complete order in secure checkout…';
  vipButton.disabled = true;standardButton.disabled = true;
  for (const checkbox of options.querySelectorAll('input')) checkbox.disabled = true;
  try {
    const response = await fetch('/api/ticket/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, expectedAdmissionPriceCents:offerPrice, addons: [...chosen], waiverDisclosure:{participant:{...disclosure.participant,acknowledged:participantAck.checked},late_stay:{...disclosure.late_stay,acknowledged:lateAck.checked}} })
    });
    const result = await response.json().catch(() => ({ error: 'Checkout could not be prepared.' }));
    if (response.ok && result.checkoutUrl) {
      location.assign(result.checkoutUrl);
      return;
    }
    status.textContent = result.error || 'Checkout could not be prepared.';
  } catch {
    status.textContent = 'Checkout could not be prepared. Check your connection before trying again.';
  }
  checkoutPending=false;participantAck.disabled=false;lateAck.disabled=false;vipButton.disabled=false;standardButton.disabled=false;updateDisclosure();
  for (const checkbox of options.querySelectorAll('input')) checkbox.disabled = false;
});

load();
