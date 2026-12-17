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
 async function refresh(){
  report=await request('report');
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
  if(!confirm(bulk?action+' '+ids.length+' requests?':'Run '+action+' for the original 118 approved applicants?'))return;
  let result='';
  if(action==='provision'){
   for(let offset=0;offset<118;offset+=5){status.textContent='Linking from '+(offset+1);await request(action,{offset});}
  }else if(action==='activation'){
   for(let i=0;i<118;i++){
    status.textContent='Checking activation emails · '+(i+1);
    const {state}=await request(action);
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
  try{await run(op);}catch(err){status.textContent=err.message;}finally{buttons.forEach(b=>b.disabled=false);}
 });
 refresh().catch(err=>status.textContent=err.message);
})();
