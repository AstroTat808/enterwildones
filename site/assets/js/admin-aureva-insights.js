const q=id=>document.getElementById(id);
const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'—';
const val=v=>v===null||v===undefined?'—':String(v);
const human=v=>val(v).replaceAll('_',' ');
const time=v=>{const d=new Date(v||'');return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(d)+' HST':'—';};
function el(tag,content,klass){const n=document.createElement(tag);if(content!==undefined)n.textContent=content;if(klass)n.className=klass;return n;}
function metrics(id,entries){q(id).replaceChildren(...entries.map(([label,value])=>{const card=el('div',undefined,'insight-metric');card.append(el('small',label),el('strong',val(value)));return card;}));}
function definitions(entries){const dl=el('dl');for(const [label,value] of entries)dl.append(el('dt',label),el('dd',val(value)));return dl;}
let snapshot=null,loading=false;
function render(d){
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
  renderRoster();
  q('insights-data').hidden=false;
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
  if(loading)return;loading=true;q('refresh-insights').disabled=true;
  try{
    const response=await fetch('/api/admin/aureva-insights',{cache:'no-store',credentials:'same-origin'});
    if(response.status===401){snapshot=null;q('insights-data').hidden=true;q('roster-list').replaceChildren();location.replace('/admin');return;}
    if(!response.ok)throw new Error('Unavailable');
    const data=await response.json();
    if(!data.capacity||!data.revenue||!data.vip||!Array.isArray(data.roster)||!Array.isArray(data.tiers?.rows))throw new Error('Incomplete snapshot');
    snapshot=data;render(data);
    q('insights-status').classList.remove('insight-stale');q('insights-status').textContent='Updated '+time(data.generatedAt)+' · recorded USD payments and inventory. Provider and ledger updates may arrive between refreshes.';
  }catch{
    snapshot=null;q('insights-data').hidden=true;q('roster-list').replaceChildren();
    q('insights-status').classList.add('insight-stale');q('insights-status').textContent='Current figures unavailable. Previous data hidden until a fresh verified snapshot is loaded.';
  }finally{loading=false;q('refresh-insights').disabled=false;}
}
q('vip-search').addEventListener('input',renderRoster);q('vip-filter').addEventListener('change',renderRoster);q('clear-vip-filter').addEventListener('click',()=>{q('vip-search').value='';q('vip-filter').value='all';renderRoster();});
q('refresh-insights').addEventListener('click',refresh);
setInterval(()=>{if(!document.hidden&&q('auto-refresh').checked)refresh();},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&q('auto-refresh').checked)refresh();});
refresh();
