(()=>{
 const root=document.querySelector('#cohort'),status=root.querySelector('#cohortStatus');
 let report,busy=false;
 async function request(action,extra={}){
  const res=await fetch('/api/admin/passport-cohort',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action,digest:report?.digest,...extra})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error);
  return data;
 }
 const byId=id=>document.getElementById(id),find=byId('passportFind'),realm=byId('passportRealm'),count=byId('directoryCount');
 const panel=element('section',''),read=element('button','Refresh invitation results');
 const results=element('dl',''),summary=element('p','');
 summary.setAttribute('role','status');
 read.type='button';
 panel.append(element('p','REALM I · LIGHT'),element('h2','AUREVA invitation results'),
  element('p','Only live admissions issued after confirmed delivery against the same community invitation count. Gross admission revenue excludes add-ons and fully refunded tickets. Partial refunds and fees are not deducted.'),
  read,summary,results);
 root.before(panel);
 async function showInvitations(){
  read.disabled=true;
  summary.textContent='Checking invitations and tickets…';
  results.replaceChildren();
  try{
   const r=await request('invitationReport');
   const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
   const values=[
    ['Accepted',r.accepted],['Delivered',r.delivered],['Delivery rate',r.accepted?(100*r.delivered/r.accepted).toFixed(1)+'%':'—'],
    ['Failures, complaints and suppressions',r.failed],['Tickets purchased',r.tickets],
    ['Unique buyers',r.buyers],['Buyers per delivered invitation',r.rate===null?'—':r.rate+'%'],
    ['Gross admission revenue',usd.format(r.cents/100)]];
   for(const [label,value] of values)results.append(element('dt',label),element('dd',String(value)));
   summary.textContent='Updated '+new Date().toLocaleString()+(r.missingPrices?' · Incomplete revenue. Missing ticket prices — '+r.missingPrices:'');
  }catch(err){summary.textContent=err.message;}
  finally{read.disabled=false;}
 }
 read.onclick=showInvitations;
 showInvitations();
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
 byId('mergeReview').onclick=async()=>{
  const result=byId('mergeReport'),button=byId('mergeReview');
  button.disabled=true;result.textContent='Inspecting both identities…';
  try{const data=await request('merge-review',{email:byId('mergePrimary').value,duplicate:byId('mergeSecondary').value});result.textContent=JSON.stringify(data,null,2);}
  catch(e){result.textContent=e.message;}finally{button.disabled=false;}
 };
 byId('loadDirectory').onclick=async()=>{
  count.textContent='Loading all realms…';
  try{directory=await request('directory');realm.replaceChildren(new Option('All realms',''));directory.events.forEach((e,i)=>realm.add(new Option(e,String(i))));renderDirectory();}
  catch(e){count.textContent=e.message;}
 };
 async function refresh(){
  report=await request('report');
  root.querySelector('#pilotRecovery').hidden=!report.pilotConfigured;
  root.querySelector('#pilotState').textContent=report.ready?'Test sign-in and Passport load verified.':'Activation campaign paused until test sign-in succeeds.';
  root.querySelector('[data-op="activation"]').disabled=!report.campaign?.authorized;
  const campaign=report.campaign,metrics=byId('campaignMetrics'),campaignRows=byId('campaignRows');
  metrics.replaceChildren();campaignRows.replaceChildren();
  if(campaign){
   metrics.append(element('p',(campaign.authorized?'Authorized':'Paused / uncertified')+' · '+(campaign.certificateCurrent?'Current release certified':'Certification required')));
   for(const [name,n] of Object.entries(campaign.counts))metrics.append(element('p',name.replaceAll('_',' ')+' · '+n));
   for(const row of campaign.rows.filter(r=>['failed','review','retry_eligible'].includes(r.state))){
    const item=element('p',row.id+' · '+row.state+' · attempts '+row.attempts+' ');
    if(row.state==='retry_eligible'){const b=element('button','Retry rejected activation');b.dataset.op='retry-activation';b.dataset.id=row.id;item.append(b);}
    campaignRows.append(item);
   }
  }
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
 async function run(action,id){
  if(action==='report')return refresh();
  if(!report)throw Error('Refresh first');
  if(['authorize-campaign','pause-campaign','retry-activation'].includes(action)){
   const confirmations={'authorize-campaign':'AUTHORIZE ACTIVATION CAMPAIGN','pause-campaign':'PAUSE ACTIVATION CAMPAIGN','retry-activation':'RETRY REJECTED ACTIVATION'};
   if(prompt('Type '+confirmations[action]+' to confirm.')!==confirmations[action])return;
   const result=await request(action,{confirmation:confirmations[action],id});
   await refresh();if(result.state)status.textContent='Retry state: '+result.state;return;
  }
  if(action==='pilot'){
   if(!confirm('Group histories without transferring access and send one activation to the verified login?'))return;
   const data=await request('pilot',{email:root.querySelector('#pilotEmail').value,original:root.querySelector('#pilotOriginal').value,duplicate:root.querySelector('#pilotDuplicate').value});
   await refresh();status.textContent='Test email status · '+data.state;return;
  }
  const size=Number(root.querySelector('#batchSize').value);
  if(action==='activation'&&(!report.campaign?.authorized||!Number.isInteger(size)||size<1||size>60))throw Error('Verify sign-in and select 1 to 60 recipients.');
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
  const op=e.target.dataset.op;if(!op||busy)return;
  busy=true;
  const buttons=root.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  try{await run(op,e.target.dataset.id);}catch(err){status.textContent=err.message;}finally{busy=false;root.querySelectorAll('button').forEach(b=>b.disabled=b.dataset.op==='activation'&&!report?.campaign?.authorized);}
 });
 refresh().catch(err=>status.textContent=err.message);
 byId('loadDirectory').click();
})();
