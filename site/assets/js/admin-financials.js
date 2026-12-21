import {splitScenario,compareBills,BUDGET_FIELDS,readRealmBudget,readSharedBudget,realmResult,cycleResult,validFinanceSnapshot} from './cycle-finance.mjs';
const q=id=>document.getElementById(id);
const colors={light:'#e7c777',balance:'#72e1d7',fire:'#ff9b59',night:'#c7a5ef'};
const money=n=>Number.isSafeInteger(n)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100):'—';
const date=(v,clock=false)=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium',...(clock?{timeStyle:'short'}:{}),timeZone:'Pacific/Honolulu'}).format(new Date(v))+(clock?' HST':'');
const node=(tag,text,klass)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(klass)n.className=klass;return n;};
let data=null,budgets=Object.create(null),shared=null,loading=false,loadedAt=null,expired=false;
const signed=n=>n>=0?'finance-positive':'finance-negative';
function metrics(id,items){q(id).replaceChildren(...items.map(([label,value,klass])=>{const c=node('div',undefined,'finance-metric');c.append(node('small',label),node('strong',value,klass));return c;}));}
function defs(items){const d=node('dl');for(const [label,value,klass] of items)d.append(node('dt',label),node('dd',value,klass));return d;}
function theme(n,r){n.style.setProperty('--realm-color',colors[r.realm]||'#e7c777');}
let ledgerVersion=0,ledger=null;
function clearLedger(){
  ledger=null;
  for(const id of ['actual-ledger-metrics','actual-ledger-realms'])q(id).replaceChildren();
  q('actual-ledger-status').textContent='Ledger snapshot expired. Refresh to compare bills.';
}
async function refreshLedger(snapshot){
  const version=++ledgerVersion,scope=q('finance-realm').value;
  q('open-accounting').href='/admin/accounting?realm='+encodeURIComponent(scope);
  const status=q('actual-ledger-status');
  clearLedger();
  status.textContent='Loading saved expense ledger…';
  try{
    const response=await fetch('/api/admin/accounting?view=summary',{cache:'no-store',credentials:'same-origin'});
    if(response.status===401){hideData('Session expired.',true);location.replace('/admin');return;}
    if(version!==ledgerVersion||data!==snapshot)return;
    if(response.status===503&&(await response.json()).locked===true){
      if(version!==ledgerVersion||data!==snapshot)return;
      status.textContent='Accounting is locked pending separate migration approval. No ledger balances are available.';return;
    }
    if(!response.ok)throw Error('Ledger unavailable');
    const d=await response.json();if(data!==snapshot||version!==ledgerVersion)return;
    const keys=['incurredCents','paidCents','outstandingCents','feeCents','billCount','overdueCount'],ids=[...snapshot.realms.map(r=>r.eventId),'shared'];
    if(d.currency!=='usd'||stale(d)||d.cycleId!==snapshot.cycleId||!Array.isArray(d.scopes)||d.scopes.length!==5||!d.totals||!ids.every(id=>d.scopes.filter(s=>s.scope===id).length===1)||!d.scopes.every(s=>keys.every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&s.incurredCents===s.paidCents+s.outstandingCents&&s.feeCents<=s.incurredCents&&s.overdueCount<=s.billCount&&(s.billCount>0)===(s.incurredCents>0))||!keys.every(k=>Number.isSafeInteger(d.totals[k])&&d.scopes.reduce((n,s)=>n+s[k],0)===d.totals[k]))throw Error('Ledger mismatch');
    ledger=d;
    comparison();
    const rows=d.scopes.filter(r=>scope==='all'||scope===r.scope);
    const t=scope==='all'?d.totals:rows[0],receipts=scope==='all'?snapshot.totals:selectedRealms()[0];
    metrics('actual-ledger-metrics',[['Recorded incurred expenses',money(t.incurredCents)],['Recorded vendor payments',money(t.paidCents)],['Outstanding vendor bills',money(t.outstandingCents)],['Recorded processor fees (included)',money(t.feeCents)],['Overdue bills',t.overdueCount],['Recorded receipts less entered bills',t.billCount&&!receipts.unknownRefunds&&!receipts.reviewExcluded?money(receipts.recordedNetCents-t.incurredCents):'—']]);
    q('actual-ledger-realms').replaceChildren(...rows.map(s=>{const r=snapshot.realms.find(x=>x.eventId===s.scope),c=node('article',undefined,'finance-metric');if(r)theme(c,r);c.append(node('h3',r?.name||'Shared cycle'),defs([['Entered incurred costs',money(s.incurredCents)],['Vendor payments',money(s.paidCents)],['Outstanding',money(s.outstandingCents)],['Receipts less entered costs',r&&!r.unknownRefunds&&!r.reviewExcluded&&s.billCount?money(r.recordedNetCents-s.incurredCents):'—']]));return c;}));
    status.textContent='Ledger as of '+date(d.generatedAt,true)+' · '+t.billCount+' entered non-voided bills. Contribution is incomplete until every expense is entered; it is not accounting profit. Shared costs deducted only in the cycle comparison.';
  }catch{if(data===snapshot&&version===ledgerVersion)status.textContent='Saved ledger unavailable or not migrated. No recorded expense totals shown.';}
}
function selectedRealms(){
  const scope=q('finance-realm').value;
  return data.realms.filter(r=>scope==='all'||scope===r.eventId);
}
function renderReceipts(){
  const picker=q('finance-realm');
  if(picker.options.length===1){
    for(const r of data.realms)picker.add(new Option(r.name,r.eventId));
    const initial=new URLSearchParams(location.search).get('realm');
    if(data.realms.some(r=>r.eventId===initial))picker.value=initial;
  }
  refreshLedger(data);
  const rows=selectedRealms(),all=picker.value==='all';
  const t=all?data.totals:rows[0];
  for(const id of ['shared-heading','profit-heading'])q(id).closest('section').hidden=!all;
  q('receipts-heading').textContent=all?'Cycle receipts':t.name+' receipts';
  q('compare-heading').textContent=all?'Realm financial comparison':t.name+' budget and projections';
  for(const el of q('realm-budgets').children)el.hidden=!all&&el.dataset.eventId!==picker.value;
  metrics('cycle-receipts',[['Recorded gross receipts',money(t.grossCents)],['Settled refunds',money(t.settledRefundCents)],['Recorded net receipts',money(t.recordedNetCents)],['Admission receipts',money(t.admissionRevenueCents)],['Add-on receipts',money(t.addonRevenueCents)],['VIP receipts (subset)',money(t.vipNetCents)],['VIP upgrade receipts (subset)',money(t.vipUpgradeNetCents)],['Refunds missing amounts',t.unknownRefunds],['Recognized paid orders',t.recognizedPayments],['Recognized admission orders',t.paidAdmissionOrders]]);
  const warning=q('finance-review');
  warning.textContent=t.reviewExcluded+' payment record(s) require reconciliation and are excluded; '+t.sandboxExcluded+' sandbox, '+t.pendingExcluded+' pending/expired, '+t.settledInactive+' settled inactive, '+t.duplicateRefunded+' duplicate-refunded record(s) excluded from current receipts.';
  warning.classList.toggle('finance-warning',t.reviewExcluded>0||t.unknownRefunds>0);
  const max=Math.max(1,...rows.map(r=>r.recordedNetCents));
  q('realm-bars').replaceChildren(...rows.map(r=>{const c=node('div',undefined,'finance-bar');theme(c,r);const label=node('div',undefined,'finance-bar-label');label.append(node('strong',r.name),node('span',money(r.recordedNetCents)));const track=node('div',undefined,'finance-bar-track'),bar=node('span');bar.style.width=(100*r.recordedNetCents/max)+'%';track.setAttribute('aria-hidden','true');track.append(bar);c.append(label,track);return c;}));
}
function clearSplit(){
  for(const input of q('split-inputs').querySelectorAll('input'))input.value='';
  comparison();
}
q('clear-split').addEventListener('click',clearSplit);
q('split-inputs').addEventListener('input',comparison);
function comparison(){
  if(!data)return;
  const amounts=Object.fromEntries([...q('split-inputs').querySelectorAll('input')].map(i=>[i.name,i.value]));
  const split=splitScenario(data.realms,budgets,shared,amounts);
  q('split-panel').hidden=!split;
  if(split){
    const remainder=split.difference;
    q('split-status').textContent=split.byRealm
      ? money(split.total)+' assigned. Review projected profit after shared costs in the realm comparison.'
      : remainder===undefined ? 'Assign '+money(split.total)+' across all four realms.'
      : remainder>0 ? money(remainder)+' left to assign.' : money(-remainder)+' over the shared total.';
  }
  if(ledger&&stale(ledger))clearLedger();
  q('realm-comparison').replaceChildren(...selectedRealms().map(r=>{
    const card=node('article',undefined,'realm-finance');theme(card,r);const b=r.reviewExcluded||r.unknownRefunds?null:realmResult(r,budgets[r.eventId]);
    card.append(node('h3',r.name),node('p','Realm '+r.cycleOrder+' · '+date(r.startsAt)),node('p',r.recognizedPayments?'Recorded live payment activity':'No recognized live payments in this source', 'muted'));
    card.append(defs([['Admission receipts',money(r.admissionRevenueCents)],['Add-on receipts',money(r.addonRevenueCents)],['Recorded net receipts',money(r.recordedNetCents)],['VIP receipts (subset)',money(r.vipNetCents)],['Paid admission orders',r.paidAdmissionOrders],['Excluded records needing review',r.reviewExcluded],['Original expense budget',money(b?.budgetCents)],['Entered incurred costs',money(b?.incurredCosts)],['Budget less incurred costs',money(b?.actualVarianceCents)],['Projected budget variance',money(b?.forecastVarianceCents)],['Entered-cost contribution',money(b?.currentContribution),b?signed(b.currentContribution):undefined],['Projected receipts',money(b?.projectedReceipts)],['Projected total expenses',money(b?.totalCosts)],['Projected profit before shared costs',money(b?.projectedProfit),b?signed(b.projectedProfit):undefined],['Projected margin',b?.margin!=null?b.margin.toFixed(2)+'%':'—'],['Additional receipts to cover entered budget',money(b?.additionalReceiptsToCoverBudget)]]));
    const bills=compareBills(b,ledger?.scopes.find(s=>s.scope===r.eventId));
    if(bills)card.append(defs([['Budget less recorded bills',money(bills.remaining)],['Entered costs less recorded bills',money(bills.difference)]]));
    const after=split?.byRealm?.[r.eventId];
    if(after)card.append(defs([['Shared cost scenario',money(after.share)],['Projected profit after shared costs',money(after.profit),signed(after.profit)]]));
    if(r.reviewExcluded||r.unknownRefunds)card.append(node('p','Reconcile flagged payments or missing refunds to see projections.','finance-warning'));else
    if(!b)card.append(node('p','Budget not confirmed. Profit is withheld.','muted'));return card;
  }));
  const result=cycleResult(data.realms,budgets,shared),status=q('cycle-profit-status');
  if(data.totals.reviewExcluded||data.totals.unknownRefunds){
    q('cycle-profit').replaceChildren();status.textContent='Consolidated estimates withheld pending payment and refund reconciliation.';return;
  }
  if(!result){const count=data.realms.filter(r=>budgets[r.eventId]).length;status.textContent=count+' of 4 realm budgets confirmed · '+(shared?'shared costs confirmed':'shared costs not confirmed')+'. Consolidated profit withheld until complete.';q('cycle-profit').replaceChildren();return;}
  status.textContent='Scenario based on entered budgets and recorded receipts; shared overhead deducted once.'+(data.totals.reviewExcluded?' Excluded payment records may change these figures.':'');
  metrics('cycle-profit',[['Original expense budget',money(result.budgetCents)],['Budget less incurred costs',money(result.actualVarianceCents)],['Projected budget variance',money(result.forecastVarianceCents)],['Recorded net receipts',money(result.recordedReceipts)],['Entered incurred costs',money(result.currentCosts)],['Entered-cost contribution',money(result.currentContribution),signed(result.currentContribution)],['Projected receipts',money(result.projectedReceipts)],['Remaining expense budget',money(result.remainingCosts)],['Shared overhead (included once)',money(result.sharedOverhead)],['Total projected costs',money(result.totalCosts)],['Projected cycle profit',money(result.projectedProfit),signed(result.projectedProfit)],['Projected cycle margin',result.margin===null?'—':result.margin.toFixed(2)+'%']]);
}
function makeInput(key,label){
  const l=node('label',label),input=node('input');input.name=key;input.type='number';input.min='0';input.max='1000000';input.step='0.01';input.inputMode='decimal';input.required=true;l.append(input);return l;
}
function makeBudgets(){
  if(q('realm-budgets').children.length)return;
  q('split-inputs').replaceChildren(...data.realms.map(r=>{
    const label=makeInput(r.eventId,r.name+' share');
    const input=label.querySelector('input');
    input.max='2000000';input.autocomplete='off';
    return label;
  }));
  q('realm-budgets').replaceChildren(...data.realms.map(r=>{
    const details=node('details',undefined,'realm-budget');theme(details,r);details.dataset.eventId=r.eventId;const title=node('summary');title.append(node('strong',r.name+' budget'));details.append(title,node('p','Enter actual incurred costs and remaining planned expenses in USD. Include processor fees separately. Enter zero explicitly for non-applicable items. Do not include shared costs here.','muted'));
    const form=node('form');form.autocomplete='off';const inputs=node('div',undefined,'finance-input-grid');for(const [key,label] of BUDGET_FIELDS)inputs.append(makeInput(key,label));form.append(inputs);
    const confirm=node('label',undefined,'finance-confirm'),checkbox=node('input');checkbox.type='checkbox';checkbox.name='confirmed';checkbox.required=true;confirm.append(checkbox,document.createTextNode(' I confirm these manual inputs include known realm costs and exclude shared overhead.'));form.append(confirm);
    const actions=node('div',undefined,'finance-actions'),apply=node('button','Apply budget','button'),reset=node('button','Clear','button ghost');apply.type='submit';reset.type='reset';actions.append(apply,reset);form.append(actions);
    const status=node('p','Not confirmed.','muted');status.setAttribute('role','status');status.classList.add('budget-status');details.append(form,status);
    const invalidate=()=>{delete budgets[r.eventId];status.textContent='Budget not confirmed.';comparison();};
    form.addEventListener('input',e=>{if(e.target!==checkbox)checkbox.checked=false;invalidate();});form.addEventListener('reset',invalidate);form.addEventListener('submit',ev=>{ev.preventDefault();const input=Object.fromEntries(new FormData(form));input.confirmed=checkbox.checked;const budget=readRealmBudget(input);if(!budget){invalidate();status.textContent='Enter valid amounts and confirm your assumptions.';return;}budgets[r.eventId]=budget;status.textContent='Budget applied for this page session.';comparison();});
    return details;
  }));
}
function hideData(message,clear=false){
  clearLedger();++ledgerVersion;
  data=null;loadedAt=null;expired=true;q('finance-data').hidden=true;
  for(const id of ['cycle-receipts','realm-bars','realm-comparison','cycle-profit','actual-ledger-metrics','actual-ledger-realms'])q(id).replaceChildren();
  q('finance-status').textContent=message;q('finance-status').classList.add('finance-warning');
  if(clear){budgets=Object.create(null);shared=null;q('realm-budgets').replaceChildren();q('shared-form').reset();q('split-inputs').replaceChildren();}
}
function stale(snapshot){
  const age=Date.now()-Date.parse(snapshot.generatedAt);
  return !Number.isFinite(age)||age>150000||age< -30000;
}
q('finance-realm').addEventListener('change',()=>{
  if(!data)return;
  renderReceipts();comparison();
  q('export-status').textContent='CSV amounts use USD cents. Only the selected scope is included.';
});
q('receipts-csv').addEventListener('click',async()=>{
  if(!data||stale(data))return;
  const button=q('receipts-csv'),scope=q('finance-realm').value;
  button.disabled=true;
  try{
    const params=new URLSearchParams({export:'receipts',cycle:data.cycleId,realm:scope});
    const r=await fetch('/api/admin/financials?'+params,{credentials:'same-origin',cache:'no-store',headers:{'X-Requested-With':'CycleFinancials'}});
    if(r.status===401||r.status===403){hideData('Session expired.',true);location.replace('/admin');return;}
    if(!r.ok||r.redirected||!r.headers.get('content-type')?.startsWith('text/csv'))throw Error();
    const blob=await r.blob();
    if(!blob.size||!data||scope!==q('finance-realm').value)throw Error();
    const a=node('a'),url=URL.createObjectURL(blob);
    a.href=url;a.download='receipts-'+scope+'-'+new Date().toISOString().slice(0,10)+'.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    q('export-status').textContent='Receipts CSV requested for '+scope+'. Amounts use USD cents.';
  }catch{q('export-status').textContent='Could not export the selected scope. Refresh and retry.';}
  finally{button.disabled=false;}
});
async function refresh(){
  if(loading)return;loading=true;q('finance-refresh').disabled=true;
  try{const response=await fetch('/api/admin/financials',{cache:'no-store',credentials:'same-origin'});
    if(response.status===401||response.status===403){hideData('Session expired.',true);location.replace('/admin');return;}
    if(!response.ok)throw Error('Unavailable');
    const snapshot=await response.json();if(!validFinanceSnapshot(snapshot)||snapshot.cycleId!==q("finance-cycle").value||stale(snapshot))throw Error('Invalid snapshot');
    data=snapshot;loadedAt=performance.now();expired=false;makeBudgets();renderReceipts();comparison();q('finance-data').hidden=false;
    q('finance-status').classList.remove('finance-warning');q('finance-status').textContent='Updated '+date(data.generatedAt,true)+' · recorded payment snapshots; not a provider payout report.';
  }catch{hideData('Current receipts unavailable. Previous financial results hidden; entered assumptions remain private in this tab.');}finally{loading=false;q('finance-refresh').disabled=false;}
}
q('shared-form').addEventListener('submit',ev=>{ev.preventDefault();shared=readSharedBudget({target:q('shared-target').value,incurred:q('shared-incurred').value,remaining:q('shared-remaining').value,confirmed:q('shared-confirm').checked});q('shared-status').textContent=shared?'Shared costs applied once to cycle totals.':'Enter and confirm all three amounts.';comparison();});
function invalidateShared(){shared=null;q('shared-status').textContent='Shared costs not confirmed.';clearSplit();}
q('shared-form').addEventListener('input',e=>{if(e.target!==q('shared-confirm'))q('shared-confirm').checked=false;invalidateShared();});q('shared-form').addEventListener('reset',invalidateShared);
q('finance-refresh').addEventListener('click',refresh);
setInterval(()=>{if(!document.hidden&&q('finance-auto').checked)refresh();},60000);
setInterval(()=>{if(ledger&&stale(ledger))comparison();if(!expired&&loadedAt!==null&&(performance.now()-loadedAt>150000||stale(data)))hideData('Receipt snapshot stale. Refresh before using the comparison.');},1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(loadedAt!==null&&(performance.now()-loadedAt>150000||stale(data)))hideData('Receipt snapshot stale.');if(q('finance-auto').checked)refresh();}});
refresh();

q('clear-shared-costs').addEventListener('click',()=>q('shared-form').reset());
