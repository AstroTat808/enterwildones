(()=>{
 const root=document.querySelector('#cohort'),status=root.querySelector('#cohortStatus');
 let report;
 async function request(action,extra={}){
  const res=await fetch('/api/admin/passport-cohort',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action,digest:report?.digest,...extra})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error);
  return data;
 }
 const byId=id=>document.getElementById(id),find=byId('passportFind'),realm=byId('passportRealm'),count=byId('directoryCount');
 let directory;
 function element(tag,text){const el=document.createElement(tag);el.textContent=text;return el;}
 function renderDirectory(){
  if(!directory)return;
  const {people,events,primary,secondary}=directory,box=byId('people'),term=find.value.trim().toLowerCase();
  const second=people.find(u=>u.id===secondary),paired=second&&people.some(u=>u.id===primary);
  box.replaceChildren();let visible=0;
  for(const u of people){
   if(paired&&u.id===secondary)continue;
   const group=paired&&u.id===primary?[u,second]:[u];
   if(!group.some(r=>[r.name,r.email,r.original,r.id].join(' ').toLowerCase().includes(term)))continue;
   if(realm.value!==''&&!group.some(r=>r.realms[Number(realm.value)]))continue;
   visible++;
   const details=document.createElement('details');
   details.append(element('summary',u.name+' · '+u.email+' · '+u.status+(group.length>1?' · 2 linked records':'')));
   for(const row of group){
    details.append(element('p',row.id+' · Original '+row.original+(row===second?' · Excluded from duplicate mail':'')));
    details.append(element('p','First tracked sign-in · '+(row.login||'None recorded')));
    for(const [i,name] of events.entries())details.append(element('p',name+' · '+(row.realms[i]||'No activity recorded')));
   }
   box.append(details);
  }
  count.textContent=visible+' matching entries · '+people.length+' Passport records';
 }
 find.oninput=realm.onchange=renderDirectory;
 byId('loadDirectory').onclick=async()=>{
  count.textContent='Loading all realms…';
  try{directory=await request('directory');realm.replaceChildren(new Option('All realms',''));directory.events.forEach((e,i)=>realm.add(new Option(e,String(i))));renderDirectory();}
  catch(e){count.textContent=e.message;}
 };
 async function refresh(){
  report=await request('report');
  root.querySelector('#pilotRecovery').hidden=!report.pilotConfigured;
  root.querySelector('#pilotState').textContent=report.ready?'Test sign-in and Passport load verified.':'Activation campaign paused until test sign-in succeeds.';
  root.querySelector('[data-op="activation"]').disabled=!report.ready;
  const m=report.metrics,box=root.querySelector('#cohortMetrics'),rows=root.querySelector('#cohortRows');
  box.replaceChildren();rows.replaceChildren();
  for(const [name,n,total,pct] of [['Delivered / accepted',m.delivered,m.accepted,m.deliveryRate],
   ['Signed in / linked',m.activated,m.provisioned,m.activationRate],
   ['Paid after sign-in / activated',m.converted,m.activated,m.conversionRate]]){
   const p=document.createElement('p');
   p.textContent=name+' · '+n+' / '+total+' · '+(pct===null?'—':pct+'%');box.append(p);
  }
  for(const row of report.review){
   const label=document.createElement('label'),input=document.createElement('input');
   input.type='checkbox';input.value=row.id;
   input.disabled=row.status==='declined'||row.decision==='reject'||row.linked;
   label.append(input,' '+row.name+' · '+row.status+(row.decision?' → '+row.decision:'')+
    (row.decision==='approve'&&!row.linked?' · retry linking':''));
   rows.append(label,document.createElement('br'));
  }
  status.textContent=report.certificate?'Reconciled '+report.certificate.at:'Awaiting reconciliation';
 }
 async function run(action){
  if(action==='report')return refresh();
  if(!report)throw Error('Refresh first');
  if(action==='pilot'){
   if(!confirm('Group histories without transferring access and send one activation to the verified login?'))return;
   const data=await request('pilot',{email:root.querySelector('#pilotEmail').value,original:root.querySelector('#pilotOriginal').value,duplicate:root.querySelector('#pilotDuplicate').value});
   await refresh();status.textContent='Test email status · '+data.state;return;
  }
  const size=Number(root.querySelector('#batchSize').value);
  if(action==='activation'&&(!report.ready||!Number.isInteger(size)||size<1||size>60))throw Error('Verify sign-in and select 1 to 60 recipients.');
  if(action==='download'){
   if(!report.certificate)throw Error('No certificate yet');
   const a=document.createElement('a');
   a.href=URL.createObjectURL(new Blob([JSON.stringify(report.certificate,null,2)],{type:'application/json'}));
   a.download='passport-reconciliation.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return;
  }
  const ids=Array.from(root.querySelectorAll('input:checked'),i=>i.value);
  const reason=root.querySelector('#cohortReason').value.trim();
  const bulk=['approve','reject'].includes(action);
  if(bulk&&(!ids.length||!reason))throw Error('Select requests and provide a decision reason.');
  if(!confirm(action==='activation'?'Send up to '+size+' activation emails to approved applicants?':bulk?action+' '+ids.length+' requests?':'Run '+action+' for the original 118 approved applicants?'))return;
  let result='';
  if(action==='provision'){
   for(let offset=0;offset<118;offset+=5){status.textContent='Linking from '+(offset+1);await request(action,{offset});}
  }else if(action==='activation'){
   for(let i=0;i<size;i++){
    status.textContent='Checking activation emails · '+(i+1);
    const {state}=await request(action);
    if(state==='daily_limit'){result=' · Daily batch limit reached';break;}
    if(state==='finished')break;
    if(state!=='accepted')throw Error('Delivery needs review. Check email history.');
    await new Promise(resolve=>setTimeout(resolve,1100));
   }
  }else{
   const data=await request(action,{ids,reason});
   if(data.results)result=' · '+data.results.filter(r=>!r.ok).length+' need attention';
  }
  await refresh();status.textContent+=result;
 }
 root.addEventListener('click',async e=>{
  const op=e.target.dataset.op;if(!op)return;
  const buttons=root.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  try{await run(op);}catch(err){status.textContent=err.message;}finally{buttons.forEach(b=>b.disabled=b.dataset.op==='activation'&&!report?.ready);}
 });
 refresh().catch(err=>status.textContent=err.message);
})();
