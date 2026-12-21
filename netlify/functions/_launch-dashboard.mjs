// Pure view model. Only aggregate diagnostics are rendered, never raw profile data.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link=destination=>/^\/(admin(?:\/[a-z-]+)?|bar|check-in)$/.test(destination)?destination:'/admin/launch';
export function launchDashboard(state,crm,claims,events,generated=new Date()){
 const rows=[];
 const add=(label,status,detail,href)=>rows.push({label,status,detail,href});
 const gates=state?.gates;
 if(!Array.isArray(gates)||!gates.length)add('Launch evidence','unknown','Refresh Launch Control to verify production sources.','/admin/launch');
 else for(const g of gates)add(g.label,g.status,g.detail,link(g.href));
 for(const reason of state?.reasons||[])if(reason!=='Sales are already open.')add('Sales authorization','blocked',reason,'/admin/launch');
 const day=state?.operations?.decisions?.eventDay;
 if(!day?.go)add('Event admission',day?'blocked':'unknown',day?.summary||'Event-day evidence unavailable.','/admin/event-day');
 for(const x of state?.operations?.indicators?.eventDay||[]){
  if(x.state!=='green')add(x.label,x.id==='wallet'?'optional':'review',x.detail,'/admin/event-day');
 }
 if(!crm)add('CRM and Passport','unknown','Unable to verify the guest directory.','/admin/users');
 else{
  for(const source of crm.missing)add('Data source · '+source,'unknown','Restore access and rerun the snapshot.','/admin/settings');
  const duplicates=crm.profiles.filter(p=>p.duplicates.length).length;
  const scoring=crm.profiles.filter(p=>!p.loyalty).length;
  add('Passport identity',duplicates||crm.ambiguous||crm.missing.includes('addresses')?'review':'passed',duplicates+' profiles with possible matches · '+crm.ambiguous+' ambiguous records.','/admin/passport-health');
  add('Loyalty scores',scoring||!crm.policy?'review':'passed',scoring+' profiles need a score review.','/admin/users?rewards=1');
  if(!crm.policy?.email)add('Reward email','optional','Automatic reward emails are off or unverified.','/admin/users?rewards=1');
 }
 if(!claims)add('Reward claims','unknown','Wallet records unavailable.','/admin/users?board=1');
 else{
  const held=claims.filter(x=>x.row.status==='processing').length;
  add('Reward claims',held?'review':'passed',held+' processing · '+claims.filter(x=>x.row.status==='pickup').length+' awaiting pickup. Check stalled claims before attempting recovery.','/admin/users?board=1');
 }
 const pending=rows.filter(x=>!['passed','optional'].includes(x.status));
 const group=(name,items,open=false)=>items.length?'<details '+(open?'open':'')+'><summary>'+name+' · '+items.length+'</summary>'+items.map(x=>'<section><span class="tag">'+esc(x.status||'unknown')+'</span> <strong>'+esc(x.label)+'</strong><p>'+esc(x.detail)+'</p><a href="'+esc(x.href)+'">Review '+esc(x.label)+' →</a></section>').join('')+'</details>':'';
 const tile=(k,v)=>'<div class="tile">'+esc(k)+'<strong>'+esc(v)+'</strong></div>';
 return '<h2>Launch dashboard</h2><p>AUREVA · '+esc(generated.toLocaleString('en-US',{timeZone:'Pacific/Honolulu'}))+' HST · <a href="/admin/users?launch=1">Refresh evidence</a></p>'+
 '<div class="tiles">'+tile('Release',state?.release?.ready?'Certified':state?.release?'Pending':'Unknown')+tile('Ticket sales',state?.salesOpen?'Open':state?.canOpen?'Ready to authorize':state?'Closed':'Unknown')+tile('Event admission',day?.go?'Ready':day?'Blocked':'Unknown')+tile('Items to review',pending.length)+'</div>'+
 '<p class="muted">Published commit '+esc(state?.release?.sha||'unverified')+'. Sales-only deferrals remain visible until evidence is complete. Synthetic tests do not authorize entry.</p>'+
 '<p><a href="/admin/launch">Launch Control</a> · <a href="/admin/commissioning">Commissioning</a> · <a href="/admin/interface-health">Interface health</a> · <a href="/admin/incidents">Incidents</a> · <a href="/admin/launch-history">Release history</a></p>'+
 group('Needs attention',pending,true)+group('Optional',rows.filter(x=>x.status==='optional'))+group('Verified',rows.filter(x=>x.status==='passed'))+
 '<h2>Four Realms sales</h2><div class="tiles">'+events.map(e=>tile(e.name,e.open==null?'Unknown':e.open?'Open':'Closed')).join('')+'</div><p>Additional realms have independent launch requirements. <a href="/admin/launch">Review each realm</a></p>';
}
