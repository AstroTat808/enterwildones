const q=id=>document.getElementById(id),api='/api/admin/accounting';
const scopes={'aureva-2026':'AUREVA','halora-2027':'HALORA','sunveil-2027':'SUNVEIL','nocturne-2027':'NOCTURNE','shared':'Shared cycle'};
const categories=['talent','production','venue','staffing','security','marketing','insurance_permits','drink_fulfillment','merchandise','transport','processor_fees','other'];
const human=v=>String(v??'—').replaceAll('_',' ');
const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'—';
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Pacific/Honolulu'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const newId=()=>crypto.randomUUID();
function option(select,value,label){const o=node('option',label);o.value=value;select.append(o);}
for(const [k,v] of Object.entries(scopes))option(q('bill-form').elements.scope,k,v);
option(q('filter-form').elements.scope,'all','All realms');for(const [k,v] of Object.entries(scopes))option(q('filter-form').elements.scope,k,v);
for(const c of categories)option(q('bill-form').elements.category,c,human(c));
q('bill-form').elements.billDate.value=today();
const initialScope=new URLSearchParams(location.search).get('realm');
if(Object.hasOwn(scopes,initialScope)&&initialScope!=='shared'){
  q('filter-form').elements.scope.value=initialScope;
  q('bill-form').elements.scope.value=initialScope;
  q('back-financials').href='/admin/financials?realm='+encodeURIComponent(initialScope);
}
let page=1,selected=null,loading=false,detailVersion=0,mutating=false;
let uncertain=null;
function lockForms(locked){for(const form of [q('bill-form'),...q('detail-content').querySelectorAll('form')])for(const el of form.elements)el.disabled=locked;}
async function request(url,options){
 const r=await fetch(url,{cache:'no-store',credentials:'same-origin',...options});
 if(r.status===401){q('ledger-data').hidden=true;q('detail-content').replaceChildren();location.replace('/admin');throw Error('Session expired.');}
 if(!r.ok){let error;try{error=(await r.json()).error;}catch{}const e=Error(error||'Ledger operation unavailable.');e.status=r.status;throw e;}return r.json();
}
function metrics(root,items){root.replaceChildren(...items.map(([name,value])=>{const c=node('div',undefined,'finance-metric');c.append(node('small',name),node('strong',value));return c;}));}
function renderList(d,scope){
 const all=scope==='all',keys=['incurredCents','paidCents','outstandingCents','feeCents','billCount','overdueCount'];
 const age=Date.now()-Date.parse(d.generatedAt);
 if(d.cycleId!=='wild-ones-cycle-2026-2027'||d.currency!=='usd'||!Number.isFinite(age)||age>150000||age< -30000||
    !Array.isArray(d.scopes)||d.scopes.length!==Object.keys(scopes).length||
    !Object.keys(scopes).every(k=>d.scopes.filter(s=>s.scope===k).length===1)||
    !d.scopes.every(s=>keys.every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&s.incurredCents===s.paidCents+s.outstandingCents&&s.feeCents<=s.incurredCents)||
    !d.totals||!keys.every(k=>Number.isSafeInteger(d.totals[k])&&d.totals[k]===d.scopes.reduce((n,s)=>n+s[k],0))||
    !Array.isArray(d.bills)||d.bills.some(b=>!Object.hasOwn(scopes,b.scope)||(!all&&b.scope!==scope)))
   throw Error('Ledger could not be reconciled. Refresh to retry.');
 const rows=d.scopes.filter(s=>all||s.scope===scope),t=all?d.totals:rows[0];
 q('back-financials').href=all||scope==='shared'?'/admin/financials':'/admin/financials?realm='+encodeURIComponent(scope);
 q('ledger-title').textContent=(all?'Cycle':scopes[scope])+' accounts payable';
 metrics(q('ledger-summary'),[['Recorded bills',t.billCount],['Incurred expenses',money(t.incurredCents)],['Payments recorded',money(t.paidCents)],['Outstanding balance',money(t.outstandingCents)],['Overdue bills',t.overdueCount],['Processor fees included in expenses',money(t.feeCents)]]);
 q('ledger-scopes').replaceChildren(...rows.map(s=>{const c=node('article',undefined,'realm-finance');c.append(node('h3',scopes[s.scope]),node('p','Incurred '+money(s.incurredCents)),node('p','Paid '+money(s.paidCents)),node('p','Outstanding '+money(s.outstandingCents)),node('p',s.overdueCount+' overdue bill(s)'));return c;}));
 q('ledger-bills').replaceChildren(...d.bills.map(b=>{const row=node('article',undefined,'ledger-row'),box=node('div');box.append(node('strong',b.vendor+' · '+b.invoiceRef),node('p',scopes[b.scope]+' · '+human(b.category)+' · '+human(b.status)),node('p',money(b.amountCents)+' billed · '+money(b.outstandingCents)+' outstanding · due '+(b.dueDate||'—')));const open=node('button','Open bill','button ghost');open.type='button';open.addEventListener('click',()=>openBill(b.billId));row.append(box,open);return row;}));
 if(!d.bills.length)q('ledger-bills').append(node('p','No bills match these filters.'));
 q('ledger-page').textContent='Page '+d.page;q('ledger-prev').disabled=d.page<=1;q('ledger-next').disabled=!d.hasNext;
}
async function load(){
 if(loading)return;loading=true;q('ledger-refresh').disabled=true;
 try{const params=new URLSearchParams(new FormData(q('filter-form')));params.set('page',String(page));const d=await request(api+'?'+params);renderList(d,params.get('scope'));q('ledger-data').hidden=false;q('ledger-status').textContent='Ledger loaded · '+new Date(d.generatedAt).toLocaleString('en-US',{timeZone:'Pacific/Honolulu'})+' HST';}
 catch(e){++detailVersion;q('ledger-data').hidden=true;q('ledger-summary').replaceChildren();q('ledger-scopes').replaceChildren();q('detail-content').replaceChildren();q('ledger-bills').replaceChildren();q('ledger-status').textContent=e.message;}finally{loading=false;q('ledger-refresh').disabled=false;}
}
function textInput(form,name,label,type='text',extra={}){const l=node('label',label),i=node('input');i.type=type;i.name=name;i.required=true;Object.assign(i,extra);l.append(i);form.append(l);return i;}
function selectInput(form,name,label,values){const l=node('label',label),s=node('select');s.name=name;for(const v of values)option(s,v,human(v));l.append(s);form.append(l);return s;}
function actionForm(root,title,action,billId,setup){
 const block=node('section',undefined,'ledger-detail-block');block.append(node('h3',title));const form=node('form',undefined,'finance-input-grid');setup(form);const button=node('button',({reverse_payment:'Reverse record',record_payment:'Record payment',void_bill:'Void bill',attach_document:'Attach file'})[action],'button');button.type='submit';form.append(button);block.append(form);root.append(block);
 form.addEventListener('submit',async ev=>{ev.preventDefault();if(mutating)return;let fields=Object.fromEntries(new FormData(form));try{if(action==='attach_document'){const file=form.elements.file.files[0];if(!file||file.size>1048576)throw Error('Choose a file no larger than 1 MiB.');fields={kind:fields.kind,filename:file.name,mediaType:file.type,base64:await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);})};}await save(form,{action,billId,...fields},q('detail-status'));}catch(e){q('detail-status').textContent=e.message;}});
 return form;
}
function renderDetail(d){
 const b=d.bill,root=q('detail-content');root.replaceChildren();q('detail-title').textContent=b.vendor+' · '+b.invoiceRef;root.append(node('p',scopes[b.scope]+' · '+human(b.category)+' · '+human(b.status)),node('p',b.description),node('p',money(b.amountCents)+' incurred · '+money(b.paidCents)+' paid · '+money(b.outstandingCents)+' outstanding'),node('p','Bill '+b.billDate+' · due '+(b.dueDate||'—')));
 const history=node('section',undefined,'ledger-detail-block');history.append(node('h3','Append-only payment and correction history'));const list=node('ul',undefined,'ledger-history');
 const reversed=new Set(d.entries.filter(x=>x.kind==='reversal').map(x=>x.reversesId));
 for(const x of d.entries){const li=node('li',human(x.kind)+' · '+money(x.amountCents)+' · '+x.effectiveDate+' · '+(x.reference||x.reason||'')+(reversed.has(x.entryId)?' · reversed':''));list.append(li);if(x.kind==='payment'&&!reversed.has(x.entryId)&&b.status!=='void')actionForm(li,'Reverse payment record','reverse_payment',b.billId,form=>{const id=node('input');id.type='hidden';id.name='reversesId';id.value=x.entryId;form.append(id);textInput(form,'effectiveDate','Reversal date','date',{value:today()});textInput(form,'reason','Reason','text',{maxLength:500});});}
 history.append(list);if(!d.entries.length)history.append(node('p','No payments recorded.'));root.append(history);
 if(b.status!=='void'&&b.outstandingCents>0)actionForm(root,'Record payment already made','record_payment',b.billId,form=>{textInput(form,'amount','Amount (USD)','number',{min:'.01',max:String(b.outstandingCents/100),step:'.01'});textInput(form,'effectiveDate','Payment date','date',{value:today()});selectInput(form,'method','Method',['cash','check','ach','card','wire','other']);textInput(form,'reference','Unique payment reference (no card/account numbers)','text',{maxLength:120});});
 if(b.status!=='void'&&b.paidCents===0)actionForm(root,'Void bill record','void_bill',b.billId,form=>{textInput(form,'effectiveDate','Void date','date',{value:today()});textInput(form,'reason','Reason','text',{maxLength:500});});
 const docs=node('section',undefined,'ledger-detail-block');docs.append(node('h3','Supporting documents'),node('p','Private PDF/JPEG/PNG attachments. Download only; uploaded content is untrusted and has not been malware-scanned. Do not upload payment card data.','muted'));
 for(const x of d.documents){const a=node('a',x.filename+' · '+human(x.kind)+' · '+x.sizeBytes+' bytes');a.href=api+'?documentId='+encodeURIComponent(x.documentId);a.download=x.filename;const p=node('p');p.append(a);docs.append(p);}
 root.append(docs);
 actionForm(root,'Attach invoice or receipt','attach_document',b.billId,form=>{selectInput(form,'kind','Document type',['invoice','receipt','payment_proof','other']);textInput(form,'file','PDF, JPEG or PNG (max 1 MiB)','file',{accept:'.pdf,.jpg,.jpeg,.png'});});
}
async function openBill(id){
 if(mutating||uncertain){q('ledger-status').textContent='Resolve the uncertain write by retrying its original form before opening another bill.';return;}const v=++detailVersion;selected=id;q('ledger-detail').hidden=false;q('detail-content').replaceChildren();q('detail-status').textContent='Loading bill…';
 try{const d=await request(api+'?billId='+encodeURIComponent(id));if(v!==detailVersion)return;renderDetail(d);q('detail-status').textContent='Bill loaded.';}catch(e){if(v===detailVersion)q('detail-status').textContent=e.message;}
}
async function save(form,fields,status){
 if(mutating||q('ledger-data').hidden)return;const payload=JSON.stringify(fields);let prior=uncertain;
 if(prior&&(prior.form!==form||prior.payload!==payload)){status.textContent='An earlier result is uncertain. Restore the original inputs and retry the same form before another mutation.';return;}
 if(!prior){prior={form,payload,requestId:newId()};uncertain=prior;}
 mutating=true;lockForms(true);status.textContent='Recording…';
 try{const result=await request(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,requestId:prior.requestId})});uncertain=null;status.textContent='Recorded successfully.';if(form===q('bill-form')){const currentScope=form.elements.scope.value;form.reset();form.elements.scope.value=currentScope;form.elements.billDate.value=today();}mutating=false;lockForms(false);await load();await openBill(result.billId);}
 catch(e){if(e.status&&e.status<500)uncertain=null;status.textContent=e.message+(uncertain?' Retry with the same inputs; do not create another payment.':'');}
 finally{mutating=false;lockForms(false);}
}
q('bill-form').addEventListener('submit',ev=>{ev.preventDefault();save(q('bill-form'),{action:'create_bill',...Object.fromEntries(new FormData(q('bill-form')))},q('bill-status'));});
q('filter-form').addEventListener('submit',ev=>{ev.preventDefault();page=1;load();});
q('ledger-refresh').addEventListener('click',()=>{if(!mutating)load();});
q('ledger-prev').addEventListener('click',()=>{if(!loading&&page>1){page--;load();}});
q('ledger-next').addEventListener('click',()=>{if(!loading){page++;load();}});
load();
