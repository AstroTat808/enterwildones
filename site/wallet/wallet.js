(()=>{'use strict';
const q=id=>document.getElementById(id),KEY='wildones-wallet-offline-v1';
const MEMBERSHIP='wildones-founding-membership-v1';
const artwork={light:'aureva',balance:'halora',fire:'sunveil',night:'nocturne',cycle:'enter-wild-ones'};
let account=null,sequence=0,installPrompt=null,offlineView=false,swReady=false,reportedStandalone=null;
const status=s=>q('status').textContent=s;
function node(tag,text='',cls=''){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
function valid(x){return x&&typeof x.owner==='string'&&Object.hasOwn(artwork,x.realm)&&/^WLD-[A-Z]{3}-TKT-[A-F0-9]{16}$/.test(x.ticketId)&&Date.parse(x.expiresAt)>Date.now()&&typeof x.qr==='string'&&x.qr.length<500000&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x.qr)}
function saved(){try{const a=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(a)?a.filter(valid):[]}catch{return[]}}
function write(a){localStorage.setItem(KEY,JSON.stringify(a))}
function clearSaved(){try{localStorage.removeItem(KEY)}catch{}renderSaved()}
function button(label,fn){const b=node('button',label);b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{await fn()}catch(e){status(e.message||'Action unavailable.')}finally{b.disabled=false}});return b}
function link(label,url){const a=node('a',label);a.href=url;return a}
function art(realm){
  const img=document.createElement('img');
  img.className='realm-art';img.alt='';img.width=116;img.height=116;
  // Set decoding hints before assigning the source, including for offscreen cards.
  img.loading='eager';img.decoding='sync';
  img.src='/assets/images/realms/'+(artwork[realm]||artwork.cycle)+'-1200.webp';
  return img;
}
async function prepareRealmArt(){
  // Start decoding every mark together while the reconciled panels are hidden.
  // A slow or unavailable decorative asset must never hold up access to a ticket.
  const work=[];
  for(const img of document.querySelectorAll('#tickets img.realm-art, #realms img.realm-art')){
    if(typeof img.decode==='function')work.push(Promise.resolve().then(()=>img.decode()));
  }
  if(!work.length)return;
  let deadline;
  try{
    await Promise.race([Promise.allSettled(work),new Promise(resolve=>{deadline=setTimeout(resolve,150)})]);
  }finally{clearTimeout(deadline)}
}
function card(realm){const c=node('article');c.dataset.realm=realm;return c}
function renderSaved(){q('saved').replaceChildren();const items=offlineView?saved():account?saved().filter(x=>x.owner===account):[];if(!items.length)q('saved').append(node('p','No offline tickets available.'));for(const x of items){const c=card(x.realm);c.append(node('p','OFFLINE CREDENTIAL','ticket-label'),node('h3',x.eventName),node('p','Saved '+new Date(x.savedAt).toLocaleString()+' · status may have changed'),node('p',x.ticketId));const img=document.createElement('img');img.src=x.qr;img.className='qr';img.alt='Admission QR code';c.append(img,node('p','Present with matching photo ID. Staff must verify online.'),button('Remove saved ticket',()=>{write(saved().filter(t=>t.ticketId!==x.ticketId));renderSaved()}));q('saved').append(c)}}
async function request(x,action){const owner=account,version=sequence;if(!owner)throw Error('Sign in first.');const r=await fetch('/api/wallet/credential',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:x.event.eventId,ticketId:x.ticket.ticketId,action})});const d=await r.json();if(!r.ok)throw Error(d.error||'Credential unavailable.');if(owner!==account||version!==sequence)throw Error('Account changed. Refresh and try again.');return d}
async function reportActivity(body){try{const r=await fetch('/api/wallet/activity',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});return r.ok&&(await r.json()).recorded===true}catch{return false}}
function observeStandalone(){if(!account||reportedStandalone===account||!(matchMedia('(display-mode: standalone)').matches||navigator.standalone===true))return;const owner=account;reportedStandalone=owner;void reportActivity({kind:'standalone_observed'}).then(ok=>{if(!ok&&reportedStandalone===owner)reportedStandalone=null})}
function creditPanel(a){const d=node('details','','credit-panel');d.open=true;d.append(node('summary','Drink credits · tap for details'));const purchased=Number(a.creditsPurchased),remaining=Number(a.creditsRemaining);const known=a.creditsRemaining!==null&&a.creditsPurchased!==null&&Number.isInteger(purchased)&&purchased>0&&Number.isInteger(remaining)&&remaining>=0&&remaining<=purchased;if(known){d.append(node('p',remaining+' / '+purchased,'credit-number'));const meter=document.createElement('progress');meter.className='credit-meter';meter.max=purchased;meter.value=remaining;meter.setAttribute('aria-label','Remaining drink credits');d.append(meter,node('p','Last synchronized balance. Refresh for updates. Bar staff authorize all redemptions.'))}else d.append(node('p','Balance unavailable. Check with bar staff.'));return d}
function founderBadge(){const b=node('div','','founding-wallet-badge');b.append(node('strong','✦ Founding Wild One'),node('p','Verified NOCTURNE attendance · September 6, 2026 HST'),node('p','Historical recognition only · Not an admission credential'));return b}
function isFounder(r){return r?.founding===true&&r.eventId==='nocturne-2026-09-06'&&Date.parse(r.checkedInAt)>=Date.parse('2026-09-06T15:00:00-10:00')&&Date.parse(r.checkedInAt)<=Date.parse('2026-09-07T03:00:00-10:00')}
const isCollectibleNumber=v=>typeof v==='string'&&/^FWO-(?:[0-9]{4}|[1-9][0-9]{4,18})$/.test(v)&&v!=='FWO-0000';
function savedMembership(){try{const v=JSON.parse(localStorage.getItem(MEMBERSHIP)||'null');return v&&typeof v.owner==='string'&&isFounder(v.recognition)&&Number.isFinite(Date.parse(v.savedAt))&&(v.collectibleNumber==null||isCollectibleNumber(v.collectibleNumber))?v:null}catch{return null}}
function clearMembership(){try{localStorage.removeItem(MEMBERSHIP)}catch{}}
function hideMembership(){q('membership').hidden=true;q('membershipCard').replaceChildren()}
async function membershipRequest(action){
  const owner=account,version=sequence;if(!owner)throw Error('Sign in first.');
  const r=await fetch('/api/wallet/founding-membership',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action}),signal:AbortSignal.timeout(20000)});
  if(owner!==account||version!==sequence)throw Error('Account changed. Refresh and try again.');
  if(!r.ok){
    if(r.status===401||r.status===403){clearMembership();hideMembership();}
    throw Error((await r.json()).error||'Membership pass unavailable.');
  }
  const data=action==='apple'?await r.blob():await r.json();
  if(owner!==account||version!==sequence)throw Error('Account changed. Refresh and try again.');
  return data;
}
function showCollectible(c,number){
  const label=c.querySelector('.founding-collectible-number');
  if(!isCollectibleNumber(number))return;
  c.classList.add('founders-edition');
  label.textContent=number;label.hidden=false;
  c.querySelector('.founding-edition-label').hidden=false;
}
function membershipCard(offline=false){
  hideMembership();q('membership').hidden=false;
  const c=card('night');c.classList.add('founding-membership-pass');
  c.append(art('night'),node('p','MEMBERSHIP · NO ADMISSION','ticket-label'),node('h3','✦ Founding Wild One'),node('p','NOCTURNE 2026 · Lifetime recognition'));
  const edition=node('p','FOUNDERS EDITION','founding-edition-label'),number=node('p','','founding-collectible-number');
  edition.hidden=true;number.hidden=true;c.append(edition,number);
  c.append(node('p',offline?'Saved recognition snapshot. Current eligibility must be verified online.':'Verified historical attendance. No new ticket purchase, barcode, or expiration.'));
  return c;
}
function renderOfflineMembership(){
  hideMembership();const v=savedMembership();if(!v)return;
  const c=membershipCard(true);showCollectible(c,v.collectibleNumber);c.append(node('p','Saved '+new Date(v.savedAt).toLocaleString()),button('Remove saved membership pass',()=>{clearMembership();hideMembership()}));q('membershipCard').append(c);
}
async function renderMembership(data){
  const owner=account,version=sequence,r=data.legacyRecognition;
  const previous=savedMembership();
  if(!isFounder(r)||!owner||previous?.owner!==owner)clearMembership();
  hideMembership();if(!isFounder(r)||!owner)return;
  const c=membershipCard(),actions=node('div','','actions');
  const save=button(savedMembership()?'Update saved membership pass':'Save membership pass offline',async()=>{
    if(!swReady)throw Error('Offline setup is not ready. Refresh and try again.');
    if(!confirm('Save your recognition on this private device? It is a display-only snapshot, not a ticket.'))return;
    const current=await membershipRequest('availability');
    if(!isFounder(current.recognition)){clearMembership();hideMembership();throw Error('Current membership could not be verified.');}
    if(owner!==account||version!==sequence)throw Error('Account changed. Refresh and try again.');
    if(current.collectibleNumber!=null&&!isCollectibleNumber(current.collectibleNumber))throw Error('Invalid collectible number.');
    localStorage.setItem(MEMBERSHIP,JSON.stringify({owner,recognition:current.recognition,collectibleNumber:current.collectibleNumber??null,savedAt:new Date().toISOString()}));
    showCollectible(c,current.collectibleNumber);
    if(owner===account&&version===sequence){save.textContent='Update saved membership pass';remove.hidden=false;status('Membership pass saved. It will be available offline.')}
  });
  const remove=button('Remove saved membership pass',()=>{clearMembership();save.textContent='Save membership pass offline';remove.hidden=true});
  remove.hidden=!savedMembership();actions.append(save,remove);c.append(actions);q('membershipCard').append(c);
  try{
    const availability=await membershipRequest('availability');
    if(owner!==account||version!==sequence)return;
    if(!isFounder(availability.recognition)){clearMembership();hideMembership();return;}
    showCollectible(c,availability.collectibleNumber);
    if(availability.apple)actions.append(button('Add membership to Apple Wallet',async()=>{
      const data=await membershipRequest('apple');if(data.type!=='application/vnd.apple.pkpass')throw Error('Invalid membership pass.');
      const url=URL.createObjectURL(data),a=link('Download membership pass',url);a.download='founding-wild-one.pkpass';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }));
    if(availability.google)actions.append(button('Add membership to Google Wallet',async()=>{
      const v=await membershipRequest('google'),url=new URL(v.url);
      if(url.origin!=='https://pay.google.com'||!url.pathname.startsWith('/gp/v/save/'))throw Error('Invalid wallet destination.');
      location.assign(url.href);
    }));
  }catch{/* Offline save remains available to retry; no fabricated native availability. */}
}
function render(d){const recognition=d.legacyRecognition,founder=recognition?.founding===true&&recognition.eventId==='nocturne-2026-09-06'&&Date.parse(recognition.checkedInAt)>=Date.parse('2026-09-06T15:00:00-10:00')&&Date.parse(recognition.checkedInAt)<=Date.parse('2026-09-07T03:00:00-10:00');q('tickets').replaceChildren();q('realms').replaceChildren();for(const x of d.realms){const e=x.event,t=x.ticket;const c=card(e.realm);c.dataset.complete=String(!!x.checkedIn);c.append(art(e.realm),node('p',e.copy?.eyebrow||'REALM','ticket-label'),node('h3',e.name),node('p',x.checkedIn?'Realm completed':t?'Ticket '+t.status:x.invitation?'Invitation '+x.invitation.status:'Not yet collected'));if(founder&&e.realm==='night')c.append(founderBadge());q('realms').append(c);if(!t||!['paid','checked_in'].includes(t.status))continue;const admission=card(e.realm),heading=node('div','','ticket-header'),label=node('div');label.append(node('p','ADMISSION CREDENTIAL','ticket-label'),node('h3',e.name));heading.append(art(e.realm),label);admission.append(heading,node('p',new Date(e.startsAt).toLocaleString('en-US',{timeZone:e.timezone})+' HST'),node('p',x.waiverSigned?'Waiver recorded':'Current waiver required'),node('p',t.ticketId,'ticket-label'));if(founder)admission.append(founderBadge());for(const a of x.entitlements||[]){if(a.status!=='active')continue;admission.append(a.addonType==='drink_package'?creditPanel(a):node('p',a.addonType==='late_stay'?(x.lateWaiverSigned?'Late Checkout · '+(a.departureTime||'See ticket')+' HST':'Late Checkout · supplemental agreement required'):String(a.addonType).replaceAll('_',' ')))}const actions=node('div','','actions');if(typeof t.ticketUrl==='string'&&t.ticketUrl.startsWith('/ticket?token='))actions.append(link('Open ticket / waiver',t.ticketUrl));if(x.waiverSigned){actions.append(button('Save QR offline',async()=>{if(!swReady)throw Error('Offline setup is not ready. Refresh and try again.');if(!confirm('Save this private QR on this device? Do not use a shared device.'))return;const v=await request(x,'offline'),record={ticketId:v.ticketId,eventId:v.eventId,eventName:v.eventName,realm:v.realm,expiresAt:v.expiresAt,qr:v.qr,savedAt:v.savedAt,owner:account};if(!valid(record)||record.ticketId!==t.ticketId)throw Error('Invalid offline credential.');write([...saved().filter(y=>y.ticketId!==v.ticketId),record]);renderSaved();void reportActivity({kind:'offline_saved',eventId:record.eventId,ticketId:record.ticketId});status('QR saved. Reopen this Wallet offline to display it.')}));if(x.googleWalletAvailable)actions.append(button('Add to Google Wallet',async()=>{const v=await request(x,'google');const url=new URL(v.url);if(url.origin!=='https://pay.google.com'||!url.pathname.startsWith('/gp/v/save/'))throw Error('Invalid wallet destination.');location.assign(url.href)}))}admission.append(actions);q('tickets').append(admission)}if(!q('tickets').children.length)q('tickets').append(node('p','No active tickets. Visit your Passport to purchase.'));const master=card('cycle');master.classList.add('master');master.dataset.complete=String(!!d.cycle.complete);master.append(art('cycle'),node('h3','Master Cycle'),node('p',d.cycle.completed+' / '+d.cycle.total+' completed'+(d.cycle.complete?' · Unlocked':'')));q('realms').append(master)}
function livePanels(busy){
  for(const name of ['tickets','realms']){
    const panel=q(name);
    panel.hidden=busy;
    panel.setAttribute('aria-busy',String(busy));
  }
}
function resetPanels(){
  q('tickets').replaceChildren();
  q('realms').replaceChildren();
  livePanels(false);
}
function offline(){
  sequence++;account=null;offlineView=true;resetPanels();
  status('Offline. Only previously saved display passes and QR codes are available. Staff must verify online.');
  renderSaved();renderOfflineMembership();
}
async function refresh(){
  if(!navigator.onLine){offline();return}
  const id=++sequence;
  // Conceal credentials immediately. Replace both panels together only after
  // reconciling the response with the current owner's offline snapshots.
  offlineView=false;account=null;hideMembership();renderSaved();livePanels(true);
  status('Checking your credentials…');
  try{
    const r=await fetch('/api/passport',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(id!==sequence)return;
    if(r.status===401||r.status===403){
      clearSaved();clearMembership();hideMembership();resetPanels();
      q('tickets').replaceChildren(link('Sign in to Passport','/passport'));
      status('Sign in to view your Wallet.');return;
    }
    if(!r.ok)throw Error();
    const d=await r.json();
    if(id!==sequence)return;
    if(!d.authenticated||typeof d.user?.userId!=='string'||!d.user.userId||!Array.isArray(d.realms))throw Error();
    account=d.user.userId;
    const allowed=new Set(d.realms.filter(x=>x.waiverSigned&&['paid','checked_in'].includes(x.ticket?.status)).map(x=>x.ticket.ticketId));
    try{write(saved().filter(x=>x.owner===account&&allowed.has(x.ticketId)))}catch{clearSaved()}
    void renderMembership(d);
    renderSaved();render(d);
    await prepareRealmArt();
    if(id!==sequence)return;
    livePanels(false);observeStandalone();
    status('Updated '+new Date().toLocaleTimeString());
  }catch{
    if(id!==sequence)return;
    if(!navigator.onLine){offline();return}
    account=null;hideMembership();renderSaved();resetPanels();
    status('Live verification unavailable. Turn on airplane mode to access previously saved QR codes, or retry online.');
  }
}
q('clear').addEventListener('click',()=>{sequence++;clearSaved();refresh()});q('refresh').addEventListener('click',refresh);
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===MEMBERSHIP||e.key===null){sequence++;renderSaved();if(navigator.onLine)refresh();else renderOfflineMembership()}});
window.addEventListener('online',refresh);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;q('install').hidden=false});q('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;q('install').hidden=true}};
if('serviceWorker'in navigator)navigator.serviceWorker.register('/wallet/sw.js',{scope:'/wallet/'}).then(()=>navigator.serviceWorker.ready).then(()=>{swReady=true}).catch(()=>status('Offline installation unavailable in this browser.'));
refresh();})();

