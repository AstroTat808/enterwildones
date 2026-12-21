// Authenticated, same-origin GET only. Never render untrusted markup or links.
const by=id=>document.getElementById(id);
const SHA=/^[a-f0-9]{40}$/,DEPLOY=/^[a-f0-9]{24}$/;
const validId=n=>Number.isSafeInteger(n)&&n>0;
const repo='https://github.com/AstroTat808/enterwildones';
const netlify='https://app.netlify.com/projects/enterwildones/deploys/';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
const stateClass=s=>s==='passed'||s==='open'||s==='locked'||s==='certified'?'dc-good':s==='failed'||s==='closed'||s==='blocked'?'dc-bad':'dc-warn';
function metric(id,label,state){const n=by(id);n.textContent=label;n.className=stateClass(state);}
const timestamp=v=>{const t=Date.parse(v);return Number.isFinite(t)?new Intl.DateTimeFormat('en-US',{timeZone:'Pacific/Honolulu',dateStyle:'medium',timeStyle:'short'}).format(t):'—';};
const text=(id,v)=>{by(id).textContent=v;};
const shaText=v=>SHA.test(v||'')?v:'Unverified';
const link=(label,url)=>{const a=el('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
function checkGroup(target,title,rows,kind){
  if(!Array.isArray(rows)||!rows.length)return;
  const details=el('details');details.open=kind==='workflow';details.append(el('summary',title));
  const list=el('ul');list.className='dc-list';
  for(const r of rows){
    const li=el('li');const st=['passed','failed','pending','missing','skipped','unverified'].includes(r.status)?r.status:'unverified';
    const label=el('span',st[0].toUpperCase()+st.slice(1)+' · ');label.className='dc-state '+stateClass(st);li.append(label);
    if(kind==='workflow'&&validId(r.runId))li.append(link(r.name,repo+'/actions/runs/'+r.runId));
    else if(validId(r.jobId)&&validId(r.runId)&&kind==='job')li.append(link(r.name,repo+'/actions/runs/'+r.runId+'/job/'+r.jobId));
    else li.append(el('span',r.name||'Check'));
    list.append(li);
  }
  details.append(list);target.append(details);
}
function certification(prefix,result){
  const out=by('dc-'+prefix+'-checks');out.replaceChildren();
  const progress=by('dc-'+prefix+'-progress');
  if(!result){progress.max=1;progress.value=0;text('dc-'+prefix+'-sha','No distinct commit to certify.');text('dc-'+prefix+'-count','No evidence.');return;}
  text('dc-'+prefix+'-sha',shaText(result.sha));
  const rows=[...(result.workflows||[]),...(result.releaseJobs||[]),...(result.hosted||[])];
  const pass=rows.filter(x=>x.status==='passed').length,failed=rows.filter(x=>x.status==='failed').length;
  progress.max=Math.max(1,rows.length);progress.value=pass;
  text('dc-'+prefix+'-count',result.available?pass+' / '+rows.length+' observed checks passed · '+failed+' failed'+(prefix==='main'?(result.attested?' · Exact deploy attested':' · Exact deploy not attested'):''):'Evidence unavailable. Do not infer a pass.');
  checkGroup(out,'Required workflows',result.workflows,'workflow');checkGroup(out,'Release certification jobs',result.releaseJobs,'job');checkGroup(out,'Hosted checks',result.hosted,'check');
}
function render(data){
  const open=data.sales==='open';
  metric('dc-sales',open?'OPEN':data.sales==='closed'?'CLOSED':'Unverified',data.sales);
  metric('dc-serving',data.identityConfirmed?'Verified live':'Unverified',data.identityConfirmed?'passed':'unverified');
  text('dc-serving-sha',shaText(data.provider?.current?.sha||data.runtime?.sha));
  const locked=data.provider?.current?.locked;
  metric('dc-lock',locked===true?'Locked':locked===false?'Not locked':'Unverified',locked===true?'locked':locked===false?'blocked':'unverified');
  metric('dc-certified',data.live?.ready===true?'Certified':'Not verified',data.live?.ready===true?'certified':'unverified');
  by('dc-blockers').replaceChildren(...(Array.isArray(data.blockers)?data.blockers:['Publication authorization unverified.']).map(v=>el('li',v)));
  const candidate=by('dc-candidate-link');candidate.hidden=true;candidate.removeAttribute('href');
  if(data.candidate&&DEPLOY.test(data.candidate.id)&&SHA.test(data.candidate.sha)&&data.main?.ready===true&&data.main?.attested===true&&data.identityConfirmed===true&&locked===true&&open){
    candidate.href='https://'+data.candidate.id+'--enterwildones.netlify.app/admin/release-handoff';candidate.hidden=false;
  }
  certification('live',data.live);certification('main',data.main);
  const prs=by('dc-prs');prs.replaceChildren();const checks=by('dc-pr-checks');checks.replaceChildren();
  if(!Array.isArray(data.pulls))prs.append(el('p','Pull request evidence unavailable.'));
  else if(!data.pulls.length)prs.append(el('p','No open pull requests targeting main.'));
  else for(const p of data.pulls){
    if(!validId(p.number)||!SHA.test(p.sha))continue;
    const row=el('div');row.className='dc-pr';row.append(link('PR #'+p.number+(p.draft?' · Draft':''),repo+'/pull/'+p.number),el('code',p.sha.slice(0,12)));prs.append(row);
  }
  if(data.pr&&data.selected&&validId(data.selected.number))checkGroup(checks,'Latest open PR #'+data.selected.number+' · exact head workflows',data.pr.workflows,'workflow');
  const history=by('dc-history');history.replaceChildren();
  for(const d of data.provider?.history||[]){
    if(!DEPLOY.test(d.id)||!SHA.test(d.sha))continue;
    const row=el('tr'),deploy=el('td'),build=el('td');
    deploy.append(link(d.id.slice(0,12),netlify+d.id));build.append(link(d.sha.slice(0,12),repo+'/commit/'+d.sha));
    row.append(deploy,build,el('td',d.state+(d.current?' · Current':'')),el('td',timestamp(d.createdAt)),el('td',timestamp(d.publishedAt)));history.append(row);
  }
  if(!history.children.length){const r=el('tr'),c=el('td',data.provider?.available?'No recent production history returned.':'Provider history unavailable.');c.colSpan=5;r.append(c);history.append(r);}
  text('dc-status','Observed '+timestamp(data.observedAt)+' HST · read-only; no publication is authorized by this view.');
}
let sequence=0,controller;
async function refresh(){
  controller?.abort();controller=new AbortController();const request=++sequence;
  const button=by('dc-refresh');button.disabled=true;
  render({blockers:['Refreshing evidence. Publication remains unverified.']});
  text('dc-status','Checking GitHub, Netlify and the canonical sales status…');
  try{
    const response=await fetch('/admin/deployments?format=json',{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error('unavailable');
    const data=await response.json();if(request!==sequence)return;
    render(data);
  }catch{if(request!==sequence)return;render({blockers:['Current evidence is unavailable. Do not publish.']});text('dc-status','Could not verify current evidence. Refresh to retry.');}
  finally{if(request===sequence)button.disabled=false;}
}
by('dc-refresh')?.addEventListener('click',refresh);
if(by('dc-refresh'))refresh();
