(() => {
  'use strict';
  const page=document.body.dataset.commandPage||'';
  const eventSelect=document.querySelector('#eventSelect');
  const status=document.querySelector('#commandStatus');
  const refresh=document.querySelector('#commandRefresh');
  const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(c||0)/100);
  const date=v=>{if(!v)return '—';const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleString();};
  const setStatus=(m,e=false)=>{if(status){status.textContent=m;status.classList.toggle('error',e);}};
  const realmClass=realm=>['light','balance','fire','night'].includes(realm)?`realm-${realm}`:'realm-cycle';
  function syncRealm(data){const event=data.event;if(!event)return;document.body.dataset.realm=event.realm||'cycle';if(!eventSelect)return;let chip=document.querySelector('#commandRealmChip');if(!chip){chip=document.createElement('span');chip.id='commandRealmChip';chip.className='realm-chip admin-realm-chip';const field=eventSelect.closest('.field')||eventSelect.parentElement;field?.append(chip);}if(chip){chip.className=`realm-chip ${realmClass(event.realm)} admin-realm-chip`;const meta=window.WildOnesBrand?.meta(event.realm);chip.textContent=meta?.sub||`${event.name} · ${String(event.realm||'').toUpperCase()}`;}}
  async function request(options={}){const {query={},...init}=options;const eventId=eventSelect?.value||new URLSearchParams(location.search).get('eventId')||'';const q=new URLSearchParams({...query,...(eventId?{eventId}:{})});const res=await fetch('/api/admin/readiness?'+q,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{})},...init});const data=await res.json().catch(()=>({}));if(res.status===401){location.replace('/admin');throw new Error('Authentication required.');}if(!res.ok)throw new Error(data.error||`Request failed (${res.status}).`);return data;}
  function populateEvents(data){if(!eventSelect||eventSelect.options.length)return;for(const e of data.events||[]){const o=document.createElement('option');o.value=e.eventId;o.textContent=`${e.name} · ${String(e.realm||'').toUpperCase()}`;eventSelect.append(o);}eventSelect.value=data.event?.eventId||eventSelect.value;}

  // Diagnostic content uses only server-reported states and an explicit allowlist of actions.
  // A recheck or recovery drill never records a manual rehearsal as passed.
  let latestData=null,loadGeneration=0,loading=false;
  const guide={
    'pricing':['Compare each configured tier, add-on and cutoff with approved prices. Replace placeholder or missing values in production configuration. Record owner approval only after comparing the actual amounts.','/admin/launch','Review pricing'],
    'inventory':['Run the historical ticket audit. Resolve unmatched tickets, payments, invitations, pending holds and capacity discrepancies. Commission only the exact approved capacity using the protected confirmation.','/admin/launch','Review inventory','audit'],
    'stripe':['Check the production Stripe key mode and webhook configuration. Verify the endpoint receives signed live events, then use a controlled live payment to confirm fulfillment. Never paste secret values into notes.','/admin/launch','Review Stripe readiness'],
    'database':['Confirm the production database connection and migration status; verify the admission inventory query succeeds. Do not reset or recreate the production database.','/admin/launch','Review configuration'],
    'admin':['Verify the production admin credentials and session signing configuration. Confirm an authorized login and unauthorized-request rejection.','/admin','Open admin sign-in'],
    'passport':['Check Passport session signing configuration, then request a fresh email link for the intended controlled guest.','/admin/passport-identity','Inspect Passport identity'],
    'turnstile':['Check production Turnstile site and secret configuration, hostname allowlist, and form verification. Do not disable the verification gate.','/admin/launch','Review configuration'],
    'email':['Check transactional sender configuration, Resend delivery events and the intended inbox. Confirm a fresh branded invitation and Passport link.','/admin/email','Open email health'],
    'ticketSigning':['Verify production QR and access signing configuration. Test valid and invalid QR access without exposing signing secrets.','/admin/rehearsal','Open rehearsal'],
    'gate':['Verify staff credentials and ticket signing. Scan a controlled signed-waiver QR on a real gate device; confirm duplicate rejection.','/check-in','Open gate scanner'],
    'bar':['Verify staff bar credentials and a checked-in test ticket with an active drink entitlement. Test wristband activation and exact credit deduction.','/bar','Open bartender console'],
    'venue':['Confirm the selected realm has its private venue name and address configured server-side. Verify access is limited to eligible ticket holders.','/admin/launch','Review configuration'],
    'wallet':['Optional: configure Apple signing certificates only if desired, then test on a physical iPhone. Browser QR admission is the required fallback.','/admin/wallet','Open Wallet activity'],
    'googleWallet':['Optional: configure the Google issuer and verify issuance if desired. Browser QR remains available without Google Wallet.','/admin/wallet','Open Wallet activity'],
    'waivers':['Inspect outstanding active admission waivers. Have the guest sign the current participant and any required late-stay agreement; verify QR eligibility afterward. Do not sign on behalf of a guest.','/admin/waivers','Open waiver center'],
    'legal-safety':['Review legal approval, site inspection, staff briefing, late-stay verification, archive restore, and insurance where required. Each mandatory item requires its own documented evidence.','/admin/rehearsal','Open safety checklist'],
    'archive':['Run the protected synthetic archive recovery drill. Review the returned mode and recovery result; local hash verification is not independent retention locking. Record the manual rehearsal result only after reviewing the evidence.','/admin/launch','Open archive verification','archive'],
    'rehearsal':['Open the checklist and complete all required pending or failed items. Optional items do not block launch. Save an evidence-based result for each completed test.','/admin/rehearsal','Open rehearsal checklist'],
    'physical':['Use controlled tickets and real staff devices for gate scanning, bartender redemption, refund verification and fallback. Record each result independently.','/admin/rehearsal','Open physical checklist'],
    'credits':['Compare the active drink entitlement, ledger and wristband status. Test a controlled redemption and verify the remaining balance; never manually invent credits.','/bar','Open bartender console'],
    'pricing-approved':['Compare the complete schedule, add-on pricing, credits and departure time against the owner-approved commercial values. For AUREVA: $55, $65, $75 admission tiers; $75 for six credits and $25 late stay until 10 AM. Save approval only after verification.','/admin/launch','Review production pricing'],
    'invitation-approval':['Approve the intended controlled applicant, issue one invitation, redeem it as that guest, and verify the invitation is attached to the correct Passport.','/admin','Open applications'],
    'invite-email-delivery':['Inspect the invitation delivery event in Email Health and confirm receipt in the controlled guest inbox. Open the link and confirm the correct code is populated.','/admin/email','Open email health'],
    'stripe-checkout':['Review existing controlled sandbox checkout evidence: correct amount, successful webhook, one ticket, and entitlements. Do not switch the production site to sandbox mode.','/admin/launch','Review commissioning'],
    'live-stripe-payment':['Confirm the allowlisted identity, reconciled inventory, live Stripe and exact $155 bundle before a controlled payment. Verify settlement, receipt, ticket and both add-ons using the order evidence tool.','/admin/launch','Open controlled checkout'],
    'waiver-qr':['Open the paid test ticket before signing; QR must be locked. Have the participant sign the current agreement and any required late-stay waiver, then verify QR unlock.','/admin/waivers','Open waiver center'],
    'passport-login':['Request a real sign-in email, open the one-hour link, confirm the correct Passport and ticket, and verify the same link cannot be reused. Inspect identity if the guest does not match.','/admin/passport-identity','Open identity repair'],
    'wallet-install':['Optional: add a signed controlled ticket to Apple Wallet on an iPhone; inspect the event and guest details and offline availability.','/admin/wallet','Open Wallet activity'],
    'google-wallet-install':['Optional: install the controlled pass on a compatible Android device and confirm the correct credential.','/admin/wallet','Open Wallet activity'],
    'gate-scan':['Scan a controlled eligible ticket at the physical gate. Confirm exactly one check-in and rejection of a duplicate scan.','/check-in','Open gate scanner'],
    'drink-package':['Verify the controlled order includes six credits, an active drink entitlement and the matching ledger. No credits should be redeemed before the staff test.','/admin/launch','Verify order evidence'],
    'late-stay-addon':['Verify the controlled order includes the $25 late-stay entitlement and 10 AM departure. Confirm the supplemental waiver is required.','/admin/launch','Verify order evidence'],
    'bartender-redemption':['Use a checked-in controlled ticket, activate its wristband and redeem credits, including the final credit. Verify one decrement per redemption and rejection after zero.','/bar','Open bartender console'],
    'refund':['Use a separate unused controlled ticket or add-on. Verify refund eligibility, confirm the intended amount, then verify Stripe and local entitlement/admission state. Never refund the active scan test ticket.','/admin/operations','Open guest operations'],
    'failed-payment':['Review a controlled cancelled or failed checkout and prove that no paid admission, entitlement or duplicate reservation was issued. Do not manufacture a failed live charge.','/admin/launch','Review checkout evidence'],
    'waiver-legal-approval':['Document actual review of both agreements, both LLC names, realm hazards and applicable Hawaii law. Record the approval reference, not privileged contents.','/admin/waivers','Review agreements'],
    'insurance-confirmed':['Obtain written coverage confirmation for both LLCs, the venue, entertainment, alcohol service and late stay. Record the reference securely.','/admin/rehearsal','Record insurance evidence'],
    'site-safety-inspection':['Physically inspect parking, paths, lighting, electrical and fire safety, weather plan and emergency access. Document issues and verify corrections.','/admin/rehearsal','Record inspection'],
    'safety-briefing':['Brief staff on risk disclosure, guest instructions, safe participation, incident escalation and emergency procedures. Record who completed the briefing and when.','/admin/incidents','Open incident register'],
    'late-stay-verify':['Verify both signed agreements, active late-stay entitlement, guest photo ID and the separate late-stay staff scan. Record the actual result.','/check-in','Open gate scanner'],
    'waiver-archive-restore':['Run the protected synthetic archive recovery drill and examine the archive mode, integrity and recovery evidence before recording a pass.','/admin/launch','Open archive verification','archive'],
    'offline-fallback':['Verify manual token entry and documented recovery with a controlled device when camera or connectivity is unavailable. Confirm duplicate and waiver protections still work.','/check-in','Open gate scanner'],
    'public-sales':['Keep public sales closed during commissioning. Do not enable sales until the full launch decision is GO.','/admin/launch','Open launch control'],
    'allowlist':['Verify an existing approved controlled guest is explicitly allowlisted for the selected realm. Do not add arbitrary guests or bypass the server allowlist.','/admin/passport-identity','Inspect identity'],
    'order':['Verify the exact current AUREVA bundle ($155), selected tier, two add-ons and controlled guest eligibility before payment.','/admin/launch','Open commissioning']
  };
  const aliases={
    'final pricing values':'pricing','replace $1.00 commissioning prices':'pricing','final pricing approval':'pricing-approved','final pricing':'pricing',
    'admission capacity / inventory reconciliation':'inventory','ticket capacity':'inventory','available seats':'inventory','admission inventory':'inventory',
    'stripe live mode':'stripe','stripe mode':'stripe','live stripe payment test':'live-stripe-payment','live payment test':'live-stripe-payment',
    'admin authentication':'admin','passport authentication':'passport','passport email authentication':'passport-login',
    'ticket signing':'ticketSigning','gate credentials':'gate','gate readiness':'gate','bar credentials':'bar','bartender console':'bar',
    'private venue':'venue','apple wallet (optional)':'wallet','apple wallet':'wallet','wallet-config':'wallet','google-wallet-config':'googleWallet','google wallet (optional)':'googleWallet',
    'invitation email delivery':'invite-email-delivery','invite email delivery':'invite-email-delivery','physical gate scan':'gate-scan',
    'bartender redemption':'bartender-redemption','refund verification':'refund','complete rehearsal checklist':'rehearsal','complete rehearsal':'rehearsal',
    'evidence archive recovery verification missing or stale':'archive','archive verification':'archive','physical certification':'physical','fallback':'offline-fallback',
    'unsigned waivers':'waivers','waiver queue':'waivers','phase validation':'pricing','owner approval':'pricing-approved','drink package':'pricing','late stay':'pricing',
    'master decision':'rehearsal','controlled order':'order','allowlisted identities':'allowlist','public sales':'public-sales'
  };
  function diagnosticKey(id,label=''){return Object.hasOwn(guide,id)?id:aliases[String(id||label).toLowerCase()]||aliases[String(label).toLowerCase()]||(latestData?.pricing?.ticketPhases||[]).some(x=>x.name===label)&&'pricing'||'rehearsal';}
  function diagnosticPanel(id,label,reason,signal){
    const key=diagnosticKey(id,label),g=guide[key],item=latestData?.rehearsal?.items?.find(x=>x.id===key);
    const panel=document.createElement('div');panel.className='readiness-diagnostic';
    const paragraph=(heading,body)=>{const p=document.createElement('p');const b=document.createElement('b');b.textContent=heading+': ';p.append(b,document.createTextNode(body));panel.append(p);};
    paragraph(signal==='green'||signal==='ready'||signal==='passed'?'Current evidence':'Why this needs attention',reason||'No detailed server evidence was returned. Refresh before making any decision.');
    if(item){paragraph('Recorded status',item.status+(item.optional?' (optional)':' (required)'));if(item.updatedAt)paragraph('Last recorded',date(item.updatedAt));if(item.note)paragraph('Recorded note',item.note);}
    paragraph(item?.id==='insurance-confirmed'&&item.optional?'External coverage policy':'Steps to resolve',item?.id==='insurance-confirmed'&&item.optional?item.detail:g[0]);
    paragraph('Action policy',g[3]==='audit'?'Read-only audit; commissioning requires its separate protected confirmation.':g[3]==='archive'?'Synthetic recovery drill requires explicit confirmation; it does not certify the rehearsal automatically.':'Manual verification or configuration may be required. No result is marked passed automatically.');
    const actions=document.createElement('div');actions.className='diagnostic-actions';
    const link=document.createElement('a');const url=new URL(g[1],location.origin);const selected=eventSelect?.value||latestData?.event?.eventId;if(selected)url.searchParams.set('eventId',selected);link.href=url.pathname+url.search;link.textContent=g[2];actions.append(link);
    const recheck=document.createElement('button');recheck.type='button';recheck.textContent='Recheck status';recheck.setAttribute('aria-label',`Recheck status: ${label}`);recheck.addEventListener('click',load);actions.append(recheck);
    if(g[3]==='audit'){
      const run=document.createElement('button');run.type='button';run.textContent='Run read-only audit';run.setAttribute('aria-label',`Run read-only audit: ${label}`);
      const result=document.createElement('p');result.className='diagnostic-result';result.setAttribute('role','status');
      run.addEventListener('click',async()=>{const realm=eventSelect?.value;run.disabled=true;result.textContent='Checking historical admission records…';try{const d=await request({query:{audit:'1'}});if(realm!==eventSelect?.value)return;const a=d.audit||{},c=a.counts||{};result.textContent=[a.ready?'Audit passed':'Audit blocked','Occupied '+(c.occupied??'unknown')+' / '+(a.capacity??'unknown'),...(a.errors||[]).map(x=>x.code+(x.ticketId?' · '+x.ticketId:'')),...(a.warnings||[]),...(a.truncatedErrors?['Additional findings: '+a.truncatedErrors]:[])].join('\n');}catch(e){result.textContent='Audit failed: '+e.message;}finally{run.disabled=false;}});
      actions.append(run);panel.append(actions,result);return panel;
    }
    if(g[3]==='archive'&&document.querySelector('#verifyCommissioningArchive')){const run=document.createElement('button');run.type='button';run.textContent='Verify archive recovery';run.setAttribute('aria-label',`Verify archive recovery: ${label}`);run.addEventListener('click',()=>document.querySelector('#verifyCommissioningArchive').click());actions.append(run);}
    panel.append(actions);return panel;
  }
  function makeDiagnostic(label,reason,signal,id,summaryNodes){
    const details=document.createElement('details');details.className='readiness-details';
    const summary=document.createElement('summary');summary.append(...summaryNodes);
    const affordance=document.createElement('span');affordance.className='diagnostic-affordance';affordance.textContent='View details & resolution';summary.append(affordance);
    details.append(summary,diagnosticPanel(id,label,reason,signal));return details;
  }

  function metric(container,label,value,detail='',state=''){if(!container)return;const a=document.createElement('article');a.className='command-card';if(state)a.dataset.state=state;const s=document.createElement('small');s.textContent=label;const b=document.createElement('strong');b.textContent=value;if(typeof value==='string'&&/^[A-Z][A-Z -]+$/.test(value))b.classList.add('command-status-value');const d=document.createElement('span');d.textContent=detail;if(state){a.append(makeDiagnostic(label,detail,state,label,[s,b,d]));}else{a.append(s,b,d);}container.append(a);}
  function stateOf(v,optional=false){return v?'ready':optional?'warn':'blocked';}
  function renderDecision(data){const box=document.querySelector('#commandDecision');if(!box)return;const decision=data.decisions?.[page==='event-day'?'eventDay':page]||{go:false,label:'NO-GO',summary:'Readiness data unavailable.'};box.dataset.state=decision.go?'go':'nogo';const strong=box.querySelector('strong'),span=box.querySelector('span');if(strong)strong.textContent=decision.label;if(span)span.textContent=decision.summary;}
  function renderIndicators(data){const grid=document.querySelector('#indicatorGrid');if(!grid)return;grid.replaceChildren();const key=page==='event-day'?'eventDay':page;for(const item of data.indicators?.[key]||[]){const card=document.createElement('article');card.className='signal-card';card.dataset.signal=item.state||'yellow';const dot=document.createElement('i');dot.setAttribute('aria-hidden','true');const copy=document.createElement('div');const label=document.createElement('strong');label.textContent=item.label;const detail=document.createElement('span');detail.textContent=item.detail||'';copy.append(label,detail);card.append(makeDiagnostic(item.label,item.detail,item.state,item.id,[dot,copy]));grid.append(card);}}
  function renderConfig(data){const c=data.config||{},grid=document.querySelector('#configGrid');if(!grid)return;grid.replaceChildren();metric(grid,'Database',c.database?'READY':'MISSING','Neon event data',stateOf(c.database));metric(grid,'Stripe',c.stripe?String(c.stripeMode||'READY').toUpperCase():'MISSING',c.stripeMode==='live'?'Production secret + webhook':'Payment configuration / mode',c.stripe&&c.stripeMode==='live'?'ready':c.stripe?'warn':'blocked');metric(grid,'Turnstile',c.turnstile?'READY':'MISSING','Public form protection',stateOf(c.turnstile));metric(grid,'Email',c.email?'READY':'MISSING','Transactional delivery',stateOf(c.email));metric(grid,'Ticket signing',c.ticketSigning?'READY':'MISSING','QR + access signatures',stateOf(c.ticketSigning));metric(grid,'Gate',c.gate?'READY':'MISSING','Check-in credentials',stateOf(c.gate));metric(grid,'Bar',c.bar?'READY':'MISSING','Bartender credentials',stateOf(c.bar));metric(grid,'Private venue',c.venue?'READY':'MISSING','Server-side realm venue',stateOf(c.venue));metric(grid,'Apple Wallet (optional)',c.wallet?'READY':'DEFERRED','Not required for browser QR admission',stateOf(c.wallet,true));metric(grid,'Google Wallet (optional)',c.googleWallet?'READY':'DEFERRED','Not required for browser QR admission',stateOf(c.googleWallet,true));}
  function renderPricing(data){
    const p=data.pricing||{},grid=document.querySelector('#pricingGrid');if(!grid)return;
    grid.replaceChildren();
    const offer=p.ticketOffer||null;
    const hst=(value)=>value?new Date(value).toLocaleString('en-US',{timeZone:'Pacific/Honolulu',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'';
    if(Array.isArray(p.ticketPhases)&&p.ticketPhases.length){
      for(const phase of p.ticketPhases){
        const isCurrent=offer?.phase===phase.phase;
        const detail=phase.endsAt?`Ends ${hst(phase.endsAt)}`:'Final release · no automatic end';
        metric(grid,phase.name||`Phase ${phase.phase}`,phase.priceCents?money(phase.priceCents):'UNPRICED',`${isCurrent?'CURRENT RELEASE · ':''}${detail}`,phase.priceCents&&p.ticketScheduleComplete?'ready':'blocked');
      }
    }else{
      metric(grid,'Admission',p.ticketPriceCents?money(p.ticketPriceCents):'MISSING','Per attendee',p.ticketPriceCents&&p.ticketPriceCents!==100?'ready':'blocked');
    }
    if(p.ticketPhases?.length&&!p.ticketScheduleComplete){
      metric(grid,'Phase validation','INCOMPLETE','All active tier names, prices and cutoffs must form a valid schedule.','blocked');
    }
    metric(grid,'Drink package',p.drinkPackagePriceCents?money(p.drinkPackagePriceCents):'MISSING',p.drinkPackageCredits?`${p.drinkPackageCredits} prepaid drink credits`:'Credit quantity missing',p.drinkPackagePriceCents&&p.drinkPackagePriceCents!==100&&p.drinkPackageCredits?'ready':'blocked');
    metric(grid,'Late stay',p.lateStayPriceCents?money(p.lateStayPriceCents):'MISSING',p.lateStayDepartureTime?`Per person · depart by ${p.lateStayDepartureTime}`:'Departure time missing',p.lateStayPriceCents&&p.lateStayPriceCents!==100&&p.lateStayDepartureTime?'ready':'blocked');
    renderVipPricing(data,hst);
    const inv=data.inventory||{};
    metric(grid,'Ticket capacity',Number.isInteger(inv.capacity)?String(inv.capacity):'NOT APPROVED',inv.ready?'Database inventory reconciled':inv.error||'Configured capacity, database migration and ticket reconciliation required',inv.ready?'ready':'blocked');
    metric(grid,'Available seats',Number.isInteger(inv.remaining)?String(inv.remaining):'UNKNOWN',`${inv.held||0} held · ${inv.issued||0} issued · ${inv.expectedIssued||0} active/retained tickets`,inv.ready?'ready':'blocked');
    metric(grid,'Owner approval',p.approved?'APPROVED':'PENDING',p.approved?'Final commercial values approved':(data.event?.eventId==='aureva-2026'?'Confirm all GA and VIP release prices and add-ons before approval':'Confirm all ticket phases and add-ons before approval'),p.ready?'ready':'blocked');
  }
  function renderVipPricing(data,hst){
    const section=document.querySelector('#vipPricingSection'),grid=document.querySelector('#vipPricingGrid'),note=document.querySelector('#vipPricingNote');
    if(!section||!grid||!note)return;
    const vip=data.pricing?.vip;
    section.hidden=data.event?.eventId!=='aureva-2026';
    grid.replaceChildren();note.textContent='';
    if(section.hidden)return;
    const valid=Boolean(vip?.configured&&vip.current&&Number.isSafeInteger(vip.current.priceCents)&&Array.isArray(vip.phases)&&vip.phases.length===3&&vip.phases.every(p=>Number.isSafeInteger(p.priceCents)));
    if(!valid){metric(grid,'VIP pass','UNAVAILABLE',vip?.reason||'VIP configuration has not been verified. Refresh or review the pricing configuration.','blocked');note.textContent='VIP pricing must be verified before final commercial approval.';return;}
    for(const phase of vip.phases){
      const current=phase.phase===vip.current.phase;
      metric(grid,'VIP · '+(phase.releaseName||phase.name||'Release '+phase.phase),money(phase.priceCents),(current?'CURRENT VIP PRICE · ':'')+money(phase.admissionPriceCents)+' GA + '+money(data.pricing.drinkPackagePriceCents)+' drinks + '+money(data.pricing.lateStayPriceCents)+' late stay'+(phase.endsAt?' · Ends '+hst(phase.endsAt):' · Final release'),'ready');
      const card=grid.lastElementChild;card.classList.add('vip-commercial-card');if(current)card.dataset.current='true';
    }
    note.textContent=vip.current.drinkCredits+' prepaid drink credits · Late checkout until '+vip.current.departureTime+' HST · Included in the same admission capacity. Existing GA ticket upgrades are separate from new VIP admission sales.';
  }
  function renderVerdict(data,labelReady='EVENT DAY READY'){const v=document.querySelector('#commandVerdict');if(!v)return;const live=data.live?.counts||{};let ready=Boolean(data.coreReady);let detail=data.coreBlockers?.length?`Blockers: ${data.coreBlockers.join(' · ')}`:'Core event-day configuration is ready.';if(page==='event-day'&&Number(live.unsignedWaivers||0)>0){ready=false;detail=`${live.unsignedWaivers} active ticket${live.unsignedWaivers===1?'':'s'} still need waiver signatures.`;}v.dataset.state=ready?'ready':'blocked';const strong=v.querySelector('strong'),span=v.querySelector('span');if(strong)strong.textContent=ready?labelReady:'ACTION REQUIRED';if(span)span.textContent=detail;}
  function renderLaunchVerdict(data){const v=document.querySelector('#commandVerdict');if(!v)return;const ready=Boolean(data.decisions?.launch?.go);const blockers=data.launchBlockers||[];v.dataset.state=ready?'ready':'blocked';const strong=v.querySelector('strong'),span=v.querySelector('span');const salesOnly=data.decisions?.launch?.label==='SALES ONLY';if(strong)strong.textContent=salesOnly?'SALES ONLY — OPEN':ready?'LAUNCH READY':'SALES LOCKED';if(span)span.textContent=salesOnly?'Owner-authorized ticket sales only. Event admission and pending rehearsal evidence are NOT certified.':ready?'Every hard launch gate is green.':`Launch blockers: ${blockers.join(' · ')||'Unknown launch gate'}`;}
  function renderEventDay(data){renderDecision(data);renderIndicators(data);renderVerdict(data);renderConfig(data);const c=data.live?.counts||{},r=data.live?.revenue||{},grid=document.querySelector('#eventMetrics');if(grid){grid.replaceChildren();metric(grid,'Active admissions',String(c.activeTickets||0),'Paid + checked-in tickets');metric(grid,'Checked in',String(c.checkedIn||0),`${c.activeTickets?Math.round((c.checkedIn||0)/c.activeTickets*100):0}% attendance`);metric(grid,'Unsigned waivers',String(c.unsignedWaivers||0),c.unsignedWaivers?'Resolve before entry':'All active waivers signed',c.unsignedWaivers?'blocked':'ready');metric(grid,'Active wristbands',String(c.activeWristbands||0),'Drink-package bands');metric(grid,'Credits remaining',String(c.creditsRemaining||0),`${c.creditsRedeemed||0} redeemed`);metric(grid,'Revenue',money(r.totalCents),'Admission + add-ons');}const issues=document.querySelector('#eventIssues');if(issues){issues.replaceChildren();const rows=[];if(c.unsignedWaivers)rows.push(`${c.unsignedWaivers} active admission${c.unsignedWaivers===1?'':'s'} still require signed waivers.`);if(!data.config?.wallet)rows.push('Apple Wallet is optional and not configured; browser QR tickets remain usable after waiver verification.');if(data.config?.stripeMode!=='live')rows.push('Stripe is not in live mode. This is acceptable for rehearsal but not public launch.');if(!rows.length)rows.push('No event-day blockers detected by the automated readiness check.');for(const text of rows){const p=document.createElement('span');p.textContent=text;const id=text.includes('waiver signatures')||text.includes('require signed waivers')?'waivers':text.includes('Wallet')?'wallet':text.includes('Stripe')?'stripe':'rehearsal';issues.append(makeDiagnostic(text,text,id==='wallet'?'yellow':id==='rehearsal'?'green':'red',id,[p]));}}}
  function renderLive(data){renderDecision(data);renderIndicators(data);const c=data.live?.counts||{},r=data.live?.revenue||{},grid=document.querySelector('#liveMetrics');if(grid){grid.replaceChildren();metric(grid,'Attendance',String(c.checkedIn||0),`${c.activeTickets||0} active admissions`);metric(grid,'Admission revenue',money(r.admissionCents),'Recorded paid admission');metric(grid,'Add-on revenue',money(r.addonCents),`${c.activeAddons||0} active entitlements`);metric(grid,'Wristbands',String(c.activeWristbands||0),`${c.activeDrinkPackages||0} active drink packages`);metric(grid,'Credits redeemed',String(c.creditsRedeemed||0),`${c.creditsRemaining||0} remaining`);metric(grid,'Refunded tickets',String(c.refundedTickets||0),'Current ticket state');}const checkBody=document.querySelector('#recentCheckins'),bandBody=document.querySelector('#recentWristbands');if(checkBody){checkBody.replaceChildren();for(const x of data.live?.recentCheckins||[]){const tr=document.createElement('tr');for(const value of [x.guestName,x.ticketId,date(x.checkedInAt)]){const td=document.createElement('td');td.textContent=value;tr.append(td);}checkBody.append(tr);}if(!checkBody.children.length){const tr=document.createElement('tr');tr.innerHTML='<td colspan="3">No check-ins yet.</td>';checkBody.append(tr);}}if(bandBody){bandBody.replaceChildren();for(const x of data.live?.recentWristbands||[]){const tr=document.createElement('tr');for(const value of [x.ticketId,x.wristbandCode||'—',String(x.creditsRedeemed||0),String(x.creditsRemaining||0),date(x.updatedAt)]){const td=document.createElement('td');td.textContent=value;tr.append(td);}bandBody.append(tr);}if(!bandBody.children.length){const tr=document.createElement('tr');tr.innerHTML='<td colspan="5">No wristband activity yet.</td>';bandBody.append(tr);}}}
  function renderCommissioning(data){
    const panel=document.querySelector('#commissioningPanel');if(!panel)return;
    const c=data.commissioning||{},a=data.archive||{},grid=document.querySelector('#commissioningMetrics');if(!grid)return;
    grid.replaceChildren();
    metric(grid,'Controlled order',c.applicable?money(c.expected?.totalCents):'AUREVA ONLY','First Light + six credits + late stay',c.exactPricing?'ready':'warn');
    metric(grid,'Allowlisted identities',String(c.allowlistCount||0),'Only existing server-approved guests may buy while sales are closed',c.allowlistCount?'ready':'blocked');
    metric(grid,'Archive verification',a.healthy?'VERIFIED':'PENDING',a.mode==='local_verified'?'Local hash-verified evidence — not independent WORM':a.mode||'Archive mode unavailable',a.healthy?'ready':'blocked');
    metric(grid,'Public sales',c.publicSalesOpen?'OPEN':'CLOSED','Commissioning does not open sales',c.publicSalesOpen?'warn':'ready');
    const link=document.querySelector('#commissioningPassport'),note=document.querySelector('#commissioningNote');
    const fix=document.querySelector('#fixAllSafeIssues');if(fix)fix.disabled=safeFixRunning||commissioningBusy||location.origin!=='https://enterwildones.com';
    if(link){link.hidden=!c.checkoutReady;}
    if(note)note.textContent=c.checkoutReady?'Open Passport using the existing allowlisted test guest. Confirm the exact $155 order before payment. A live card payment may incur processing fees.':!c.applicable?'Select AUREVA for the controlled order.':!c.exactPricing?'Current pricing does not match the authorized $155 First Light bundle. Do not pay.':!c.allowlistCount?'No commissioning guest is allowlisted in production.':!c.inventoryReady?'Reconcile and commission admission inventory before attempting checkout.':'Public sales must remain closed for commissioning.';
    const verify=document.querySelector('#verifyCommissioningTicket');if(verify)verify.disabled=!c.applicable;
  }

  // Explicit allowlist: refresh, read-only audit, synthetic recovery, optional read-only order verification.
  // Never commission, change a manual result, charge/refund, alter credentials, or open sales here.
  let safeFixRunning=false,commissioningBusy=false;
  async function fixAllSafeIssues(button){
    const eventId=eventSelect?.value||'';
    if(safeFixRunning||commissioningBusy||!eventId)return;
    const output=document.querySelector('#safeFixResults');
    if(!output)return;
    if(location.origin!=='https://enterwildones.com'){
      output.textContent='Safe remediation is restricted to the published production site.';
      return;
    }
    const realm=eventSelect.selectedOptions[0]?.textContent||eventId;
    if(!confirm('Run safe diagnostics for '+realm+'? This may write synthetic archive evidence and an audit record if recovery verification is missing. No guest, payment, admission, configuration or sales state will be changed.'))return;
    safeFixRunning=true;
    const controls=[button,eventSelect,refresh,...['#auditCommissioning','#verifyCommissioningArchive','#verifyCommissioningTicket','#commissionInventory','#commissioningTicket'].map(s=>document.querySelector(s))].filter(Boolean);
    const prior=controls.map(el=>[el,el.disabled]);
    controls.forEach(el=>el.disabled=true);
    output.replaceChildren();
    const report=(label,state,detail)=>{
      const p=document.createElement('p');p.className='safe-fix-result';p.dataset.state=state;
      const b=document.createElement('b');b.textContent=label+' — '+state.toUpperCase()+': ';
      p.append(b,document.createTextNode(detail));output.append(p);
    };
    const stillSelected=()=>{if(eventSelect.value!==eventId)throw new Error('Realm changed; stop and recheck.');};
    const scoped=async(options={})=>{stillSelected();return request(options);};
    const attempt=async(label,fn)=>{try{await fn();}catch(e){report(label,'blocked',e.message||'Request failed.');}};
    try{
      let initial=null;
      await attempt('Production readiness',async()=>{
        initial=await scoped();
        if(initial.event?.eventId!==eventId){initial=null;throw new Error('Response event does not match the selected realm.');}
        report('Production readiness','checked','Snapshot retrieved '+date(initial.generatedAt)+'.');
      });
      if(!initial){report('Remaining actions','skipped','No verified initial snapshot; no recovery write attempted.');return;}
      await attempt('Historical admission audit',async()=>{
        const d=await scoped({query:{audit:'1'}}),a=d.audit||{},c=a.counts||{};
        if(d.event?.eventId!==eventId||typeof a.ready!=='boolean')throw new Error('Audit response could not be verified.');
        report('Historical admission audit',a.ready?'passed':'blocked',
          ['Occupied '+(c.occupied??'unknown')+' / '+(a.capacity??'unknown')+'. Available after reconciliation: '+(a.availableAfterCommission??'unknown')+'.',...(a.errors||[]).map(x=>x.code+(x.ticketId?' · '+x.ticketId:'')),...(a.warnings||[]),...(a.truncatedErrors?['Additional findings: '+a.truncatedErrors]:[])].join('\n'));
      });
      await attempt('Archive recovery',async()=>{
        const d=await scoped();
        if(d.event?.eventId!==eventId||typeof d.archive?.healthy!=='boolean')throw new Error('Archive health could not be verified; no recovery attempted.');
        if(d.archive.healthy){report('Archive recovery','skipped','Already verified; mode: '+(d.archive.mode||'unknown')+'.');return;}
        const result=await scoped({method:'POST',body:JSON.stringify({eventId,action:'verify_archive',confirmation:'VERIFY STORAGE'})});
        const a=result.archive||{};
        report('Archive recovery',a.healthy===true?'passed':'blocked','Mode: '+(a.mode||'unknown')+'. Manual rehearsal approval is unchanged.');
      });
      const ticketId=document.querySelector('#commissioningTicket')?.value.trim()||'';
      if(eventId!=='aureva-2026'||!ticketId){
        report('Controlled order verification','skipped','Enter an existing AUREVA commissioning ticket ID to include read-only order verification.');
      }else if(!/^WLD-AUR-TKT-[A-F0-9]{16}$/i.test(ticketId)){
        report('Controlled order verification','blocked','Ticket ID format is invalid; no request sent.');
      }else{
        await attempt('Controlled order verification',async()=>{
          const d=await scoped({query:{commissioningTicket:ticketId}}),e=d.evidence||{};
          if(e.ticketId!==ticketId)throw new Error('Order evidence does not match the supplied ticket.');
          const checks=[['exact $155 bundle',e.exactOrder],['recorded payment',e.paidRecorded],['drink entitlement',e.drinkActive],['late-stay entitlement',e.lateActive],['participant waiver',e.participantVerified],['late waiver',e.lateWaiverVerified],['QR eligibility',e.admissionEligible],['gate check-in',e.checkedIn],['drink ledger',e.ledgerVerified],['wristband activation',e.wristbandActivated]];
          report('Controlled order verification',checks.every(([,v])=>v===true)?'passed':'blocked',checks.map(([l,v])=>l+': '+(v===true?'verified':'not verified')).join(' · ')+'. Confirm Stripe settlement and physical tests independently.');
        });
      }
      await attempt('Remaining launch blockers',async()=>{
        const d=await scoped();
        if(d.event?.eventId!==eventId)throw new Error('Response event mismatch.');
        const pending=(d.rehearsal?.items||[]).filter(i=>!i.optional&&i.status!=='passed').map(i=>i.label+': '+i.status);
        const blockers=d.launchBlockers||[];
        report('Remaining launch blockers',d.decisions?.launch?.go===true?'passed':'blocked',
          [...new Set([...blockers,...pending])].join('\n')||(d.decisions?.launch?.go===true?'No blockers reported; sales state has not been changed.':'GO is not confirmed; inspect the latest launch decision.'));
      });
    }finally{
      prior.forEach(([el,wasDisabled])=>el.disabled=wasDisabled);
      safeFixRunning=false;
      await load();
    }
  }
  document.querySelector('#fixAllSafeIssues')?.addEventListener('click',event=>fixAllSafeIssues(event.currentTarget));

  function showEvidence(lines){
    const result=document.querySelector('#commissioningResult');if(!result)return;
    result.replaceChildren();for(const line of lines){const p=document.createElement('p');p.textContent=line;result.append(p);}
  }
  async function commissioningAction(button,fn){
    if(safeFixRunning||commissioningBusy)return;const selected=eventSelect?.value||'';if(!selected)return setStatus('Select a realm first.',true);
    commissioningBusy=true;const fix=document.querySelector('#fixAllSafeIssues');if(fix)fix.disabled=true;
    button.disabled=true;try{const lines=await fn(selected);if(eventSelect?.value===selected)showEvidence(lines);}catch(e){if(eventSelect?.value===selected)showEvidence(['Verification failed: '+(e.message||'Unknown error')]);}finally{commissioningBusy=false;button.disabled=false;if(fix)fix.disabled=location.origin!=='https://enterwildones.com';}
  }
  document.querySelector('#auditCommissioning')?.addEventListener('click',event=>commissioningAction(event.currentTarget,async()=>{
    const d=await request({query:{audit:'1'}}),a=d.audit||{},c=a.counts||{};
    return [a.ready?'Historical audit: PASS (read-only)':'Historical audit: BLOCKED', 'Occupied: '+(c.occupied??'unknown')+' of '+(a.capacity??'unknown')+' · available after reconciliation: '+(a.availableAfterCommission??'unknown'),
      'Records: '+(c.totalTickets??0)+' tickets · '+(c.totalPayments??0)+' payments · '+(c.totalInvitations??0)+' invitations',
      ...((a.errors||[]).map(x=>x.code+(x.ticketId?' · '+x.ticketId:''))),...((a.warnings||[]).map(x=>'Warning: '+x)), ...(a.truncatedErrors?['Additional findings omitted: '+a.truncatedErrors]:[]),'Checked '+date(d.generatedAt)];
  }));
  document.querySelector('#verifyCommissioningArchive')?.addEventListener('click',event=>{
    if(!confirm('Run the production evidence recovery drill? This writes synthetic evidence and an audit record, not guest signatures.'))return;
    commissioningAction(event.currentTarget,async eventId=>{
      const d=await request({method:'POST',body:JSON.stringify({eventId,action:'verify_archive',confirmation:'VERIFY STORAGE'})});
      const a=d.archive||{};await load();return [a.healthy?'Archive recovery: VERIFIED':'Archive recovery: NOT VERIFIED','Mode: '+(a.mode||'unknown'),'Checked '+date(a.checkedAt),'Record the rehearsal result separately after reviewing the evidence.'];
    });
  });
  document.querySelector('#verifyCommissioningTicket')?.addEventListener('click',event=>commissioningAction(event.currentTarget,async()=>{
    const ticketId=document.querySelector('#commissioningTicket')?.value.trim()||'';
    if(!ticketId)throw new Error('Enter the controlled guest ticket ID.');
    const d=await request({query:{commissioningTicket:ticketId}}),e=d.evidence||{};
    const flag=(label,value)=>label+': '+(value?'VERIFIED':'NOT VERIFIED');
    return [e.ticketId+' · '+e.ticketStatus,flag('Exact $155 bundle',e.exactOrder),flag('Recorded paid fulfillment',e.paidRecorded),flag('Drink entitlement',e.drinkActive),flag('Late-stay entitlement',e.lateActive),flag('Participant evidence',e.participantVerified),flag('Supplemental evidence',e.lateWaiverVerified),flag('QR eligibility',e.admissionEligible),flag('Recorded gate check-in',e.checkedIn),flag('Drink ledger',e.ledgerVerified),flag('Wristband activation',e.wristbandActivated),'Credits: '+(e.creditsRedeemed??'unknown')+' redeemed / '+(e.creditsRemaining??'unknown')+' remaining',e.note,'Checked '+date(d.generatedAt)];
  }));
  function renderLaunch(data){renderCommissioning(data);renderDecision(data);renderIndicators(data);renderLaunchVerdict(data);renderConfig(data);renderPricing(data);const commission=document.querySelector('#commissionInventory');if(commission){const inv=data.inventory||{};commission.disabled=!inv.configured||inv.commissioned===true||data.event?.ticketSalesOpen===true;commission.textContent=inv.commissioned?'INVENTORY COMMISSIONED':'Commission admission inventory';}const r=data.rehearsal||{},grid=document.querySelector('#launchMetrics');if(grid){grid.replaceChildren();metric(grid,'Master decision',data.decisions?.launch?.label||'NO-GO',data.decisions?.launch?.summary||'Launch status unavailable',data.decisions?.launch?.go?'ready':'blocked');metric(grid,'Rehearsal',`${r.percent||0}%`,`${r.passed||0} passed · ${r.failed||0} failed · ${r.pending||0} pending`,r.ready?'ready':r.failed?'blocked':'warn');metric(grid,'Stripe mode',String(data.config?.stripeMode||'unknown').toUpperCase(),data.config?.stripeMode==='live'?'Production key detected':'Live-mode switch is a hard launch gate',data.config?.stripeMode==='live'?'ready':'blocked');metric(grid,'Invitation email',String(data.live?.counts?.invitationEmailsSent||0),'Application records with successful invite email send');metric(grid,'Apple Wallet (optional)',data.config?.wallet?'CONFIGURED':'DEFERRED','Optional device certification',data.config?.wallet?'ready':'warn');metric(grid,'Venue',data.config?.venue?'READY':'MISSING','Realm-specific private venue',stateOf(data.config?.venue));}const b=document.querySelector('#launchBlockers');if(b){b.replaceChildren();const blockers=data.launchBlockers?.length?data.launchBlockers:['No launch blockers detected.'];for(const x of blockers){const p=document.createElement('span');p.textContent=x;b.append(makeDiagnostic(x,x,data.launchBlockers?.length?'red':'green',x,[p]));}}}
  function rehearsalRow(item,tester){const row=document.createElement('article');row.className='rehearsal-row';row.dataset.state=item.status;const copy=document.createElement('div');const h=document.createElement('strong');h.textContent=item.label;const p=document.createElement('p');p.textContent=item.detail;copy.append(makeDiagnostic(item.label,item.detail,item.status,item.id,[h,p]));const note=document.createElement('input');note.placeholder='Optional note';note.value=item.note||'';note.maxLength=500;note.setAttribute('aria-label',`${item.label} note`);const controls=document.createElement('div');controls.className='rehearsal-controls';const select=document.createElement('select');select.setAttribute('aria-label',`${item.label} status`);for(const [v,l] of [['pending','Pending'],['passed','Passed'],['failed','Failed']]){const o=document.createElement('option');o.value=v;o.textContent=l;select.append(o);}select.value=item.status;const save=document.createElement('button');save.type='button';save.textContent='Save';save.setAttribute('aria-label',`Save: ${item.label}`);save.addEventListener('click',async()=>{save.disabled=true;try{const data=await request({method:'POST',body:JSON.stringify({action:'set_rehearsal',eventId:eventSelect.value,itemId:item.id,status:select.value,note:note.value,tester})});await load();setStatus('Rehearsal item saved; launch status refreshed.');}catch(e){setStatus(e.message,true);}finally{save.disabled=false;}});controls.append(select,save);row.append(copy,note,controls);return row;}
  function renderRehearsal(r){const percent=document.querySelector('#rehearsalPercent'),summary=document.querySelector('#rehearsalSummary'),bar=document.querySelector('#rehearsalProgress'),list=document.querySelector('#rehearsalList'),tester=document.querySelector('#rehearsalTester');if(percent)percent.textContent=`${r.percent||0}%`;if(summary)summary.textContent=`${r.passed||0} passed · ${r.failed||0} failed · ${r.pending||0} pending`;if(bar)bar.style.setProperty('--progress',`${r.percent||0}%`);if(tester&&document.activeElement!==tester)tester.value=r.tester||'';if(list){list.replaceChildren();for(const item of r.items||[])list.append(rehearsalRow(item,tester?.value||r.tester||''));}}
  function renderRehearsalPage(data){renderDecision(data);renderIndicators(data);renderRehearsal(data.rehearsal||{});}
  async function load(){if(safeFixRunning)return;const run=++loadGeneration;loading=true;latestData=null;refresh&&(refresh.disabled=true);setStatus('Refreshing command data…');try{const data=await request();if(run!==loadGeneration)return;latestData=data;populateEvents(data);syncRealm(data);document.querySelectorAll('[data-event-name]').forEach(n=>n.textContent=data.event?.name||'Wild Ones');if(page==='event-day')renderEventDay(data);if(page==='live')renderLive(data);if(page==='launch')renderLaunch(data);if(page==='rehearsal')renderRehearsalPage(data);setStatus(`Updated ${date(data.generatedAt)}.`);}catch(e){if(run===loadGeneration)setStatus(e.message||'Dashboard could not load.',true);}finally{if(run===loadGeneration){loading=false;refresh&&(refresh.disabled=false);}}}
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(button?.closest('.command-shell')&&button!==refresh&&(loading||!latestData)){
      event.preventDefault();event.stopImmediatePropagation();
      setStatus('Refresh verified realm data before using this control.',true);
    }
  },true);
  document.addEventListener('change',event=>{
    if(event.target!==eventSelect&&event.target.closest('.rehearsal-controls')&&(loading||!latestData)){
      event.preventDefault();event.stopImmediatePropagation();
      setStatus('Refresh verified realm data before recording evidence.',true);
    }
  },true);
  refresh?.addEventListener('click',load);eventSelect?.addEventListener('change',()=>{showEvidence([]);document.querySelector('#safeFixResults')?.replaceChildren();const id=document.querySelector('#commissioningTicket');if(id)id.value='';load();});
  document.querySelector('#commissionInventory')?.addEventListener('click',async()=>{
    if(safeFixRunning)return;
    const eventId=eventSelect?.value||'',selected=eventSelect?.selectedOptions?.[0]?.textContent||'';
    const name=selected.split(' · ')[0].trim();
    if(!eventId||!name)return setStatus('Select a realm before commissioning.',true);
    const typed=prompt(`Enter the approved ${name} ticket-holder capacity. This includes complimentary admission, but not staff or performers.`);
    if(typed===null)return;
    if(!/^[1-9][0-9]*$/.test(typed))return setStatus('Enter an exact positive approved capacity.',true);
    if(!confirm(`Confirm ${name} capacity is ${typed}. Backfill and reconcile EVERY existing admission. This does NOT enable ticket sales. Continue?`))return;
    const btn=document.querySelector('#commissionInventory');if(btn)btn.disabled=true;
    try{
      const data=await request({method:'POST',body:JSON.stringify({action:'commission_inventory',eventId,approvedCapacity:Number(typed),confirm:true,confirmation:`COMMISSION ${name}`})});
      setStatus(`Inventory commissioned: ${data.result?.issued||0} issued of ${data.result?.capacity||0} approved admissions.`);
      await load();
    }catch(error){setStatus(error.message||'Commissioning failed.',true);if(btn)btn.disabled=false;}
  });
  document.querySelector('#saveTester')?.addEventListener('click',async()=>{const tester=document.querySelector('#rehearsalTester')?.value||'';try{const data=await request({method:'POST',body:JSON.stringify({action:'save_tester',eventId:eventSelect.value,tester})});renderRehearsal(data.rehearsal);setStatus('Lead tester saved.');}catch(e){setStatus(e.message,true);}});
  document.querySelector('#resetRehearsal')?.addEventListener('click',async()=>{if(!confirm('Reset the selected realm rehearsal checklist to pending?'))return;try{const data=await request({method:'POST',body:JSON.stringify({action:'reset_rehearsal',eventId:eventSelect.value})});await load();setStatus('Rehearsal reset; launch status refreshed.');}catch(e){setStatus(e.message,true);}});
  load();
})();
