(() => {
  'use strict';
  const q=s=>document.querySelector(s),login=q('#login'),account=q('#account'),status=q('#status');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const realmClass=realm=>['light','balance','fire','night'].includes(realm)?'realm-'+realm:'realm-cycle';
  let widget=null,securityPromise=null,records=[],activeUserId='',pendingUnlockRealms=[],pendingMasterUnlock=false;
  const refreshInterval=5000,refreshWindow=120000,requestTimeout=15000;
  let selectedRealm='cycle',renderedSnapshot='',filterSnapshot='',member=null;
  // Presentation only: never replace the authenticated ticket records or cycle state.
  let vipDemoAllowed=false,vipDemoActive=false,vipDemoGuest='Wild One';
  const completedRealm=x=>x.cycleCompleted??x.checkedIn;
  let refreshTimer=null,refreshDeadline=0,loadPromise=null,loadController=null,loadSequence=0,lastLoadStarted=0;
  let pageActive=true,signingOut=false;
  const api=()=>window.turnstile&&typeof window.turnstile.render==='function'?window.turnstile:null;

  let settingsData=null,settingsOpen=false,settingsVerifyReady=false,settingsWidget=null,settingsBusy=false,passwordBusy=false,verificationBusy=false;
  let turnstileReadyPromise=null;
  async function turnstileReady(){
    if(turnstileReadyPromise)return turnstileReadyPromise;
    turnstileReadyPromise=(async()=>{
      const r=await fetch('/api/passport/config'),d=await r.json();
      q('#passwordLoginControls').hidden=d.passwordEnabled!==true;
      if(!r.ok||!d.turnstileSiteKey)throw new Error('Passport sign-in is not configured yet.');
      if(!api())await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;
        script.onload=()=>api()?resolve():reject(new Error('Security verification could not initialize.'));
        script.onerror=()=>reject(new Error('Security verification could not load. Please refresh.'));
        document.head.append(script);
      });
      return d;
    })();
    try{return await turnstileReadyPromise;}catch(error){turnstileReadyPromise=null;throw error;}
  }
  function renderSecurity(target,config){
    const availableWidth=q(target).getBoundingClientRect().width;
    return api().render(target,{sitekey:config.turnstileSiteKey,action:'passport_login',theme:'dark',size:Math.min(availableWidth,Math.max(0,document.documentElement.clientWidth-40))<300?'compact':'normal'});
  }
  async function security(){
    if(securityPromise)return securityPromise;
    securityPromise=(async()=>{widget=renderSecurity('#passport-turnstile-widget',await turnstileReady());})();
    try{return await securityPromise;}catch(error){securityPromise=null;throw error;}
  }

  function resetEmailSettings(){
    q('#settingsEmailCodes').hidden=q('#settingsEmailCodes').disabled=true;
    q('#settingsSendCodes').hidden=false;
    q('#settingsNewEmail').readOnly=false;
    for(const selector of ['#settingsNewEmail','#settingsCurrentCode','#settingsNewCode'])q(selector).value='';
    q('#settingsEmailStatus').textContent='';
  }
  function closeSettings(focus=true){
    settingsOpen=false;settingsVerifyReady=false;
    q('#passportSettings').hidden=true;q('#passportCredentialView').hidden=false;
    q('#passportSettingsOpen').setAttribute('aria-expanded','false');
    q('#passwordVerifyForm').hidden=true;
    if(settingsWidget!==null&&api()){api().reset(settingsWidget);}
    resetEmailSettings();q('#newPassportPassword').value='';q('#confirmPassportPassword').value='';
    q('#passwordEnrollStatus').textContent='';
    if(settingsData)syncSettings(settingsData);
    if(focus)q('#passportSettingsOpen').focus();
  }
  function syncSettings(data){
    settingsData=data;
    q('#emailSettingsCard').hidden=data.emailSettings!==true;
    q('#settingsCurrentEmail').textContent=data.user.email||'Unavailable';
    const enabled=data.passwordEnabled===true, fresh=enabled&&data.passwordEnrollmentAvailable===true;
    const configured=data.passwordSet===true, unknown=data.passwordSet!==true&&data.passwordSet!==false;
    q('#settingsPasswordState').textContent=!enabled?'Email sign-in only':configured?'Password created':unknown?'Password status unavailable':'No password created';
    q('#settingsPasswordHelp').textContent=!enabled?'Password sign-in is not enabled. Your secure email sign-in remains available.':fresh?'Your email is verified for this session. Choose a password with 15–128 characters.':(configured?'To change your password,':'To create a password,')+' first verify your sign-in email with a fresh one-time link.';
    q('#passwordEnroll').hidden=!fresh;
    q('#settingsVerifyPassword').hidden=!enabled||fresh||settingsVerifyReady;
    if(!enabled||fresh){q('#passwordVerifyForm').hidden=true;settingsVerifyReady=false;}
    q('#settingsSavePassword').textContent=configured?'Change password':'Create password';
    q('#settingsVerifyPassword').textContent=configured?'Verify email to change password':'Verify email to set password';
    if(!fresh){q('#newPassportPassword').value='';q('#confirmPassportPassword').value='';}
  }
  function openSettings(){
    if(!settingsData)return;
    syncSettings(settingsData);settingsOpen=true;
    q('#passportCredentialView').hidden=true;q('#passportSettings').hidden=false;
    q('#passportSettingsOpen').setAttribute('aria-expanded','true');
    q('#passportSettingsTitle').focus();
    q('#passportSettings').scrollIntoView?.({block:'start'});
  }
  function returnFromVerification(data){
    try{if(data.passwordEnrollmentAvailable===true&&sessionStorage.getItem('wildones-passport-settings-return')==='1'){
      sessionStorage.removeItem('wildones-passport-settings-return');openSettings();
    }}catch{}
  }

  async function openPurchase(eventSlug,button){
    const message=button.closest('.passport-card')?.querySelector('.passport-purchase-message');
    const initialLabel=button.textContent;
    button.disabled=true;
    button.textContent='Opening secure ticket access…';
    if(message){
      message.textContent='Verifying your invitation and preparing checkout…';
      message.dataset.state='loading';
    }
    try{
      const r=await fetch('/api/passport/ticket-access',{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event:eventSlug})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.nextUrl)throw new Error(d.error||'Ticket access could not be opened.');
      location.assign(d.nextUrl);
    }catch(err){
      button.disabled=false;
      button.textContent=initialLabel;
      if(message){
        message.textContent=err.message||'Ticket access could not be opened.';
        message.dataset.state='error';
      }else{
        q('#progress').textContent=err.message||'Ticket access could not be opened.';
      }
    }
    // Keep the action disabled after a successful redirect is requested,
    // preventing rapid double clicks while navigation begins.
  }

  function stateInfo(x){
    if(x.grandfathered)return {label:'REALM IV · FOUNDING CREDIT',kind:'complete'};
    if(x.checkedIn)return {label:'REALM COMPLETED',kind:'complete'};
    if(x.ticket?.status==='checked_in')return {label:'REALM COMPLETED',kind:'complete'};
    if(x.ticket?.status==='paid')return {label:'TICKET PURCHASED',kind:'active'};
    if(x.ticket)return {label:String(x.ticket.status||'TICKET ISSUED').replaceAll('_',' ').toUpperCase(),kind:'pending'};
    if(x.invitation&&x.invitation.status==='redeemed')return {label:'INVITATION REDEEMED',kind:'active'};
    if(x.application)return {label:String(x.application.status||'APPLICATION').replaceAll('_',' ').toUpperCase(),kind:'pending'};
    return {label:'NOT ENTERED',kind:'locked'};
  }

  function cycleNode(x){
    const e=x.event,meta=window.WildOnesBrand?.meta(e.realm),state=stateInfo(x);
    return '<div class="passport-cycle-node" data-brand-realm="'+esc(e.realm)+'" data-state="'+esc(state.kind)+'"><i>'+esc(meta?.roman||'•')+'</i><span class="tx-meta-label">'+esc(e.name)+'</span></div>';
  }

  function completionStorageKey(userId){return 'wildones:passport:completion:'+String(userId||'guest');}
  function readCompletionSnapshot(userId){
    try{const raw=localStorage.getItem(completionStorageKey(userId));return raw?JSON.parse(raw):null;}catch{return null;}
  }
  function writeCompletionSnapshot(userId,snapshot){
    try{localStorage.setItem(completionStorageKey(userId),JSON.stringify(snapshot));}catch{}
  }
  function currentCompletionSnapshot(){
    return Object.fromEntries(records.map(x=>[x.event.slug,Boolean(completedRealm(x))]));
  }
  function detectCompletionTransitions(userId){
    const previous=readCompletionSnapshot(userId);
    const current=currentCompletionSnapshot();
    const hasPrevious=previous&&typeof previous==='object'&&!Array.isArray(previous);
    pendingUnlockRealms=hasPrevious?records.filter(x=>completedRealm(x)&&previous[x.event.slug]===false).map(x=>x.event.slug):[];
    const wasCycleComplete=Boolean(hasPrevious&&records.length&&records.every(x=>previous[x.event.slug]===true));
    const cycleComplete=Boolean(records.length>=4&&records.every(x=>completedRealm(x)));
    pendingMasterUnlock=Boolean(hasPrevious&&!wasCycleComplete&&cycleComplete);
    writeCompletionSnapshot(userId,current);
  }

  function masterCycleCard(preview=false){
    const completeCount=preview?records.length:records.filter(x=>completedRealm(x)).length;
    const unlocked=preview||(records.length>=4&&records.every(x=>completedRealm(x)));
    const status=preview?'MASTER CYCLE UNLOCKED · DEMO':unlocked?'MASTER CYCLE UNLOCKED':'LOCKED · '+completeCount+' / '+Math.max(records.length,4)+' REALMS COMPLETED';
    const realmMarks=records.map(x=>{
      const meta=window.WildOnesBrand?.meta(x.event.realm);
      return '<span class="tx-meta-label" data-brand-realm="'+esc(x.event.realm)+'" data-complete="'+String(Boolean(preview||completedRealm(x)))+'"><i>'+esc(meta?.roman||'•')+'</i>'+esc(x.event.name)+'</span>';
    }).join('');
    return '<article class="passport-card passport-master-card" data-brand-realm="cycle" data-passport-state="'+(unlocked?'complete':'locked')+'" data-master-cycle="'+(preview?'preview-unlocked':unlocked?'unlocked':'locked')+'"'+(preview?' data-demo-master="true"':'')+'><div class="passport-card-topline"><span class="passport-roman">∞</span><span class="passport-credential-label tx-meta-label">'+(preview?'PREVIEW · MASTER CYCLE':'MASTER CYCLE CREDENTIAL')+'</span><span class="realm-chip realm-cycle tx-meta-label">REALM V · COMPLETION</span></div><img class="passport-card-logo passport-master-logo" src="'+esc(window.WildOnesBrand.asset('cycle'))+'" alt="Enter Wild Ones - The Four Realms" width="768" height="768" loading="eager" decoding="async"><h2 class="realm-key tx-card-title">MASTER CYCLE</h2><strong class="passport-state tx-meta-label">'+esc(status)+'</strong><p class="passport-card-tagline tx-body">'+(preview?'An example of the credential awarded after completing all four realms. Your actual cycle progress is unchanged.':unlocked?'All four realms are complete. The cycle is whole, and this credential records the full journey.':'Complete all four realm credentials to awaken the Master Cycle.')+'</p><div class="passport-master-realms" aria-label="Master Cycle realm completion">'+realmMarks+'</div><div class="passport-master-seal"><strong>∞</strong><span class="tx-body">'+(preview?'Demonstration only · No reward or attendance awarded.':unlocked?'Credential earned · The cycle remembers.':'Complete every realm to unlock this prestige credential.')+'</span></div>'+(preview?'<span class="vip-ticket-foil" aria-hidden="true"></span>':'')+'</article>';
  }

  function makeCompletionOverlay(kind){
    const overlay=document.createElement('div');
    overlay.className='realm-complete-overlay'+(kind==='master'?' master-cycle-overlay':'');
    const strong=document.createElement('strong');
    const span=document.createElement('span');
    strong.className='tx-card-title';
    span.className='tx-meta-label';
    strong.textContent=kind==='master'?'MASTER CYCLE UNLOCKED':'REALM COMPLETED';
    span.textContent=kind==='master'?'The Four Realms are complete.':'The cycle remembers.';
    overlay.append(strong,span);
    return overlay;
  }

  function playRealmUnlock(card,delay=0){
    if(!card)return;
    setTimeout(()=>{
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      card.querySelector('.realm-complete-overlay')?.remove();
      card.append(makeCompletionOverlay('realm'));
      card.classList.remove('realm-unlock');
      void card.offsetWidth;
      card.classList.add('realm-unlock');
      setTimeout(()=>{card.classList.remove('realm-unlock');card.querySelector('.realm-complete-overlay')?.remove();},2200);
    },delay);
  }

  function buildMasterCycleCeremony(){
    q('.master-cycle-ceremony')?.remove();
    const ceremony=document.createElement('div');
    ceremony.className='master-cycle-ceremony';
    ceremony.setAttribute('role','dialog');
    ceremony.setAttribute('aria-modal','true');
    ceremony.setAttribute('aria-labelledby','masterCycleCeremonyTitle');
    ceremony.setAttribute('aria-describedby','masterCycleCeremonyCopy');
    ceremony.innerHTML='<div class="master-cycle-cosmos" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div><div class="master-cycle-stage"><p class="master-cycle-kicker tx-label">THE FOUR REALMS ARE COMPLETE</p><div class="master-cycle-orbit" aria-hidden="true"><div class="master-cycle-ring ring-one"></div><div class="master-cycle-ring ring-two"></div><div class="master-cycle-realm master-cycle-realm--light" data-brand-realm="light"><i>I</i><strong>AUREVA</strong><span>LIGHT</span></div><div class="master-cycle-realm master-cycle-realm--balance" data-brand-realm="balance"><i>II</i><strong>HALORA</strong><span>BALANCE</span></div><div class="master-cycle-realm master-cycle-realm--fire" data-brand-realm="fire"><i>III</i><strong>SUNVEIL</strong><span>FIRE</span></div><div class="master-cycle-realm master-cycle-realm--night" data-brand-realm="night"><i>IV</i><strong>NOCTURNE</strong><span>NIGHT</span></div><div class="master-cycle-core"><img src="'+esc(window.WildOnesBrand.asset('cycle'))+'" alt="" width="768" height="768" decoding="sync"><b>∞</b></div></div><div class="master-cycle-copy"><h2 id="masterCycleCeremonyTitle" class="tx-page-title">MASTER CYCLE UNLOCKED</h2><p id="masterCycleCeremonyCopy" class="tx-body">Light. Balance. Fire. Night. Every realm is now part of your story. The cycle is whole, and your Master Cycle credential has been awakened.</p><span class="master-cycle-motto tx-meta-label">THE CYCLE REMEMBERS.</span><button type="button" class="button master-cycle-continue">Continue to Passport</button></div></div>';
    const close=()=>{
      if(ceremony.classList.contains('is-closing'))return;
      ceremony.classList.add('is-closing');
      document.body.classList.remove('master-cycle-ceremony-open');
      document.removeEventListener('keydown',onKey);
      setTimeout(()=>ceremony.remove(),520);
    };
    const onKey=e=>{if(e.key==='Escape')close();};
    ceremony.querySelector('.master-cycle-continue').addEventListener('click',close);
    document.addEventListener('keydown',onKey);
    document.body.append(ceremony);
    document.body.classList.add('master-cycle-ceremony-open');
    requestAnimationFrame(()=>ceremony.classList.add('is-visible'));
    ceremony.querySelector('.master-cycle-continue').focus({preventScroll:true});
    return ceremony;
  }

  function playMasterUnlock(card,delay=0){
    if(!card)return;
    setTimeout(()=>{
      const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(!reduce){
        card.classList.remove('master-unlock');
        void card.offsetWidth;
        card.classList.add('master-unlock');
        setTimeout(()=>card.classList.remove('master-unlock'),3000);
      }
      buildMasterCycleCeremony();
    },delay);
  }

  function runPendingCeremonies(){
    const realmSlugs=pendingUnlockRealms.splice(0);
    const master=pendingMasterUnlock;
    pendingMasterUnlock=false;
    realmSlugs.forEach((slug,index)=>{
      const card=[...q('#realms').querySelectorAll('[data-event-slug]')].find(node=>node.dataset.eventSlug===slug);
      playRealmUnlock(card,index*420);
    });
    if(master)playMasterUnlock(q('#realms').querySelector('[data-master-cycle="unlocked"]'),realmSlugs.length*420+350);
  }

  // A redeemed invitation always shows its next step; the server controls
  // whether the Purchase Ticket action is enabled.
  function credentialActions(x,link){
    const event=x.event;
    const eventName=esc(event.name);
    const explore='<a class="button ghost passport-explore-cta" href="'+esc(event.routes.event)+'">Explore the Realm</a>';
    const redeemed=(x.invitation?.status==='redeemed'||x.memberAccess)&&!x.ticket;
    if(redeemed){
      const allowed=x.purchaseAvailable===true;
      const statusId='passport-purchase-help-'+esc(event.slug);
      const purchase='<button type="button" class="button passport-purchase-cta"'+
        (allowed?' data-purchase-event="'+esc(event.slug)+'"':' disabled aria-disabled="true" aria-describedby="'+statusId+'"')+
        ' aria-label="Purchase '+eventName+' ticket">Purchase Ticket</button>';
      const explanation=allowed
        ? (event.eventId==='aureva-2026'?'Choose your ticket and optional add-ons together in secure checkout, or select the AUREVA VIP Pass.':'Choose your ticket and optional add-ons together in secure checkout.')
        : 'Ticket sales have not opened yet. Your redeemed invitation is saved.';
      return '<div class="passport-card-actions passport-card-actions--purchase">'+purchase+explore+'</div>'+
        '<p class="passport-purchase-message" id="'+statusId+'" role="status" aria-live="polite">'+explanation+'</p>';
    }
    if(x.ticket&&['paid','checked_in'].includes(x.ticket.status)&&
        typeof link==='string'&&link.startsWith('/ticket?token=')){
      const upgrade=x.vipUpgrade?.state==='available'&&event.eventId==='aureva-2026'?'<a class="button ghost passport-vip-upgrade" href="'+esc(link.replace('/ticket?','/ticket/addons?'))+'">Upgrade to VIP · '+esc(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(x.vipUpgrade.priceCents/100))+'</a>':'';
      return '<div class="passport-card-actions passport-card-actions--ticket">'+
        '<a class="button passport-ticket-cta" href="'+esc(link)+'">Open Digital Ticket</a>'+upgrade+explore+'</div>';
    }
    return '<div class="passport-card-actions">'+explore+'</div>';
  }

  function nativeDocumentActions(x,url){
    if(!(x.nativeDocumentWallet?.apple||x.nativeDocumentWallet?.google)||typeof url!=='string'||!url.startsWith('/api/passport/purchase-document?'))return '';
    const query=new URL(url,location.origin).searchParams;
    if(!query.has('kind'))query.set('kind','receipt');
    const route='/api/passport/purchase-wallet?'+query.toString();
    return '<div class="passport-native-wallet-actions">'+
      (x.nativeDocumentWallet.apple===true?'<a class="button ghost" href="'+esc(route)+'">Add to Apple Wallet</a>':'')+
      (x.nativeDocumentWallet.google===true?'<button class="button ghost" type="button" data-google-document="'+esc(route)+'">Add to Google Wallet</button>':'')+'</div>';
  }
  async function saveGoogleDocument(button){
    button.disabled=true;
    const status=button.closest('.passport-purchase-documents')?.querySelector('[data-wallet-document-status]');
    try{
      const path=new URL(button.dataset.googleDocument,location.origin);
      if(path.origin!==location.origin||path.pathname!=='/api/passport/purchase-wallet')throw Error('Invalid document.');
      const response=await fetch(path.pathname,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(path.searchParams))});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Unable to save. Download the PDF instead.');
      const target=new URL(data.url);
      if(target.origin!=='https://pay.google.com'||!target.pathname.startsWith('/gp/v/save/'))throw Error('Wallet link unavailable.');
      location.assign(target.href);
    }catch(error){if(status)status.textContent=error.message||'Wallet unavailable. Use the PDF.';}
    finally{button.disabled=false;}
  }

  // Separate the realm and tier into real flex items: no incidental word spacing.
  function vipSeal(name,compact=false,trigger=''){
    const label='<span class="vip-seal-realm">'+esc(name)+'</span> <span class="vip-seal-tier">VIP PASS</span>';
    // The genuine AUREVA card already has an approved purchase layout. Keep
    // its original seal box and inline copy; only previews use the larger seal.
    if(compact)return '<p class="vip-credential-seal vip-credential-seal--compact tx-meta-label"><span aria-hidden="true">✦</span><span>'+label+'</span>'+trigger+'</p>';
    return '<p class="vip-credential-seal tx-meta-label"><span class="vip-seal-star" aria-hidden="true">✦</span>'+label+trigger+'</p>';
  }

  // Signature controls carry display-only fields already authorized by this Passport.
  // No ticket token, ticket ID, private venue, redemption link or new entitlement.
  function signatureControl(event,guest,preview,entitlements=[],lateSigned=false){
    const drinks=entitlements.find(a=>a.addonType==='drink_package');
    const late=entitlements.find(a=>a.addonType==='late_stay');
    const remaining=drinks?.creditsRemaining,purchased=drinks?.creditsPurchased;
    const drinkText=preview?'Sample drink package':Number.isInteger(remaining)&&Number.isInteger(purchased)&&remaining>=0&&remaining<=purchased
      ?remaining+' of '+purchased+' credits remaining':'Drink package included · check your ticket for balance';
    const lateText=preview?'Sample Late Checkout':lateSigned
      ?(late?.departureTime?'Included · '+late.departureTime:'Included · agreement recorded')
      :'Included · agreement required';
    const fields={name:event.name,guest,start:event.startsAt,end:event.endsAt,timezone:event.timezone,drinks:drinkText,late:lateText,
      venue:preview?'Not applicable · design preview':'Private venue details are available on your authorized ticket',preview:String(preview)};
    const attrs=Object.entries(fields).map(([key,value])=>' data-vip-'+key+'="'+esc(value)+'"').join('');
    if(!preview)return '<button type="button" class="vip-seal-trigger" aria-label="Open '+esc(event.name)+' VIP Signature" title="Open VIP Signature" data-vip-signature-open aria-haspopup="dialog"'+attrs+'></button>';
    return '<button type="button" class="button ghost vip-signature-open" data-vip-signature-open aria-haspopup="dialog"'+attrs+'>Open VIP Signature</button>';
  }

  function renderVipDemoCard(event){
    const cls=realmClass(event.realm),meta=window.WildOnesBrand?.meta(event.realm);
    return '<article class="passport-card" data-event-slug="'+esc(event.slug)+'" data-brand-realm="'+esc(event.realm)+'" data-passport-state="active" data-pass-type="vip" data-demo-ticket="true"><div class="passport-card-topline"><span class="passport-roman">'+esc(meta?.roman||'•')+'</span><span class="passport-credential-label tx-meta-label">DEMO REALM CREDENTIAL</span><span class="realm-chip tx-meta-label '+cls+'">'+esc(meta?.sub||event.realm)+'</span></div><img class="passport-card-logo" src="'+esc(window.WildOnesBrand.asset(event.realm))+'" alt="'+esc(window.WildOnesBrand.label(event.realm))+'" width="768" height="768" loading="eager" decoding="async"><h2 class="realm-key tx-card-title '+cls+'">'+esc(event.name)+'</h2><strong class="passport-state tx-meta-label">VIP TICKET · DEMO</strong><p class="passport-card-tagline tx-body">'+esc(event.copy.tagline)+'</p>'+vipSeal(event.name)+'<div class="passport-ticket-meta"><div><span class="tx-meta-label">ADMISSION</span><strong>VIP · Preview</strong></div><div><span class="tx-meta-label">WAIVER</span><strong>Not applicable</strong></div></div><div class="passport-entitlements"><span class="tx-meta-label">SAMPLE ADD-ONS</span><div class="passport-entitlement-list"><em class="tx-meta-label">drink package</em><em class="tx-meta-label">late stay</em></div></div><div class="passport-card-actions passport-card-actions--ticket"><button type="button" class="button" disabled>Demo ticket · Not valid for entry</button></div>'+signatureControl(event,vipDemoGuest,true)+'</article>';
  }

  function renderVipWalletPass(event,guest){
    const meta=window.WildOnesBrand?.meta(event.realm);
    let date='Date to be confirmed';
    if(Number.isFinite(Date.parse(event.startsAt))){
      try{date=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:event.timezone||'Pacific/Honolulu'}).format(new Date(event.startsAt));}catch{}
    }
    return '<article class="vip-wallet-demo-pass" data-brand-realm="'+esc(event.realm)+'" data-demo-wallet-pass="true"><header class="vip-wallet-demo-top"><span class="vip-wallet-demo-brand">ENTER WILD ONES</span><span class="vip-wallet-demo-badge">DEMO</span></header><div class="vip-wallet-demo-art"><img src="'+esc(window.WildOnesBrand.asset(event.realm))+'" alt="'+esc(window.WildOnesBrand.label(event.realm))+'" width="384" height="384" loading="lazy" decoding="async"></div><p class="vip-wallet-demo-realm">'+esc(meta?.sub||event.realm)+'</p><h3>'+esc(event.name)+'</h3>'+vipSeal(event.name)+'<dl class="vip-wallet-demo-info"><div><dt>GUEST</dt><dd>'+esc(guest)+'</dd></div><div><dt>DATE · HST</dt><dd>'+esc(date)+'</dd></div><div><dt>ADMISSION</dt><dd>VIP preview</dd></div><div><dt>EXTRAS</dt><dd>Sample add-ons</dd></div></dl><div class="vip-wallet-demo-nonscan"><strong>NOT SCANNABLE</strong><span>Design preview · No admission or Wallet issuance</span></div></article>';
  }

  function syncVipDemoWallet(){
    const panel=q('#vipDemoWalletPanel'),grid=q('#vipDemoWalletGrid');
    if(!panel||!grid)return;
    const visible=vipDemoAllowed&&vipDemoActive;
    panel.hidden=!visible;
    grid.innerHTML=visible?records.map(x=>renderVipWalletPass(x.event,vipDemoGuest)).join(''):'';
  }

  function syncVipDemoControls(){
    const controls=q('#vipDemoControls'),toggle=q('#vipDemoToggle'),notice=q('#vipDemoNotice');
    if(!controls||!toggle||!notice)return;
    controls.hidden=!vipDemoAllowed;
    toggle.textContent=vipDemoActive?'Exit VIP Demo':'Preview All 4 VIP Tickets';
    toggle.setAttribute('aria-pressed',String(vipDemoActive));
    notice.hidden=!vipDemoActive;
    syncVipDemoWallet();
    toggle.onclick=()=>{
      if(!vipDemoAllowed)return;
      vipDemoActive=!vipDemoActive;
      syncVipDemoControls();
      render(vipDemoActive?'cycle':selectedRealm);
    };
  }

  function render(selected='cycle'){
    selectedRealm=selected;
    window.WildOnesBrand?.set({realm:selected});
    q('#realmFilter').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.realm===selected)));
    const visible=records.filter(x=>selected==='cycle'||x.event.realm===selected);
    if(!visible.length){q('#realms').innerHTML='<div class="passport-empty">No realm records are available for this view yet.</div>';return;}
    const realmCards=visible.map(x=>{
      if(vipDemoAllowed&&vipDemoActive)return renderVipDemoCard(x.event);
      const e=x.event,state=stateInfo(x);
      const active=x.ticket&&['paid','checked_in'].includes(x.ticket.status);
      const link=active&&typeof x.ticket.ticketUrl==='string'&&x.ticket.ticketUrl.startsWith('/ticket?token=')?x.ticket.ticketUrl:e.routes.event;
      const cls=realmClass(e.realm),meta=window.WildOnesBrand?.meta(e.realm);
      const ticketMeta=x.ticket?'<div class="passport-ticket-meta"><div><span class="tx-meta-label">ADMISSION</span><strong>'+esc(x.ticket.ticketId)+'</strong></div><div><span class="tx-meta-label">WAIVER</span><strong>'+(x.waiverSigned?'Recorded':'Required before entry')+'</strong></div></div>':'';
      const invitationMeta=x.invitation&&x.invitation.status==='redeemed'&&!x.ticket?'<div class="passport-access-note"><span class="tx-meta-label">ACCESS</span><strong>Invitation redeemed'+(x.commissioningAccess?' · Commissioning access':'')+'</strong></div>':'';
      const activeEntitlements=(Array.isArray(x.entitlements)?x.entitlements:[]).filter(a=>a.status==='active');
      const validDocumentUrl=value=>typeof value==='string'&&value.startsWith('/api/passport/purchase-document?');
      // Preserve the existing AUREVA gold credential for active holders of both
      // benefits. A downloadable VIP document has stricter, server-verified payment eligibility.
      const vipDownload=Boolean(active&&validDocumentUrl(x.vipDocumentUrl));
      const vip=Boolean(active&&(vipDownload||(e.eventId==='aureva-2026'&&['drink_package','late_stay'].every(type=>activeEntitlements.some(a=>a.addonType===type)))));
      const vipLabel=vip?vipSeal(e.name,e.realm==='light',signatureControl(e,vipDemoGuest,false,activeEntitlements,x.lateWaiverSigned===true)):'';
      const receipts=(Array.isArray(x.receipts)?x.receipts:[]).filter(r=>validDocumentUrl(r.url));
      const downloadButtons=(vipDownload||receipts.length)?'<div class="passport-purchase-documents"><h3 class="tx-meta-label">MY PURCHASE DOCUMENTS</h3>'+
        (vipDownload?'<a class="button ghost passport-vip-download" href="'+esc(x.vipDocumentUrl)+'" download>Download gold VIP ticket (PDF)</a><p class="passport-doc-note">Entry requires the live, waiver-protected QR code in your digital ticket.</p>'+nativeDocumentActions(x,x.vipDocumentUrl):'')+
        receipts.map(r=>'<div class="passport-receipt-row"><p><strong>'+esc(r.kind==='admission'?'Admission receipt':r.kind==='vip_upgrade'?'VIP upgrade receipt':'Add-on receipt')+'</strong><span>'+esc(r.amount)+' · '+esc(r.state)+'</span><span>'+esc(r.purchasedAt)+'</span></p><a class="button ghost passport-receipt-download" href="'+esc(r.url)+'" download aria-label="'+esc('Download receipt '+r.reference)+'">Download PDF</a>'+nativeDocumentActions(x,r.url)+'</div>').join('')+'<p data-wallet-document-status role="status" aria-live="polite"></p></div>':'';

      const entitlementBlock=activeEntitlements.length?'<div class="passport-entitlements"><span class="tx-meta-label">ADD-ONS</span><div class="passport-entitlement-list">'+activeEntitlements.map(a=>'<em class="tx-meta-label">'+esc(String(a.addonType).replaceAll('_',' '))+'</em>').join('')+'</div></div>':'';
      const actions=credentialActions(x,link);
      return '<article class="passport-card" data-event-slug="'+esc(e.slug)+'" data-brand-realm="'+esc(e.realm)+'" data-passport-state="'+esc(state.kind)+'" data-pass-type="'+(vip?'vip':'standard')+'"><div class="passport-card-topline"><span class="passport-roman">'+esc(meta?.roman||'•')+'</span><span class="passport-credential-label tx-meta-label">DIGITAL REALM CREDENTIAL</span><span class="realm-chip tx-meta-label '+cls+'">'+esc(meta?.sub||e.realm)+'</span></div><img class="passport-card-logo" src="'+esc(window.WildOnesBrand.asset(e.realm))+'" alt="'+esc(window.WildOnesBrand.label(e.realm))+'" width="768" height="768" loading="eager" decoding="async"><h2 class="realm-key tx-card-title '+cls+'">'+esc(e.name)+'</h2><strong class="passport-state tx-meta-label">'+esc(state.label)+'</strong><p class="passport-card-tagline tx-body">'+esc(e.copy.tagline)+'</p>'+vipLabel+ticketMeta+invitationMeta+entitlementBlock+actions+downloadButtons+'</article>';
    });
    if(selected==='cycle'){
      const demo=vipDemoAllowed&&vipDemoActive;
      const master=masterCycleCard(demo);
      const unlocked=records.length>=4&&records.every(x=>completedRealm(x));
      // Keep demo-only master credential after the four tickets; genuine unlocks keep their original ordering.
      if(unlocked&&!demo)realmCards.unshift(master);else realmCards.push(master);
    }
    q('#realms').innerHTML=realmCards.join('');
    q('#realms').querySelectorAll('[data-purchase-event]').forEach(button=>button.addEventListener('click',()=>openPurchase(button.dataset.purchaseEvent,button)));
    q('#realms').querySelectorAll('[data-google-document]').forEach(button=>button.addEventListener('click',()=>saveGoogleDocument(button)));
    if(selected==='cycle'&&!vipDemoActive)requestAnimationFrame(runPendingCeremonies);
  }

  function updateWallet(d){
    q('#rewardWallet')?.remove();
    if(d.benefits===undefined)return;
    const panel=document.createElement('section');
    panel.id='rewardWallet';panel.setAttribute('aria-label','Rewards wallet');
    panel.style.cssText='text-align:left;padding:1rem;border:1px solid #ad905866;border-radius:16px;margin:1rem 0';
    const add=(tag,text,parent=panel)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n};
    add('h3','Rewards wallet');
    const items=d.benefits||[],cycle=d.membership?.rewards;
    const other=[...(cycle?.credits||[]).map(r=>({label:'$'+(r.amount_cents/100).toFixed(2)+' admission credit',status:r.state})),
      ...(cycle?.endorsements||[]).map(r=>({label:'Guest endorsement',status:r.state}))];
    const all=[...items,...other];
    if(!d.benefits)add('p','Event rewards temporarily unavailable.');
    else if(!all.length)add('p','Your event rewards will appear here when earned.');
    if(all.length)add('p',all.length+' earned · '+all.filter(x=>x.status==='available').length+' available · '+all.filter(x=>['redeemed','claimed'].includes(x.status)).length+' redeemed');
    for(const x of all){
      const row=add('div','');row.style.cssText='padding:.9rem 0;border-top:1px solid #ad905866';
      add('strong',[x.event,x.label,x.item].filter(Boolean).join(' · '),row);
      const status=add('p',({pickup:'Ready for pickup · Show ID to staff',processing:'Processing · Contact staff if this persists',claimed:'Redeemed'})[x.status]||x.status,row);
      status.setAttribute('role','status');
      if(x.earned)add('small','Earned '+new Date(x.earned).toLocaleDateString('en-US',{timeZone:'Pacific/Honolulu'}),row);
      if(!x.kind||x.status!=='available')continue;
      add('p',({vip:'Priority service only. Paid add-ons are separate.',merch:'Reserve now and collect at the event.',admission:'Requires a redeemed invitation, open sales and remaining capacity. Waivers still apply.'})[x.kind],row);
      const btn=add('button',x.kind==='merch'?'Reserve pickup':'Redeem reward',row);
      btn.type='button';btn.className='button';
      btn.onclick=async()=>{
        if(!confirm('Claim '+x.label+' for '+x.event+'?'))return;
        btn.disabled=true;
        try{
          const response=await fetch('/api/passport/benefit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:x.eventId,kind:x.kind})});
          const result=await response.json();
          if(!response.ok||!result.ok)throw Error(result.error||'Check your wallet before retrying.');
          status.textContent='Claim recorded. Refreshing your wallet…';
          if(loadPromise)await loadPromise;
          await load();
        }catch(e){status.textContent=e.message;btn.disabled=false}
      };
    }
    (q('#passportLoyalty')||q('#cycleNodes')).after(panel);
  }

  function updateLoyalty(value,awards){
    q('#passportLoyalty')?.remove();
    if(value===undefined)return;
    const panel=document.createElement('section');
    panel.id='passportLoyalty';
    panel.style.cssText='margin:1rem 0;padding:1rem;border:1px solid #ad905866;border-radius:16px;text-align:left';
    const line=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;panel.append(el);return el};
    const gold=awards?.find(a=>a.tier==='Champion');
    if(gold){
      const seal=line('div','✦  CHAMPION  ✦');
      seal.style.cssText='display:inline-block;padding:.5rem 1rem;border:2px solid #ffea9d;background:linear-gradient(120deg,#bc852d,#fff1b2,#dfa946);color:#261901;border-radius:2rem;letter-spacing:.14em;font-weight:800';
      line('p','Lifetime gold badge · Earned '+new Date(gold.earnedAt).toLocaleDateString('en-US',{timeZone:'Pacific/Honolulu'}));
    }
    panel.setAttribute('aria-label','Loyalty rewards');
    if(!value)line('p','Loyalty score temporarily unavailable.');
    else{
      const {tier,score,spend,attendance,recent}=value;
      line('strong','Loyalty · '+tier+' · '+score+' / 100');
      const bar=line('progress',score+'%');
      bar.max=100;bar.value=score;bar.setAttribute('aria-label','Loyalty points');
      bar.style.cssText='display:block;width:100%;margin:.6rem 0;accent-color:#edc782';
      const next=value.next;
      line('div',next?next.points+' more point'+(next.points===1?'':'s')+' to '+next.tier:'Highest tier reached');
      if(value.benefit)line('p',value.benefit);
      if(value.presale)line('p','Your tier qualifies for early access on eligible sales.');
      const latest=awards?.find(a=>a.tier===tier);
      if(latest&&Date.now()-latest.earnedAt<7*86400000)line('p','Congratulations! You unlocked '+tier+'.').setAttribute('role','status');
      line('small','Purchases '+spend+'/40 · Attendance '+attendance+'/40 · Recent activity '+recent+'/20');
    }
    const when=t=>new Date(t).toLocaleString('en-US',{timeZone:'Pacific/Honolulu',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' HST';
    for(const r of records){
      if(!r.saleWindow||r.ticket)continue;
      const w=r.saleWindow;
      line('p',r.event.name+' · '+(w.phase==='waiting'?w.access+' access starts '+when(w.early):r.purchaseAvailable?'Your early access is open':w.access+' window in progress')+' · General sale '+when(w.general));
    }
    q('#cycleNodes').after(panel);
  }

  function updateCycle(cycle){
    const total=Math.max(Number(cycle?.total)||records.length||4,1);
    const completed=Math.min(Math.max(Number(cycle?.completed)||0,0),total);
    const pct=Math.max(0,Math.min(100,(completed/total)*100));
    q('#cycleFraction').textContent=completed+' / '+total;
    q('#cycleFill').style.width=pct+'%';
    q('#cycleTrack').setAttribute('aria-valuemax',String(total));
    q('#cycleTrack').setAttribute('aria-valuenow',String(completed));
    q('#cycleNodes').innerHTML=records.map(cycleNode).join('');
  }

  function stopRefresh(abort=false){
    if(refreshTimer!==null)clearTimeout(refreshTimer);
    refreshTimer=null;
    if(abort){
      // Invalidating the request also protects against a late response after
      // sign-out or a page restored from the browser's back/forward cache.
      loadSequence++;
      loadController?.abort();
      loadController=null;
      loadPromise=null;
      lastLoadStarted=0;
    }
  }

  function canRefresh(){
    return pageActive&&!signingOut&&document.visibilityState!=='hidden';
  }

  function awaitingTicket(){
    return records.some(x=>!x.ticket&&(x.invitation?.status==='fulfilled'||
      (x.invitation?.status==='redeemed'&&x.purchaseAvailable===true)));
  }

  function scheduleRefresh(){
    stopRefresh();
    if(!canRefresh()||!activeUserId||!awaitingTicket()||Date.now()>=refreshDeadline)return;
    refreshTimer=setTimeout(()=>{
      refreshTimer=null;
      if(canRefresh()&&Date.now()<refreshDeadline)load();
    },Math.min(refreshInterval,refreshDeadline-Date.now()));
  }

  function resumeRefresh(){
    if(!canRefresh())return;
    refreshDeadline=Date.now()+refreshWindow;
    stopRefresh();
    // Focus, visibilitychange and pageshow can arrive together. Share one
    // request and keep one timer rather than creating parallel polling loops.
    if(loadPromise)return;
    if(Date.now()-lastLoadStarted<1000){scheduleRefresh();return;}
    load();
  }

  function focusedCredentialAction(){
    const focused=document.activeElement;
    const card=focused?.closest?.('[data-event-slug]');
    if(!card||!q('#realms').contains(focused))return null;
    const kind=focused.matches('.passport-purchase-cta')?'purchase':
      focused.matches('.passport-ticket-cta')?'ticket':
      focused.matches('.passport-explore-cta')?'explore':focused.matches('.vip-signature-open')?'signature':null;
    return kind?{slug:card.dataset.eventSlug,kind}:null;
  }

  function restoreCredentialFocus(focus){
    if(!focus)return;
    const card=[...q('#realms').querySelectorAll('[data-event-slug]')].find(x=>x.dataset.eventSlug===focus.slug);
    const selector=focus.kind==='signature'?'.vip-signature-open':focus.kind==='explore'?'.passport-explore-cta':
      '.passport-purchase-cta:not([disabled]), .passport-ticket-cta, .passport-explore-cta';
    card?.querySelector(selector)?.focus({preventScroll:true});
  }

  function applyPassport(d){
    const userId=String(d.user.userId||d.user.email||'wild-one');
    const newlyPurchased=userId===activeUserId&&d.realms.some(next=>next.ticket?.status==='paid'&&
      records.some(previous=>previous.event.slug===next.event.slug&&!previous.ticket));
    const snapshot=JSON.stringify({user:d.user,benefits:d.benefits,awards:d.awards,loyalty:d.loyalty,cycle:d.cycle,realms:d.realms,membership:d.membership,legacyRecognition:d.legacyRecognition,passwordEnrollmentAvailable:d.passwordEnrollmentAvailable,passwordEnabled:d.passwordEnabled,passwordSet:d.passwordSet,emailSettings:d.emailSettings,adminVipPreviewAvailable:d.adminVipPreviewAvailable});
    const progress=d.cycle.completed+' of '+d.cycle.total+' realms completed · your cycle updates automatically';
    q('#progress').setAttribute('aria-live','polite');
    q('#progress').textContent=(newlyPurchased?'Ticket purchased. Your digital ticket is ready. ':'')+progress;
    // An unchanged response must not replace controls or disturb keyboard focus.
    if(snapshot===renderedSnapshot)return;
    const focused=focusedCredentialAction();
    if(activeUserId&&userId!==activeUserId){selectedRealm='cycle';closeSettings(false);settingsData=null;vipDemoActive=false;}
    vipDemoAllowed=d.adminVipPreviewAvailable===true;
    if(!vipDemoAllowed)vipDemoActive=false;
    if(!activeUserId&&vipDemoAllowed&&/(?:^|[?&])vipPreview=1(?:&|$)/.test(location.search||''))vipDemoActive=true;
    activeUserId=userId;
    records=d.realms;member=d.membership||null;
    vipDemoGuest=d.user.preferredName||d.user.fullName||'Wild One';
    syncVipDemoControls();
    syncSettings(d);
    const endorsementForm=q('#endorsementForm'),endorsementEvent=q('#endorsementEvent');
    const openEvents=d.realms.filter(r=>r.event.ticketSalesOpen&&Date.parse(r.event.startsAt)>Date.now());
    const canEndorse=Boolean(member?.complete&&member.rewards?.endorsements?.some(r=>r.state==='available'||r.state==='reserved')&&openEvents.length);
    endorsementForm.hidden=!canEndorse;
    const selectedEndorsement=endorsementEvent.value;
    endorsementEvent.replaceChildren(...openEvents.map(r=>{const option=document.createElement('option');option.value=r.event.eventId;option.textContent=r.event.name;return option;}));
    if(openEvents.some(r=>r.event.eventId===selectedEndorsement))endorsementEvent.value=selectedEndorsement;
    const historical=q('#legacyRecognition'),historicalDate=q('#legacyRecognitionDate');
    const recognition=d.legacyRecognition;
    const checkInTime=Date.parse(recognition?.checkedInAt||'');
    const showRecognition=recognition?.founding===true&&recognition.eventId==='nocturne-2026-09-06'&&Number.isFinite(checkInTime);
    if(historical){historical.hidden=!showRecognition;if(historicalDate)historicalDate.textContent=showRecognition?'Checked in '+new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(new Date(checkInTime))+' HST':'';}
    const membershipCard=q('#membershipCredential');
    if(membershipCard){membershipCard.hidden=!member;membershipCard.dataset.tier=member?.tier||'';q('#membershipTier').textContent=member?.tier||'';q('#foundingCredential').hidden=!member?.founding||showRecognition;q('#membershipDetail').textContent=member?.complete?('Master Cycle completed · '+(member.rewards?.credits?.some(x=>x.state==='available')?'$20 admission credit available':'$20 reward '+(member.rewards?.credits?.[0]?.state||'pending'))+' · endorsement '+(member.rewards?.endorsements?.[0]?.state||'pending')):member?.grandfatheredNight?'Founding NOCTURNE 2026 attendance counts toward your first Master Cycle.':member?.trusted?'Verified member · direct purchase access when sales open.':'Attend your first event to unlock member access.';}
    renderedSnapshot=snapshot;
    detectCompletionTransitions(activeUserId);
    login.hidden=true;account.hidden=false;
    returnFromVerification(d);
    q('#welcome').textContent='Welcome, '+(d.user.preferredName||d.user.fullName||'Wild One')+'.';
    updateCycle(d.cycle);
    updateLoyalty(d.loyalty,d.awards);
    updateWallet(d);
    const filters=[{realm:'cycle',name:'All Realms'},...records.map(x=>x.event)];
    const nextFilters=JSON.stringify(filters.map(e=>[e.realm,e.name]));
    if(nextFilters!==filterSnapshot){
      filterSnapshot=nextFilters;
      q('#realmFilter').replaceChildren(...filters.map(e=>{const b=document.createElement('button');b.type='button';b.dataset.realm=e.realm;b.className='realm-chip tx-meta-label '+realmClass(e.realm);b.textContent=e.name;b.onclick=()=>render(e.realm);return b;}));
    }
    if(selectedRealm!=='cycle'&&!records.some(x=>x.event.realm===selectedRealm))selectedRealm='cycle';
    render(selectedRealm);
    restoreCredentialFocus(focused);
  }

  function clearAccount(){closeSettings(false);settingsData=null;try{sessionStorage.removeItem('wildones-passport-settings-return');}catch{}
    try{localStorage.removeItem('wildones-wallet-offline-v1');}catch{}
    q('#endorsementForm').hidden=true;q('#endorsementEmail').value='';q('#endorsementPermission').checked=false;
    q('#passwordEnroll').hidden=true;q('#newPassportPassword').value='';q('#confirmPassportPassword').value='';
    member=null;if(q('#membershipCredential'))q('#membershipCredential').hidden=true;
    if(q('#legacyRecognition'))q('#legacyRecognition').hidden=true;
    if(q('#legacyRecognitionDate'))q('#legacyRecognitionDate').textContent='';
    q('#rewardWallet')?.remove();q('#passportLoyalty')?.remove();
    records=[];activeUserId='';renderedSnapshot='';filterSnapshot='';selectedRealm='cycle';
    vipDemoActive=false;vipDemoAllowed=false;vipDemoGuest='Wild One';syncVipDemoControls();
    pendingUnlockRealms=[];pendingMasterUnlock=false;refreshDeadline=0;
    q('#realms').replaceChildren();q('#realmFilter').replaceChildren();
    account.hidden=true;login.hidden=false;
  }

  function load(){
    if(loadPromise)return loadPromise;
    if(!canRefresh())return Promise.resolve();
    stopRefresh();
    lastLoadStarted=Date.now();
    const sequence=++loadSequence;
    const controller=new AbortController();
    loadController=controller;
    const timeout=setTimeout(()=>controller.abort(),requestTimeout);
    const pending=(async()=>{
      try{
        const r=await fetch('/api/passport',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
        if(sequence!==loadSequence||signingOut)return;
        // Authentication expiry must clear the credential even if an upstream
        // response has an empty or non-JSON body.
        if(r.status===401){clearAccount();await security();return;}
        const d=await r.json();
        if(sequence!==loadSequence||signingOut)return;
        if(d.authenticated===false){clearAccount();await security();return;}
        if(!r.ok||d.authenticated!==true||!d.user||!d.cycle||!Array.isArray(d.realms))
          throw new Error('Your Passport is temporarily unavailable. Please refresh.');
        applyPassport(d);
      }catch(e){
        if(sequence!==loadSequence||signingOut)return;
        if(activeUserId){
          q('#progress').textContent='Your Passport could not refresh. Your current credential is still shown.';
        }else{
          login.hidden=false;
          status.textContent=e.name==='AbortError'?'Your Passport took too long to load. Please refresh.':
            e.message||'Passport could not load. Please refresh.';
        }
      }finally{
        clearTimeout(timeout);
        if(loadPromise===pending){loadPromise=null;loadController=null;scheduleRefresh();}
      }
    })();
    loadPromise=pending;
    return pending;
  }

  q('#passportLoginForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!e.currentTarget.reportValidity())return;
    const b=q('#send');b.disabled=true;
    try{
      await security();const token=widget!==null&&api()?api().getResponse(widget):'';
      if(!token)throw new Error('Complete the security verification before requesting your sign-in link.');
      status.textContent='Sending your secure sign-in link...';
      const r=await fetch('/api/passport/request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:q('#email').value.trim(),turnstileToken:token})}),d=await r.json();
      if(!r.ok)throw new Error(d.error||'Sign-in request failed.');
      // A successful request always leads to the same confirmation page, without
      // disclosing whether the supplied email belongs to an active Passport.
      window.location.assign('/passport/check-email');
    }catch(e){status.textContent=e.message||'Sign-in request failed.';}
    finally{b.disabled=false;if(api()&&widget!==null)api().reset(widget);}
  });

  q('#passwordSignIn').addEventListener('click',async e=>{
    const button=e.currentTarget,email=q('#email'),password=q('#passportPassword');if(!email.reportValidity()||!password.value)return;button.disabled=true;q('#send').disabled=true;
    try{await security();const token=widget!==null&&api()?api().getResponse(widget):'';if(!token)throw Error('Complete the security verification.');const r=await fetch('/api/passport/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',email:email.value,password:password.value,turnstileToken:token})});const d=await r.json();if(!r.ok)throw Error(d.error||'Sign-in failed.');location.reload();}
    catch(err){status.textContent=err.message||'Sign-in failed.';}finally{password.value='';button.disabled=false;q('#send').disabled=false;if(api()&&widget!==null)api().reset(widget);}
  });
  q('#passportSettingsOpen').addEventListener('click',openSettings);
  q('#passportSettingsBack').addEventListener('click',()=>{if(!settingsBusy&&!passwordBusy&&!verificationBusy)closeSettings();});
  q('#settingsResetEmail').addEventListener('click',()=>{if(!settingsBusy){resetEmailSettings();q('#settingsNewEmail').focus();}});
  q('#changeLoginEmail').addEventListener('submit',async e=>{
    e.preventDefault();
    if(settingsBusy||!settingsData||settingsData.emailSettings!==true)return;
    const form=e.currentTarget;
    if(!form.reportValidity())return;
    const fields=q('#settingsEmailCodes'),action=fields.disabled?'request':'confirm',notice=q('#settingsEmailStatus');
    const email=q('#settingsNewEmail').value.trim(),current=q('#settingsCurrentCode'),next=q('#settingsNewCode');
    if(action==='request'&&email.toLowerCase()===String(settingsData.user.email||'').toLowerCase()){notice.textContent='Enter a different email address.';return;}
    const body=action==='request'?{action,email}:{action,email,current:current.value,next:next.value};
    const controls=['#settingsSendCodes','#settingsConfirmEmail','#settingsResetEmail','#passportSettingsBack'].map(q);
    settingsBusy=true;controls.forEach(x=>x.disabled=true);
    notice.textContent=action==='request'?'Sending verification codes…':'Verifying both codes…';
    try{
      const r=await fetch('/api/passport/change-email',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json();
      if(!r.ok)throw Error(d.error||'Email could not be changed.');
      if(action==='request'){
        fields.hidden=fields.disabled=false;q('#settingsSendCodes').hidden=true;q('#settingsNewEmail').readOnly=true;
        notice.textContent=d.message||'Check both inboxes.';current.focus();
      }else{
        // API clears the verified session and invalidates old login-address versions.
        signingOut=true;stopRefresh(true);clearAccount();signingOut=false;
        q('#email').value=email;status.textContent='Email changed. Sign in using your new address.';
        await security();q('#email').focus();
      }
    }catch(error){notice.textContent=error.message||'Refresh your Passport before retrying.';}
    finally{settingsBusy=false;controls.forEach(x=>x.disabled=false);if(action==='confirm'){current.value='';next.value='';}}
  });
  q('#settingsVerifyPassword').addEventListener('click',async()=>{
    if(!settingsData?.passwordEnabled||verificationBusy)return;
    const button=q('#settingsVerifyPassword'),msg=q('#passwordEnrollStatus');
    button.disabled=true;verificationBusy=true;
    try{
      settingsVerifyReady=true;q('#passwordVerifyForm').hidden=false;button.hidden=true;
      const config=await turnstileReady();
      if(config.passwordEnabled!==true)throw Error('Password sign-in is not available.');
      if(settingsWidget===null)settingsWidget=renderSecurity('#passwordVerifyWidget',config);
      msg.textContent='Complete security verification, then send your link.';
      q('#passwordVerifySend').focus();
    }catch(error){settingsVerifyReady=false;q('#passwordVerifyForm').hidden=true;button.hidden=false;msg.textContent=error.message;}
    finally{verificationBusy=false;button.disabled=false;}
  });
  q('#passwordVerifyForm').addEventListener('submit',async e=>{
    e.preventDefault();
    if(verificationBusy||!settingsData?.passwordEnabled)return;
    const button=q('#passwordVerifySend'),msg=q('#passwordEnrollStatus'),email=settingsData.user.email;
    verificationBusy=true;button.disabled=true;q('#passportSettingsBack').disabled=true;
    try{
      const token=settingsWidget!==null&&api()?api().getResponse(settingsWidget):'';
      if(!token)throw Error('Complete the security verification first.');
      const r=await fetch('/api/passport/request',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,turnstileToken:token})}),d=await r.json();
      if(!r.ok)throw Error(d.error||'Verification link could not be requested.');
      try{sessionStorage.setItem('wildones-passport-settings-return','1');}catch{}
      msg.textContent='Check your current inbox. Open the one-time sign-in link, then return to Passport Settings to set your password.';
    }catch(error){msg.textContent=error.message;}
    finally{verificationBusy=false;button.disabled=false;q('#passportSettingsBack').disabled=false;if(settingsWidget!==null&&api())api().reset(settingsWidget);}
  });
  q('#passwordEnroll').addEventListener('submit',async e=>{
    e.preventDefault();
    if(passwordBusy||!settingsData?.passwordEnabled||!settingsData.passwordEnrollmentAvailable)return;
    const form=e.currentTarget,button=q('#settingsSavePassword'),a=q('#newPassportPassword'),b=q('#confirmPassportPassword'),msg=q('#passwordEnrollStatus');
    if(!form.reportValidity())return;
    if(a.value!==b.value){msg.textContent='Passwords do not match.';b.focus();return;}
    passwordBusy=true;button.disabled=true;q('#passportSettingsBack').disabled=true;
    msg.textContent='Saving your password…';
    try{
      const r=await fetch('/api/passport/password',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'enroll',password:a.value})}),d=await r.json();
      if(!r.ok)throw Error(d.error||'Password could not be saved.');
      syncSettings({...settingsData,passwordSet:true,passwordEnrollmentAvailable:false});
      msg.textContent='Password saved. You can sign in using your email and password.';
      renderedSnapshot='';await load();
    }catch(error){msg.textContent=error.message||'Password could not be saved.';}
    finally{a.value='';b.value='';passwordBusy=false;button.disabled=false;q('#passportSettingsBack').disabled=false;}
  });
  q('#endorsementForm').addEventListener('submit',async e=>{
    e.preventDefault();const b=e.currentTarget.querySelector('button'),msg=q('#endorsementStatus');b.disabled=true;
    try{const r=await fetch('/api/passport/endorsement',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:q('#endorsementEvent').value,email:q('#endorsementEmail').value.trim(),permission:q('#endorsementPermission').checked})}),d=await r.json();if(!r.ok)throw Error(d.error||'Endorsement unavailable.');msg.textContent=d.message;if(d.deliveryAccepted){q('#endorsementEmail').value='';q('#endorsementPermission').checked=false;}await load();}
    catch(err){msg.textContent=err.message;}finally{b.disabled=false;}
  });
  q('#logout').addEventListener('click',async e=>{
    e.currentTarget.disabled=true;
    signingOut=true;stopRefresh(true);
    try{const r=await fetch('/api/passport',{method:'DELETE'});if(!r.ok)throw 0;clearAccount();location.reload();}
    catch{signingOut=false;e.currentTarget.disabled=false;q('#progress').textContent='Sign-out failed. Please try again.';scheduleRefresh();}
  });
  window.addEventListener('focus',resumeRefresh);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden')stopRefresh(true);else resumeRefresh();
  });
  window.addEventListener('pagehide',()=>{pageActive=false;stopRefresh(true);});
  window.addEventListener('pageshow',e=>{
    pageActive=true;
    if(e.persisted){
      // Browser back can restore the disabled "Opening secure ticket access"
      // control. Rebuild it from fresh server data even when that data is unchanged.
      renderedSnapshot='';
      resumeRefresh();
    }
  });
  refreshDeadline=Date.now()+refreshWindow;
  load();
})();

