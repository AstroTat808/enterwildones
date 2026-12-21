import { buildBudget,profitScenarios } from './aureva-profit.mjs';
import { monitorFields,currentSnapshot,salesPulse,salesMomentum } from './aureva-monitor.mjs';
import { projectSellout } from './aureva-forecast.mjs';
const q=id=>document.getElementById(id);
const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'—';
const val=v=>v===null||v===undefined?'—':String(v);
const human=v=>val(v).replaceAll('_',' ');
const time=v=>{const d=new Date(v||'');return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(d)+' HST':'—';};
function el(tag,content,klass){const n=document.createElement(tag);if(content!==undefined)n.textContent=content;if(klass)n.className=klass;return n;}
function metrics(id,entries){q(id).replaceChildren(...entries.map(([label,value])=>{const card=el('div',undefined,'insight-metric');card.append(el('small',label),el('strong',val(value)));return card;}));}
function definitions(entries){const dl=el('dl');for(const [label,value] of entries)dl.append(el('dt',label),el('dd',val(value)));return dl;}
let snapshot=null,loading=false,receivedAt=null,budget=null,monitorOpen=false,nativeMonitor=false,wakeLock=null,monitorVersion=0,monitorSnapshot=null;
function renderMomentum(pulse){
  const m=salesMomentum(snapshot,pulse),r=m.revenue,v=m.velocity;
  for(const [id,value] of [['net',r?.net],['gross',r?.gross],['admission',r?.admissions],['addon',r?.addons]])q('momentum-'+id).textContent=money(value);
  q('momentum-revenue-note').textContent=r?'Recorded USD amounts, less settled refunds in net, before fees and taxes. '+r.review+' payments for review · '+r.unknownRefunds+' refund amounts unverified.':'Current recorded receipts unavailable.';
  q('momentum-24h').textContent=v?String(v.last24h):'—';
  q('momentum-7d').textContent=v?v.last7d+' · '+(v.last7d/7).toFixed(1)+'/day':'—';
  q('momentum-velocity-note').textContent=v?'Counts are current verified active paid admissions by payment confirmation time (rolling windows). '+(!v.observed24h?'A complete day of observed history is not yet available. ':!v.observed7d?'A complete week of observed history is not yet available. ':''):'Verified timestamped sales pace unavailable.';
  const format=p=>!p?'—':p.state==='estimated'?time(p.at):p.state==='beyond'?'Beyond event start':'Insufficient history';
  q('momentum-recent').textContent=format(m.projections?.recent);
  q('momentum-baseline').textContent=format(m.projections?.baseline);
  q('momentum-forecast-note').textContent=m.reason;
}
function renderPulse(){
  const pulse=salesPulse(snapshot,receivedAt,performance.now(),Date.now()),clock=pulse.timing,c=pulse.inventory,paid=pulse.paid;
  renderMomentum(pulse);
  const status=q('pulse-sales'),progress=q('pulse-progress');
  // Do not continuously announce the seconds or unchanged sales status to assistive technology.
  const sales=pulse.salesOpen===true?'Sales flag enabled · checkout protections apply':pulse.salesOpen===false?'Sales locked':'Sales status unavailable';
  if(status.textContent!==sales)status.textContent=sales;
  status.dataset.state=pulse.salesOpen===true?'open':pulse.salesOpen===false?'closed':'unknown';
  q('pulse-clock-label').textContent=clock?(clock.state==='before'?'Event begins in':clock.state==='live'?'Event underway · ends in':'Event concluded'):'Event countdown unavailable';
  q('pulse-date').textContent=clock?'Starts '+time(clock.startsAt)+' · Ends '+time(clock.endsAt):'';
  q('pulse-countdown').hidden=!clock||clock.state==='ended';
  ['days','hours','minutes','seconds'].forEach((id,i)=>q('pulse-'+id).textContent=clock?String(clock.parts[i]).padStart(2,'0'):'—');
  for(const [id,value] of [['available',c?.remaining],['paid',paid?.count],['held',c?.held],['capacity',c?.capacity]])q('pulse-'+id).textContent=val(value);
  progress.hidden=!paid;progress.max=paid?.capacity||1;progress.value=paid?.count||0;
  q('pulse-progress-label').textContent=paid
    ?paid.count+' of '+paid.capacity+' verified active paid admissions ('+(100*paid.count/paid.capacity).toFixed(1)+'%) · '+paid.complimentary+' complimentary · '+paid.sandbox+' sandbox · '+paid.other+' other occupied / review'
    :c?'Verified paid progress unavailable; admission payment records require review.':'Current availability and paid progress withheld until a fresh reconciled snapshot is available.';
  q('pulse-updated').textContent=pulse.fresh?'Snapshot '+time(snapshot.generatedAt)+' · refreshes every 30 seconds when enabled.':'Current snapshot unavailable or expired.';
}
function render(d){
  renderPulse();
  const c=d.capacity,r=d.revenue,v=d.vip;
  metrics('capacity-metrics',[['Approved capacity',c.capacity],['Database capacity',c.databaseCapacity],['Issued admissions',c.issued],['Checkout holds',c.held],['Available admissions',c.remaining],['Occupied ticket records',c.occupiedTicketRecords],['Complimentary occupied',c.complimentaryOccupied],['Sandbox occupied (review)',c.sandboxOccupied]]);
  q('inventory-note').textContent=c.note;
  q('capacity-track').hidden=!c.ready;
  q('capacity-track').setAttribute('aria-label',c.ready?c.issued+' issued, '+c.held+' held, '+c.remaining+' available':'Capacity not reconciled');
  q('issued-bar').style.width=c.ready?(100*c.issued/c.capacity)+'%':'0%';q('held-bar').style.width=c.ready?(100*c.held/c.capacity)+'%':'0%';
  q('capacity-legend').textContent=c.ready?c.issued+' issued · '+c.held+' held · '+c.remaining+' available':'Availability withheld until reconciliation passes.';
  q('current-release').textContent=d.offer?'Current scheduled release: '+d.offer.name+' · '+money(d.offer.priceCents)+(d.offer.next?' · Next '+d.offer.next.name+' '+money(d.offer.next.priceCents)+' on '+time(d.offer.next.startsAt):''):'Approved release configuration is unavailable.';
  q('sales-state').textContent=d.salesOpen?'Sales flag enabled; all launch and checkout protections still apply.':'Public admission sales locked.';
  metrics('revenue-metrics',[['Recorded gross receipts',money(r.grossCents)],['Settled refunds',money(r.settledRefundCents)],['Refund amounts unverified',r.unknownRefunds],['Admission net receipts',money(r.admissionRevenueCents)],['Add-on net receipts',money(r.addonRevenueCents)],['Total net receipts',money(r.totalNetRevenueCents)],['VIP passes sold (gross)',v.vipTicketSales],['VIP upgrade orders (gross)',v.vipUpgradeOrders],['VIP upgrade net revenue',money(v.vipUpgradeNetRevenueCents)],['Total VIP net revenue (subset)',money(v.vipNetRevenueCents)],['Payments requiring review',r.reviewPayments],['Sandbox payment records excluded',r.excludedSandboxPayments]]);
  q('tier-cards').replaceChildren(...d.tiers.rows.map(t=>{const card=el('article',undefined,'tier-card');card.append(el('h3',t.name),el('p',t.priceCents===null?'Original tier not verified':money(t.priceCents)+' admission'),definitions([['Gross admission orders',t.orders],['Standard orders',t.standardOrders],['VIP orders',t.vipOrders],['Active paid admissions',t.activeAdmissions],['Admission net',money(t.admissionNetCents)],['Attached add-on net',money(t.attachedAddonNetCents)]]));return card;}));
  q('tier-note').textContent=d.tiers.unmatchedAdmissionOrders+' admission order(s) require ticket identity reconciliation. Historical/unclassified prices are never assigned to the current release.';
  metrics('roster-metrics',[['Active VIP roster',d.rosterSummary.active],['Inactive / refunded',d.rosterSummary.inactive],['Guests needing review',d.rosterSummary.review],['Drink ledger review',d.rosterSummary.ledgerReview],['Unmatched VIP orders',d.rosterSummary.unmatchedVipOrders]]);
  if(!d.ledgerAvailable)q('roster-metrics').append(el('p','Neon drink ledger unavailable. Balances are not estimated.','insight-stale'));
  renderCommand(d.command);
  renderForecast();
  renderProfit();
  renderMonitor();
  renderRoster();
  q('insights-data').hidden=false;
}
function feed(id,rows,format,empty){
  const root=q(id);root.replaceChildren();
  for(const row of rows){const node=el('article',undefined,'command-feed-row');node.append(el('strong',row.guestName||row.ticketId),el('small',row.ticketId+(row.vip?' · VIP':'')),el('p',format(row)));root.append(node);}
  if(!rows.length)root.append(el('p',empty,'muted'));
}
function renderCommand(c){
  if(!c){q('command-metrics').replaceChildren();q('command-note').textContent='Command data unavailable.';for(const id of ['command-arrivals','command-drinks','command-late'])q(id).replaceChildren();return;}
  metrics('command-metrics',[['Verified eligible admissions',c.eligibleAdmissions],['Recorded check-ins',c.checkedIn],['Not yet checked in',c.notCheckedIn],['Arrival rate',c.checkinRate===null?'—':c.checkinRate+'%'],['Active VIP',c.activeVip],['VIP checked in',c.vipCheckedIn],['Active late stay',c.lateStayActive],['Late stay checked in',c.lateStayCheckedIn],['Verified drink packages',c.verifiedDrinkPackages],['Wristbands activated',c.wristbandsActivated],['Active drink credits issued',c.drinkCreditsPurchased],['Active drink credits redeemed',c.drinkCreditsRedeemed],['Active drink credits remaining',c.drinkCreditsRemaining],['Ticket records needing review',c.reviewTickets],['Orphan active benefits',c.orphanBenefits]]);
  q('command-note').textContent='Verified records only. '+(c.drinkTotalsReady?'Active drink totals reconcile to Neon.':'Drink totals withheld: ledger unavailable or inconsistent active drink records.')+' '+c.drinkLedgerReview+' drink record(s) require review. Inactive or refunded credits are not included.';
  feed('command-arrivals',c.recentCheckins,x=>time(x.checkedInAt),'No verified check-ins recorded.');
  feed('command-drinks',c.recentDrinkActivity,x=>x.creditsRedeemed+' redeemed · '+x.creditsRemaining+' remaining · '+time(x.updatedAt),'No verified ledger activity recorded.');
  feed('command-late',c.lateStayGuests,x=>(x.checkedIn?'Checked in':'Not checked in')+' · Depart '+x.departureTime+' HST','No verified active late-stay benefits.');
}
function renderForecast(){
  const f=snapshot?.forecast,controls=q('forecast-controls'),slider=q('forecast-vip-share');
  if(!f?.available||!snapshot?.capacity?.ready){controls.hidden=true;q('forecast-cards').replaceChildren();q('forecast-note').textContent=f?.reason||'Verified remaining admissions and pricing are required.';return;}
  controls.hidden=false;slider.disabled=f.phases.some(p=>!Number.isSafeInteger(p.vipPriceCents));
  if(slider.disabled)slider.value='0';
  const share=Number(slider.value);q('forecast-share-label').textContent=share+'%';
  q('forecast-note').textContent=f.remaining+' available admissions · '+val(f.held)+' held (excluded) · '+money(f.currentNetCents)+' recorded net receipts. '+(slider.disabled?'VIP package pricing is unavailable; GA-only scenarios.':'Scenario estimates, not guaranteed sales.');
  const scenarios=projectSellout(f,share);
  q('forecast-cards').replaceChildren(...scenarios.map(p=>{const card=el('article',undefined,'tier-card');card.append(el('h3',p.name),el('p',p.startsAt?'Release begins '+time(p.startsAt):'Current first release'),definitions([['GA price',money(p.admissionPriceCents)],['VIP price',money(p.vipPriceCents)],['GA guests',p.ga],['VIP guests',p.vip],['Additional gross receipts',money(p.additionalCents)],['Potential combined receipts',money(p.totalReceiptsCents)]]));return card;}));
}
const profitIds={talent:'cost-talent',production:'cost-production',venue:'cost-venue',admin:'cost-admin',other:'cost-other',staffCount:'staff-count',staffHours:'staff-hours',staffRate:'staff-rate',staffExtra:'staff-extra',existing:'cost-existing',perGuest:'cost-guest',perVip:'cost-vip',existingFees:'fee-existing',feePercent:'fee-percent',feeFlat:'fee-flat'};
function renderProfit(){
  const f=snapshot?.forecast,results=q('profit-results');
  const enabled=Boolean(currentSnapshot(snapshot,receivedAt,performance.now(),Date.now())&&snapshot?.capacity?.ready&&f?.available&&snapshot?.revenue?.currency==='usd'&&
    Number.isSafeInteger(f.currentNetCents)&&f.currentNetCents===snapshot.revenue.totalNetRevenueCents&&
    f.remaining===snapshot.capacity.remaining&&f.held===snapshot.capacity.held);
  q('profit-calculate').disabled=!enabled;
  q('profit-base').textContent=enabled?money(f.currentNetCents)+' recorded net receipts · '+f.remaining+' unheld admission places · '+f.held+' held (excluded).':'Refresh to verify current receipts, remaining inventory and approved prices before estimating profit.';
  results.hidden=true;q('profit-cards').replaceChildren();q('profit-cost-metrics').replaceChildren();
  if(!enabled){q('profit-status').textContent='Current data unavailable; no estimate displayed.';return;}
  if(snapshot.revenue.reviewPayments!==0||snapshot.revenue.unknownRefunds!==0){
    q('profit-calculate').disabled=true;
    q('profit-status').textContent='Resolve outstanding payment and refund reviews before estimating profitability.';
    return;
  }
  if(!budget){q('profit-status').textContent='Enter and confirm your budget to calculate scenarios.';return;}
  const share=Number(q('forecast-vip-share').value),scenarios=profitScenarios(f,share,budget);
  if(!scenarios.length){q('profit-status').textContent='These assumptions cannot be calculated safely.';return;}
  metrics('profit-cost-metrics',[['Fixed production budget',money(budget.fixedCents)],['Staffing budget',money(budget.staffingCents)],['Existing guest variable costs',money(budget.existingCostsCents)],['Fees already incurred',money(budget.existingFeesCents)],['Total committed / planned base cost',money(budget.baseCostsCents)],['Current receipts less base costs',money(f.currentNetCents-budget.baseCostsCents)]]);
  q('profit-cards').replaceChildren(...scenarios.map(p=>{
    const card=el('article',undefined,'tier-card profit-card');card.append(el('h3',p.name),el('p',p.profitCents>=0?'Projected surplus':'Projected loss'),el('strong',money(p.profitCents),p.profitCents>=0?'profit-positive':'profit-negative'));
    const be=p.breakEven,stable=p.stableBreakEven;
    const beText=be?(be.quantity===0?'Already covered at these assumptions':be.quantity+' additional paid admissions ('+be.ga+' GA / '+be.vip+' VIP)'):'Not achievable with available inventory';
    card.append(definitions([['Sellout GA / VIP',p.ga+' / '+p.vip],['Future ticket receipts',money(p.futureReceiptsCents)],['Estimated future processing fees',money(p.futureFeesCents)],['Future guest variable costs',money(p.futureVariableCents)],['Combined receipts',money(p.totalReceiptsCents)],['Total projected event costs',money(p.totalCostsCents)],['Projected margin',p.marginPercent===null?'—':p.marginPercent+'%'],['First break-even',beText]]));
    if(be&&!stable)card.append(el('p','Warning: this mix can reach break-even temporarily but fall below it at a later sales count.','insight-stale'));
    else if(be&&stable.quantity!==be.quantity)card.append(el('p','Sustained break-even from '+stable.quantity+' additional admissions through sellout.','insight-stale'));
    return card;
  }));
  q('profit-status').textContent='Scenario only · '+share+'% target VIP mix · includes entered budget and estimated processing fees, not final accounting profit.';
  results.hidden=false;
}
function readBudget(){const input=Object.fromEntries(Object.entries(profitIds).map(([k,id])=>[k,q(id).value]));input.confirmed=q('profit-confirmed').checked;return buildBudget(input);}
function clearBudget(){budget=null;renderProfit();}
function renderMonitor(){
  if(!monitorOpen)return;
  q('monitor-clock').textContent=time(new Date().toISOString());
  const fresh=currentSnapshot(snapshot,receivedAt,performance.now(),Date.now());
  if(!fresh){if(monitorSnapshot!==null)q('monitor-metrics').replaceChildren();monitorSnapshot=null;q('monitor-status').textContent='DATA UNAVAILABLE / STALE — waiting for a verified refresh.';q('monitor-status').classList.add('insight-stale');return;}
  if(monitorSnapshot!==snapshot){metrics('monitor-metrics',monitorFields(snapshot));monitorSnapshot=snapshot;}
  q('monitor-status').classList.remove('insight-stale');
  const status='LIVE SNAPSHOT · Updated '+time(snapshot.generatedAt)+' · refresh every 30 seconds while visible'+(snapshot.command.reviewTickets||snapshot.command.drinkLedgerReview?' · reconciliation review required':'');
  if(q('monitor-status').textContent!==status)q('monitor-status').textContent=status;
}
async function acquireWake(){
  if(!monitorOpen||document.hidden||wakeLock||!navigator.wakeLock?.request)return;
  const version=monitorVersion;
  try{const lock=await navigator.wakeLock.request('screen');if(!monitorOpen||version!==monitorVersion||document.hidden){await lock.release();return;}
    wakeLock=lock;q('monitor-wake').textContent='Display wake lock active (browser supported).';
    lock.addEventListener('release',()=>{if(wakeLock===lock){wakeLock=null;q('monitor-wake').textContent='Display wake lock inactive.';}});
  }catch{q('monitor-wake').textContent='Browser did not grant a screen wake lock; use device display settings if needed.';}
}
function releaseWake(){const lock=wakeLock;wakeLock=null;if(lock)lock.release().catch(()=>{});q('monitor-wake').textContent='';}
async function openMonitor(){
  if(monitorOpen)return;
  monitorOpen=true;nativeMonitor=false;monitorSnapshot=null;const version=++monitorVersion;
  const board=q('command-monitor');board.hidden=false;document.body.classList.add('monitor-mode');
  for(const node of document.querySelectorAll('body > header, body > main'))node.inert=true;
  q('close-monitor').focus();renderMonitor();refresh();
  // Native fullscreen needs a direct user gesture; CSS monitor remains usable
  // if permission is denied or a mobile browser has no fullscreen API.
  if(board.requestFullscreen){try{await board.requestFullscreen();if(monitorOpen&&monitorVersion===version){nativeMonitor=document.fullscreenElement===board;}else if(document.fullscreenElement===board)await document.exitFullscreen();}catch{}}
  if(monitorOpen&&monitorVersion===version)acquireWake();
}
function closeMonitor(){
  if(!monitorOpen)return;monitorOpen=false;monitorVersion++;nativeMonitor=false;releaseWake();
  const board=q('command-monitor');if(document.fullscreenElement===board)document.exitFullscreen?.().catch(()=>{});
  board.hidden=true;monitorSnapshot=null;q('monitor-metrics').replaceChildren();document.body.classList.remove('monitor-mode');
  for(const node of document.querySelectorAll('body > header, body > main'))node.inert=false;
  (snapshot?q('open-monitor'):q('refresh-insights')).focus({preventScroll:true});
}
async function downloadExport(kind,button){
  if(button.disabled)return;
  button.disabled=true;q('export-status').textContent='Preparing fresh authorized snapshot…';
  try{
    const r=await fetch('/api/admin/aureva-insights?export='+encodeURIComponent(kind),{headers:{'X-Requested-With':'AurevaInsights'},cache:'no-store',credentials:'same-origin'});
    if(r.status===401||r.status===403){clearSnapshot();q('profit-form').reset();closeMonitor();location.replace('/admin');return;}
    if(r.redirected||!r.ok||!r.headers.get('content-type')?.startsWith('text/csv'))throw new Error('Export unavailable');
    const blob=await r.blob();
    if(!snapshot||!blob.size)throw new Error('Expired export');
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='aureva-'+kind+'-'+new Date().toISOString().slice(0,10)+'.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    q('export-status').textContent='CSV download initiated. Keep guest records private.';
  }catch{q('export-status').textContent='CSV export unavailable. No file was downloaded.';}finally{button.disabled=false;}
}
function clearSnapshot(){
  snapshot=null;receivedAt=null;renderPulse();renderMonitor();renderProfit();
  q('insights-data').hidden=true;
  for(const id of ['roster-list','vip-search','command-arrivals','command-drinks','command-late','forecast-cards']){
    if(id==='vip-search')q(id).value='';
    else q(id).replaceChildren();
  }
}
function renderRoster(){
  if(!snapshot)return;
  const needle=q('vip-search').value.trim().toLowerCase(),filter=q('vip-filter').value;
  const rows=snapshot.roster.filter(x=>(filter==='all'||(filter==='ledger'?x.ledgerNeedsReview:x.vipStatus===filter))&&(!needle||[x.guestName,x.email,x.ticketId].some(y=>String(y||'').toLowerCase().includes(needle))));
  const oldOpen=new Set([...q('roster-list').querySelectorAll('details[open]')].map(n=>n.dataset.ticketId));
  const focused=document.activeElement?.closest?.('summary')?.parentElement?.dataset?.ticketId;
  const cards=rows.map(x=>{
    const row=el('article',undefined,'vip-entry');
    const card=el('details',undefined,'vip-guest');card.dataset.ticketId=x.ticketId;card.dataset.vipStatus=x.vipStatus;card.open=oldOpen.has(x.ticketId);
    const summary=el('summary'),name=el('header',undefined,'guest-heading'),status=el('strong',x.vipStatus==='active'?'ACTIVE VIP':x.vipStatus==='review'?'REVIEW':'INACTIVE');
    name.append(el('strong',x.guestName),el('small',x.ticketId+' · '+x.source));summary.append(status,el('span','Details'));
    summary.setAttribute('aria-label',status.textContent+' · Details for '+x.guestName+' · '+x.ticketId);
    card.append(summary);row.append(name,card);
    const detail=el('div',undefined,'guest-detail'),guest=el('section'),drink=el('section'),late=el('section'),payments=el('section',undefined,'guest-payments');
    guest.append(el('h3','Guest'),definitions([['Email',x.email],['Admission',human(x.ticketStatus)],['Release',x.release],['Checked in',x.checkedIn?'Yes':'No']]));
    drink.append(el('h3','Drink credits'),definitions([['Benefit',human(x.drink?.status)],['Purchased',x.drink?.creditsPurchased],['Redeemed',x.drink?.creditsRedeemed],['Remaining',x.drink?.creditsRemaining],['Wristband',x.drink?.wristbandActivated===null||x.drink?.wristbandActivated===undefined?'—':x.drink.wristbandActivated?'Activated':'Not activated']]));
    if(x.drink&&!x.drink.ledgerVerified)drink.append(el('p','Ledger unavailable or mismatched; review required.','insight-stale'));
    if(x.drink&&x.drink.status!=='active')drink.append(el('p','Historical balance only; benefit is not active.','muted'));
    late.append(el('h3','Late checkout / Afterglow'),definitions([['Benefit',human(x.lateStay?.status)],['Departure',x.lateStay?.departureTime],['Original amount',money(x.lateStay?.priceCents)]]));
    payments.append(el('h3','Payment & refund history'),el('p','Recorded payment summaries and item-level refund events. Do not add these amounts together; item refunds may be included in the payment summary.','muted'));
    for(const p of x.payments){
      const item=el('article',undefined,'guest-payment');
      item.append(el('strong',p.type+' · '+human(p.status)),el('p',p.paymentId),el('p','Original '+money(p.originalCents)+' · Recorded settled refunds '+money(p.settledRefundCents)));
      if(p.refundAmountUncertain)item.append(el('p','Refund amount or allocation needs reconciliation.','insight-stale'));
      if(p.refundId)item.append(el('p','Recorded refund: '+p.refundId));
      if(p.refundItems.length){const list=el('ul');for(const r of p.refundItems)list.append(el('li',human(r.addonType)+' · '+money(r.amountCents)+' · '+human(r.status)+' · '+r.refundId+' · '+time(r.updatedAt)));item.append(list);}
      payments.append(item);
    }
    if(!x.payments.length)payments.append(el('p','No matching confirmed live payment record. Review guest identity.','insight-stale'));
    detail.append(guest,drink,late,payments);card.append(detail);return row;
  });
  q('roster-list').replaceChildren(...cards);
  q('roster-count').textContent=rows.length+' of '+snapshot.roster.length+' guest records';
  if(!rows.length)q('roster-list').append(el('p','No VIP records match the current filters.','muted'));
  if(focused)[...q('roster-list').querySelectorAll('details')].find(n=>n.dataset.ticketId===focused)?.querySelector('summary')?.focus({preventScroll:true});
}
async function refresh(){
  if(loading)return;loading=true;q('monitor-refresh').disabled=true;q('refresh-insights').disabled=true;
  try{
    const response=await fetch('/api/admin/aureva-insights',{cache:'no-store',credentials:'same-origin'});
    if(response.status===401||response.status===403){clearSnapshot();q('profit-form').reset();closeMonitor();location.replace('/admin');return;}
    if(!response.ok)throw new Error('Unavailable');
    const data=await response.json();
    if(!data.capacity||!data.revenue||!data.vip||!Array.isArray(data.roster)||!Array.isArray(data.tiers?.rows))throw new Error('Incomplete snapshot');
    snapshot=data;receivedAt=performance.now();render(data);
    q('insights-status').classList.remove('insight-stale');q('insights-status').textContent='Updated '+time(data.generatedAt)+' · recorded USD payments and inventory. Provider and ledger updates may arrive between refreshes.';
  }catch{
    clearSnapshot();
    q('insights-status').classList.add('insight-stale');q('insights-status').textContent='Current figures unavailable. Previous data hidden until a fresh verified snapshot is loaded.';
  }finally{loading=false;q('monitor-refresh').disabled=false;q('refresh-insights').disabled=false;}
}
q('vip-search').addEventListener('input',renderRoster);q('vip-filter').addEventListener('change',renderRoster);q('clear-vip-filter').addEventListener('click',()=>{q('vip-search').value='';q('vip-filter').value='all';renderRoster();});
q('refresh-insights').addEventListener('click',refresh);
q('forecast-vip-share').addEventListener('input',()=>{renderForecast();renderProfit();});
q('profit-form').addEventListener('submit',event=>{event.preventDefault();budget=readBudget();renderProfit();if(!budget)q('profit-status').textContent='Check required amounts, fee ranges and the staffing group (count, hours and rate must all be positive or all zero).';});
q('profit-form').addEventListener('input',e=>{
  if(e.target!==q('profit-confirmed'))q('profit-confirmed').checked=false;
  clearBudget();
});
q('profit-form').addEventListener('reset',()=>{budget=null;setTimeout(renderProfit,0);});
q('open-monitor').addEventListener('click',openMonitor);
q('close-monitor').addEventListener('click',closeMonitor);
q('monitor-refresh').addEventListener('click',refresh);
q('command-monitor').addEventListener('keydown',event=>{
  if(event.key!=='Tab')return;
  event.preventDefault();
  const target=document.activeElement===q('close-monitor')&&!q('monitor-refresh').disabled?'monitor-refresh':'close-monitor';
  q(target).focus();
});
document.addEventListener('fullscreenchange',()=>{if(monitorOpen&&nativeMonitor&&!document.fullscreenElement)closeMonitor();});
document.addEventListener('keydown',event=>{if(monitorOpen&&event.key==='Escape'){event.preventDefault();closeMonitor();}});
q('export-vip').addEventListener('click',()=>downloadExport('vip-roster',q('export-vip')));
q('export-finance').addEventListener('click',()=>downloadExport('financial-reconciliation',q('export-finance')));
setInterval(()=>{
  if(!document.hidden)renderPulse();
  if(monitorOpen&&!document.hidden)renderMonitor();
  if(snapshot&&!q('profit-calculate').disabled&&!currentSnapshot(snapshot,receivedAt,performance.now(),Date.now()))renderProfit();
},1000);
setInterval(()=>{if(!document.hidden&&(monitorOpen||q('auto-refresh').checked))refresh();},30000);
document.addEventListener('visibilitychange',()=>{if(document.hidden){releaseWake();if(monitorOpen){receivedAt=null;renderMonitor();}return;}renderPulse();renderProfit();if(monitorOpen){renderMonitor();acquireWake();}if(monitorOpen||q('auto-refresh').checked)refresh();});
refresh();
