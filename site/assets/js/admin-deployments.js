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
  if(rows.some(r=>r.status!=='passed'))details.open=true;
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
function readiness(data){
  const rows=data.readiness?.checks;
  const states={blocked:'Blocked',pending:'Pending',unknown:'Unverified',verified:'Verified'};
  const pending=by('dc-unresolved'),done=by('dc-verified'),rail=by('dc-rail'),native=by('dc-native');
  for(const n of [pending,done,rail,native])n.replaceChildren();
  by('dc-complete').hidden=true;
  by('dc-protected').replaceChildren(el('li','Protected review required.'));
  text('dc-count','Unverified');text('dc-totals','No current security evidence. Keep publication on hold.');
  if(!Array.isArray(rows)||rows.length!==11||rows.length!==data.readiness.total||
    rows.some(r=>!r?.key||!Object.hasOwn(states,r.status))||new Set(rows.map(r=>r.key)).size!==rows.length)return false;
  const counts={blocked:0,pending:0,unknown:0,verified:0};
  for(const row of rows){
    counts[row.status]++;
    const segment=el('span');segment.className=row.status;rail.append(segment);
  }
  for(const status of Object.keys(states)){
    for(const row of rows.filter(r=>r.status===status)){
      const line=el('div'),copy=el('div'),tag=el('span',states[status]);
      line.className='dc-line';copy.append(el('strong',row.label));
      if(status!=='verified')copy.append(el('p',row.action));
      tag.className='dc-tag '+(status==='verified'?'dc-good':status==='blocked'?'dc-bad':status==='pending'?'dc-warn':'dc-muted');
      line.append(copy,tag);(status==='verified'?done:pending).append(line);
    }
  }
  text('dc-count',counts.verified+' / '+rows.length+' verified');
  text('dc-totals',counts.blocked+' blocked · '+counts.pending+' pending · '+counts.unknown+' unverified');
  text('dc-complete-title','Verified checks ('+counts.verified+')');
  by('dc-complete').hidden=!counts.verified;
  if(Array.isArray(data.readiness.protectedSteps)&&data.readiness.protectedSteps.length)
    by('dc-protected').replaceChildren(...data.readiness.protectedSteps.map(v=>el('li',v)));
  const app=data.pr?.netlify;
  native.append(el('strong','Netlify preview · '+(validId(data.selected?.number)?'PR #'+data.selected.number:'No selected PR')));
  native.append(el('p',app?.reason||'Preview rule checks unavailable. Production still requires its own evidence.'));
  if(app?.status==='verified'&&DEPLOY.test(app.deployId)&&data.pr.sha===data.selected?.sha)
    native.append(link('Inspect preview '+app.deployId.slice(0,10),netlify+app.deployId));
  return counts.verified===rows.length;
}
function render(data){
  const complete=readiness(data);
  const open=data.sales==='open';
  metric('dc-sales',open?'OPEN':data.sales==='closed'?'CLOSED':'Unverified',data.sales);
  metric('dc-serving',data.identityConfirmed?'Verified live':'Unverified',data.identityConfirmed?'passed':'unverified');
  text('dc-serving-sha',shaText(data.provider?.current?.sha||data.runtime?.sha));
  const locked=data.provider?.current?.locked;
  metric('dc-lock',locked===true?'Locked':locked===false?'Not locked':'Unverified',locked===true?'locked':locked===false?'blocked':'unverified');
  metric('dc-certified',data.live?.ready===true?'Certified':'Not verified',data.live?.ready===true?'certified':'unverified');
  by('dc-blockers').replaceChildren(...(Array.isArray(data.blockers)?data.blockers:['Publication authorization unverified.']).map(v=>el('li',v)));
  const safety=data.safety;
  const review=complete&&safety?.candidateReviewReady===true&&safety?.decision==='review_handoff'&&safety?.publicationAuthorized===false;
  metric('dc-decision',review?'REVIEW HANDOFF':'HOLD',review?'unverified':'blocked');
  text('dc-decision-detail',review?'Exact candidate eligible for protected review, not publication.':'No release is authorized.');
  const risk=safety?.interruptionRisk;
  metric('dc-risk',({critical:'CRITICAL',warning:'HELD / REVIEW',protected:'PROTECTED',not_active:'Sales closed'})[risk]||'Unverified',risk==='critical'?'blocked':risk==='protected'?'passed':'unverified');
  text('dc-attempt',safety?.attempted===true?'New production activity observed':safety?.attempted===false?'No new production activity observed':'Production activity unverified');
  by('dc-risk-findings').replaceChildren(...(Array.isArray(safety?.findings)&&safety.findings.length?safety.findings.map(v=>el('li',v.message)): [el('li',safety?.interruptionRisk==='protected'?'Incumbent is locked and serving; no new attempt observed.':'Current safety decision remains unverified or on hold.')]));
  const candidate=by('dc-candidate-link');candidate.hidden=true;candidate.removeAttribute('href');
  if(review&&data.candidate&&DEPLOY.test(data.candidate.id)&&SHA.test(data.candidate.sha)){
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
let sequence=0,controller,expiry;
async function refresh(){
  clearTimeout(expiry);controller?.abort();controller=new AbortController();const request=++sequence;
  const button=by('dc-refresh');button.disabled=true;
  render({blockers:['Refreshing evidence. Publication remains unverified.']});
  text('dc-status','Checking GitHub, Netlify and the canonical sales status…');
  try{
    const response=await fetch('/admin/deployments?format=json',{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error('unavailable');
    const data=await response.json();if(request!==sequence)return;
    const age=Date.now()-Date.parse(data.observedAt);
    if(!Number.isFinite(age)||age>300000||age< -60000)throw Error('stale');
    render(data);
    expiry=setTimeout(()=>{
      if(request!==sequence)return;
      render({blockers:['Refresh expired evidence before reviewing a release.']});
      text('dc-status','Evidence expired. Refresh to recheck security and sales.');
    },300000-Math.max(0,age));
  }catch{if(request!==sequence)return;render({blockers:['Current evidence is unavailable. Do not publish.']});text('dc-status','Could not verify current evidence. Refresh to retry.');}
  finally{if(request===sequence)button.disabled=false;}
}
by('dc-refresh')?.addEventListener('click',refresh);
if(by('dc-refresh'))refresh();
