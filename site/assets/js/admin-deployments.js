import {readReleaseEvidence} from './release-recovery.mjs';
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
  const recovery=data.recovery;
  text('dc-recovery-status',recovery?.message||'Recovery evidence unavailable. Keep publication on hold.');
  text('dc-recovery-identity',SHA.test(recovery?.sha||'')&&DEPLOY.test(recovery?.deployId||'')?recovery.sha+' · '+recovery.deployId:'Exact deployment unverified.');
  const recoveryChecks=by('dc-recovery-checks');recoveryChecks.replaceChildren();
  if(Array.isArray(recovery?.checks)){
    const failed=recovery.checks.map(row=>({...row,status:'failed'}));
    checkGroup(recoveryChecks,'Failed published workflows',failed.filter(row=>!row.jobId),'workflow');
    checkGroup(recoveryChecks,'Failed published jobs',failed.filter(row=>row.jobId),'job');
  }
  certification('live',data.live);certification('main',data.main);
  const checks=by('dc-pr-checks');checks.replaceChildren();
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
function renderQueue(data,message='Current evidence unavailable. Refresh the queue.'){
  const list=by('dc-prs');list.replaceChildren();
  const stages=by('dc-sequence');stages?.replaceChildren();
  text('dc-first','Verify #164 first');text('dc-combined','Combined release unverified');
  if(!Array.isArray(data?.pulls)){text('dc-order',message);return;}
  if(Array.isArray(data.sequence?.stages)&&stages){
    const labels={complete:'Merged commit in certified live history',verify_provider:'HOLD · Verify restricted provider authentication and production identity',wait_dependency:'HOLD · Previous release not verified live',resolve_production_failure:'HOLD · Resolve exact production failures',review_production_candidate:'Review production candidate through protected handoff',retarget_after_dependency:'Review retarget to main',review_draft:'Review draft',review_source_merge:'Review source merge (not publication)',complete_source_checks:'Complete source checks',hold:'HOLD · Evidence unavailable'};
    for(const stage of data.sequence.stages){
      if(!validId(stage.number))continue;
      const row=el('div');row.className='dc-queue-row';
      row.append(el('strong',String(stage.order).padStart(2,'0')+' · PR #'+stage.number),el('small',(stage.state||'unverified')+' · Workflow evidence: '+(stage.workflowState||'unverified')),el('small',labels[stage.next]||labels.hold),link('Review PR #'+stage.number,repo+'/pull/'+stage.number));
      stages.append(row);
    }
  }
  text('dc-first',data.bootstrapOpen?'#164 · Open · first in sequence':'#164 absent · verify production history');
  text('dc-combined',validId(data.combined)?'PR #'+data.combined+' · after #164':'Awaiting a combined PR targeting main');
  const missing=data.missingSources?.length?' · Not open: '+data.missingSources.map(n=>'#'+n).join(', '):'';
  text('dc-order',data.pulls.length+' open · '+data.pulls.filter(x=>x.draft).length+' drafts · '+timestamp(data.observedAt)+' HST'+missing);
  for(const p of data.pulls){
    if(!validId(p.number)||!SHA.test(p.sha))continue;
    const card=el('details');card.className='dc-queue-row';
    const label=({bootstrap:'Release 1',combined:'Release 2',source:'Source '+p.order,unplanned:'Unscheduled'})[p.role]||'Unscheduled';
    const summary=el('summary',label+' · #'+p.number+(p.draft?' · Draft':'')+' — '+p.title);
    const deps=p.dependencies.map(n=>'#'+n).join(', ');
    summary.append(el('small',(deps?'Depends on '+deps+' · ':'')+'Base '+p.base+' · '+p.sha.slice(0,10)));
    const rows=p.workflows;
    if(Array.isArray(rows)&&rows.length){
      const count=el('small'),bar=el('progress');bar.className='dc-progress';bar.max=rows.length;bar.value=p.passed;
      bar.setAttribute('aria-label','PR '+p.number+' workflow checks passed');
      const failed=rows.filter(x=>x.status==='failed').length;
      const missingRuns=rows.filter(x=>x.status==='missing').length;
      count.append(bar,el('span',p.passed+' / '+rows.length+' passed'+(failed?' · '+failed+' failed':'')+(missingRuns?' · '+missingRuns+' missing':'')));
      summary.append(count);card.open=failed>0;
    }else summary.append(el('small','Workflow evidence unavailable'));
    card.append(summary,link('View PR #'+p.number,repo+'/pull/'+p.number));
    if(p.checkedAt)card.append(el('small','Checked '+timestamp(p.checkedAt)+' HST'));
    checkGroup(card,'Workflow details',rows,'workflow');
    list.append(card);
  }
}
let sequence=0,controller,expiry,queueExpiry;
async function refreshQueue(request,signal){
  clearTimeout(queueExpiry);renderQueue(null,'Checking all open branches…');
  try{
    const response=await fetch('/admin/deployments?format=queue',{method:'GET',credentials:'same-origin',cache:'no-store',signal});
    if(!response.ok)throw Error('unavailable');
    const data=await response.json();if(request!==sequence)return;
    const age=Date.now()-Date.parse(data.observedAt);
    if(!Number.isFinite(age)||age>300000||age< -60000)throw Error('stale');
    renderQueue(data);
    queueExpiry=setTimeout(()=>{if(request===sequence)renderQueue(null,'Queue evidence expired. Refresh to check the current heads.');},300000-Math.max(age,0));
  }catch{if(request===sequence)renderQueue(null);}
}
async function refresh(){
  clearTimeout(expiry);controller?.abort();controller=new AbortController();const request=++sequence;
  const button=by('dc-refresh');button.disabled=true;
  void refreshQueue(request,controller.signal);
  render({blockers:['Refreshing evidence. Publication remains unverified.']});
  text('dc-status','Checking GitHub, Netlify and the canonical sales status…');
  try{
    const response=await readReleaseEvidence('/admin/deployments?format=json',{signal:controller.signal,onRetry:()=>{if(request===sequence)text('dc-status','Temporary gateway failure. Retrying evidence once…');}});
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

// Optional client countdown. Every POST repeats the server checks.
const reviewButton=by('dc-netlify-review');
if(reviewButton?.dataset?.until){
  const expire=()=>{
    const remaining=Date.parse(reviewButton.dataset.until)-Date.now();
    if(!(remaining>0)){
      reviewButton.disabled=true;
      reviewButton.textContent='Grant expired · review required';
    }else setTimeout(expire,Math.min(remaining,300000));
  };
  expire();
  window.addEventListener('pageshow',expire);
}
