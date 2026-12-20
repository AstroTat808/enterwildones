const slug=new URLSearchParams(location.search).get('event')||location.pathname.split('/').filter(Boolean).pop();
const fmt=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'Pacific/Honolulu'});
const fmtTime=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'Pacific/Honolulu'});
const worlds=Object.freeze({
  light:{index:'REALM I / <span class="realm-key realm-light">LIGHT</span>',title:'Begin in <span class="realm-key realm-light">radiance.</span>',energyTitle:'Awaken',energyCopy:'Warm, expansive and ceremonial. AUREVA is the first opening of the cycle: a world designed around emergence, connection and the feeling of stepping into first light.',soundTitle:'Ascend',soundCopy:'Melodic electronic music, luminous builds and euphoric release shape an upward arc from arrival through the final hours.',ritualTitle:'Arrive',ritualCopy:'The first realm establishes the Wild Ones language. Cross the threshold, leave the ordinary outside and begin the cycle together.'},
  balance:{index:'REALM II / <span class="realm-key realm-balance">BALANCE</span>',title:'Stand between <span class="realm-key realm-balance">worlds.</span>',energyTitle:'Align',energyCopy:'HALORA lives at the equinox: equal parts light and shadow, restraint and release. Its atmosphere is intentional, symmetrical and suspended between opposites.',soundTitle:'Resolve',soundCopy:'Tension and harmony trade places throughout the night. Rhythmic precision, contrast and carefully timed release create the realm’s equilibrium.',ritualTitle:'Center',ritualCopy:'This is the midpoint state: neither beginning nor ending. Enter with the cycle already in motion and find the moment where opposing forces become one.'},
  fire:{index:'REALM III / <span class="realm-key realm-fire">FIRE</span>',title:'Move with the <span class="realm-key realm-fire">horizon.</span>',energyTitle:'Ignite',energyCopy:'SUNVEIL is heat, daylight and motion. The realm begins under the sun and intensifies as color drains from the horizon and the night takes over.',soundTitle:'Accelerate',soundCopy:'Bright daytime momentum gives way to heavier nighttime energy. The musical arc follows the sun instead of fighting it.',ritualTitle:'Release',ritualCopy:'SUNVEIL is the least restrained realm: movement first, spectacle second, surrender always. Chase the final light and cross into night at full velocity.'},
  night:{index:'REALM IV / <span class="realm-key realm-night">NIGHT</span>',title:'Disappear after <span class="realm-key realm-night">dark.</span>',energyTitle:'Descend',energyCopy:'NOCTURNE is private, celestial and scarce. Darkness is not decoration here; it is the architecture of the realm and the final state of the cycle.',soundTitle:'Immerse',soundCopy:'Deep atmosphere, high-impact electronic music and late-night intensity create a world that feels separated from everything beyond its boundary.',ritualTitle:'Return',ritualCopy:'The cycle closes in secrecy. Invitation, arrival and access are part of the experience itself, ending where Wild Ones is most mysterious.'}
});
const text=(selector,value)=>{const node=document.querySelector(selector);if(node)node.textContent=value;};
const html=(selector,value)=>{const node=document.querySelector(selector);if(node)node.innerHTML=value;};
const money=(cents)=>Number.isInteger(cents)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(cents/100):'—';
let countdownTimer=null;
let pricingRefreshTimer=null;

function countdownText(ms){
  if(ms<=0)return 'TRANSITIONING NOW';
  const total=Math.floor(ms/1000),days=Math.floor(total/86400),hours=Math.floor((total%86400)/3600),minutes=Math.floor((total%3600)/60),seconds=total%60;
  return `${days}D ${String(hours).padStart(2,'0')}H ${String(minutes).padStart(2,'0')}M ${String(seconds).padStart(2,'0')}S`;
}

function markRelease(phase,current,next){
  const card=document.querySelector(`[data-release-phase="${phase}"]`),state=document.querySelector(`[data-phase-state="${phase}"]`);
  if(!card)return;
  card.classList.toggle('is-current',current?.phase===phase);
  card.classList.toggle('is-next',next?.phase===phase);
  if(state)state.textContent=current?.phase===phase?'CURRENT RELEASE':next?.phase===phase?'NEXT RELEASE':phase<Number(current?.phase||0)?'RELEASE CLOSED':'UPCOMING RELEASE';
}

async function loadAurevaPricing(){
  const section=document.querySelector('[data-aureva-pricing]');
  if(!section)return;
  const vipCard=document.querySelector('[data-vip-card]');
  if(vipCard)vipCard.hidden=true;
  let response,data;
  try{
    response=await fetch(`/api/public/pricing?event=${encodeURIComponent(slug||'')}`,{cache:'no-store'});
    data=await response.json();
  }catch{return;}
  if(!response.ok||data.event?.eventId!=='aureva-2026')return;
  section.hidden=false;
  const current=data.current||null,next=data.next||null;
  const phase1=data.phases?.find((phase)=>phase.phase===1),phase2=data.phases?.find((phase)=>phase.phase===2);
  const phase3=data.phases?.find(phase=>phase.phase===3);
  const p1=document.querySelector('[data-release-phase="1"] .release-price'),p2=document.querySelector('[data-release-phase="2"] .release-price'),p3=document.querySelector('[data-release-phase="3"] .release-price');
  const lock=document.querySelector('[data-sales-lock]');
  const approved=Boolean(data.scheduleComplete && phase1?.priceCents===5500 &&
    phase2?.priceCents===6500 && phase3?.priceCents===7500 &&
    phase1.name==='FIRST LIGHT RELEASE' && phase2.name==='FULL RADIANCE' && phase3.name==='ZENITH' &&
    Date.parse(phase1.endsAt)===Date.parse('2027-01-10T00:00:00-10:00') &&
    Date.parse(phase2.endsAt)===Date.parse('2027-01-17T00:00:00-10:00'));
  // Stale Netlify variables cannot overwrite the owner-approved static prices.
  if(!approved){
    if(p1)p1.textContent='$55';
    if(p2)p2.textContent='$65';
    if(p3)p3.textContent='$75';
    if(lock)lock.textContent='Admission sales are not available while approved release pricing is being certified. Request Passage to apply.';
    const counterWrap=document.querySelector('[data-release-countdown-wrap]');
    if(counterWrap)counterWrap.hidden=true;
    for(const phase of [1,2,3]){
      const state=document.querySelector(`[data-phase-state="${phase}"]`);
      if(state)state.textContent=`PHASE ${['I','II','III'][phase-1]}`;
    }
    if(countdownTimer)clearInterval(countdownTimer);
    if(pricingRefreshTimer)clearTimeout(pricingRefreshTimer);
    pricingRefreshTimer=setTimeout(loadAurevaPricing,60000);
    return;
  }
  if(vipCard&&Number.isSafeInteger(data.vip?.priceCents)&&data.vip.priceCents>current?.priceCents){
    text('[data-vip-public-price]',money(data.vip.priceCents));
    text('[data-vip-public-copy]',`Includes the current release admission, ${data.vip.drinkCredits} drink credits and late checkout / car camping until ${data.vip.departureTime} HST. One payment. ${data.salesOpen?'Available to eligible guests.':'Planned price; sales are not yet open.'}`);
    vipCard.hidden=false;
  }
  if(p1)p1.textContent=money(phase1.priceCents);
  if(p2)p2.textContent=money(phase2.priceCents);
  if(p3)p3.textContent=money(phase3.priceCents);
  [1,2,3].forEach((phase)=>markRelease(phase,current,next));
  if(!data.salesOpen){
    const state1=document.querySelector('[data-phase-state="1"]');
    const state2=document.querySelector('[data-phase-state="2"]');
    if(state1)state1.textContent=Date.now()<Date.parse(phase1.endsAt)?'PLANNED FIRST LIGHT':'FIRST LIGHT CLOSED';
    if(state2)state2.textContent=Date.now()<Date.parse(phase2.endsAt)?'FULL RADIANCE · PLANNED':'FULL RADIANCE CLOSED';
    const state3=document.querySelector('[data-phase-state="3"]');
    if(state3)state3.textContent='ZENITH · PLANNED';
  }
  if(lock)lock.textContent=data.salesOpen?`${current?.name||'Admission'} is now available at ${money(current?.priceCents)}.`:'Ticket sales remain locked while final production systems are certified.';
  const wrap=document.querySelector('[data-release-countdown-wrap]'),counter=document.querySelector('[data-release-countdown]'),label=document.querySelector('[data-release-countdown-label]');
  if(countdownTimer)clearInterval(countdownTimer);
  if(data.salesOpen&&current?.endsAt&&counter){
    if(wrap)wrap.hidden=false;
    if(label)label.textContent=current.phase===1?'FIRST LIGHT FADES IN':'FULL RADIANCE FADES IN';
    const target=Date.parse(current.endsAt);
    const tick=()=>{
      const remaining=target-Date.now();
      counter.textContent=countdownText(remaining);
      if(remaining<=0){clearInterval(countdownTimer);countdownTimer=null;setTimeout(loadAurevaPricing,800);}
    };
    tick();countdownTimer=setInterval(tick,1000);
  }else if(wrap)wrap.hidden=true;
  if(pricingRefreshTimer)clearTimeout(pricingRefreshTimer);
  pricingRefreshTimer=setTimeout(loadAurevaPricing,60000);
}

(async()=>{
  const r=await fetch(`/api/events?slug=${encodeURIComponent(slug||'')}`);if(!r.ok)throw 0;
  const{event:e}=await r.json();
  document.body.dataset.realm=e.realm;
  document.title=`${e.name} - ENTER WILD ONES`;
  text('[data-eyebrow]',e.copy.eyebrow);text('[data-name]',e.name);text('[data-description]',e.copy.description);text('[data-tagline]',e.copy.tagline);
  text('[data-date]',fmt.format(new Date(e.startsAt)));text('[data-time]',`${fmtTime.format(new Date(e.startsAt))}–${fmtTime.format(new Date(e.endsAt))} HST`);text('[data-age]',`${e.minimumAge}+`);text('[data-status]',e.ticketSalesOpen?'TICKETS OPEN':e.applicationOpen?'PASSAGE REQUESTS OPEN':String(e.status).toUpperCase());
  const w=worlds[e.realm];
  if(w){
    html('[data-doctrine-index]',w.index);
    html('[data-doctrine-title]',w.title);
    text('[data-doctrine-energy-title]',w.energyTitle);text('[data-doctrine-energy-copy]',w.energyCopy);
    text('[data-doctrine-sound-title]',w.soundTitle);text('[data-doctrine-sound-copy]',w.soundCopy);
    text('[data-doctrine-ritual-title]',w.ritualTitle);text('[data-doctrine-ritual-copy]',w.ritualCopy);
  }
  if(e.eventId==='aureva-2026')loadAurevaPricing();
  const actions=document.querySelector('[data-actions]'),title=document.querySelector('[data-action-title]'),copy=document.querySelector('[data-action-copy]');
  if(e.accessMode==='public'&&e.ticketSalesOpen){
    const a=document.createElement('a');a.className='button';a.href=`/public-tickets/${encodeURIComponent(e.slug)}`;a.textContent='Get Tickets';actions.prepend(a);title.textContent='PUBLIC TICKETS';copy.textContent=`Register the ticket holder and continue to secure ${e.name} checkout.`;
  }else if(e.applicationOpen&&e.routes.apply){
    const a=document.createElement('a');a.className='button';a.href=e.routes.apply;a.textContent='REQUEST PASSAGE';actions.prepend(a);title.textContent='REQUEST PASSAGE';copy.textContent=`Submit a passage request for ${e.name}. Each request is reviewed before an invitation is issued.`;
  }else if(e.ticketSalesOpen&&e.accessMode!=='public'){
    title.textContent='INVITATION CHECKOUT';copy.textContent=`${e.name} ticket sales are open for approved guests. Redeem your invitation to verify access and continue to secure checkout.`;
  }else if(e.accessMode==='public'){
    title.textContent='TICKETS COMING SOON';copy.textContent=`Public ticket sales for ${e.name} have not opened yet. Your Wild Ones Passport remains the home for this realm when sales begin.`;
  }else{
    title.textContent='ACCESS NOT YET OPEN';copy.textContent=e.eventId==='aureva-2026'?'AUREVA admission pricing is now published. Checkout remains locked until the final production certification is complete. Existing approved guests can still redeem a valid invitation.':`${e.name} access is not accepting new requests yet. Existing approved guests can still redeem a valid invitation.`;
  }
})().catch(()=>{text('[data-name]','REALM NOT FOUND');text('[data-description]','This realm could not be loaded. Return to The Four Realms and try again.');});
