(() => {
  'use strict';
  const q=id=>document.getElementById(id),load=q('intelligenceLoad');
  if(!load)return;
  const status=q('intelligenceStatus'),results=q('intelligenceResults'),exp=q('intelligenceExport'),
    query=q('intelligenceQuery'),sort=q('intelligenceSort'),prev=q('intelligencePrev'),next=q('intelligenceNext');
  let data=null,page=0;
  const SIZE=20;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
  const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'Not recorded';
  const timestamp=v=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(new Date(v))+' HST';
  const realms={light:'AUREVA',balance:'HALORA',fire:'SUNVEIL',night:'NOCTURNE'};
  const api=action=>fetch('/admin/people',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action}),signal:AbortSignal.timeout(60000)});
  function metric(label,value){
    const box=el('div',null,'people-metric');box.append(el('span',label),el('strong',value));return box;
  }
  function roster(title,rows,available){
    const box=el('section',null,'intelligence-roster');box.append(el('h3',title));
    if(!available){box.append(el('p','Evidence source unavailable. Ranking withheld.'));return box;}
    if(!rows.length){box.append(el('p','No qualifying recorded activity.'));return box;}
    const list=el('ol');
    for(const r of rows)list.append(el('li',r.name));
    box.append(list);return box;
  }
  const val=r=>({
    spending:r.netCents??-1, attendance:r.attendance, loyalty:r.tierIndex===null?-1:r.tierIndex*10000+r.attendance,
    propensity:r.propensity?.score??-1, founding:r.founding?1:0
  })[sort.value];
  function rowCard(r){
    const box=el('article',null,'intelligence-guest'),head=el('div',null,'intelligence-identity');
    head.append(el('h3',r.name));
    const tags=el('div',null,'intelligence-tags');
    if(r.founding)tags.append(el('span','Founding Wild One','intelligence-badge'));
    for(const b of r.recognition)tags.append(el('span',b,'intelligence-badge'));
    head.append(tags);box.append(head);
    const stats=el('dl',null,'intelligence-stats');
    const field=(label,value)=>{const cell=el('div');cell.append(el('dt',label),el('dd',value));stats.append(cell);};
    field('Recorded net spending',money(r.netCents));
    field('Verified attendance',r.attendance+' · '+(r.realms.map(x=>realms[x]||x).join(', ')||'No realm recorded'));
    field('Earned loyalty',r.loyaltyTier??'Unavailable');
    if(r.founding)field('Collectible number',r.collectibleNumbers===null?'Registry unavailable':r.collectibleNumbers.filter(Boolean).join(', ')||'Not yet issued');
    field('Next-realm propensity',r.alreadyHasNextRealm?'Already ticketed':r.propensity?r.propensity.score+' / 100 · heuristic':'Insufficient verified evidence');
    if(r.propensity){field('Conditional repeat order',money(r.propensity.repeatOrderScenarioCents));field('Lifetime after one repeat order',money(r.propensity.conditionalLifetimeCents));}
    box.append(stats);
    if(r.propensity){const meter=el('progress');meter.max=100;meter.value=r.propensity.score;meter.setAttribute('aria-label','Relative next-realm propensity index, not a probability');box.append(meter);}
    const notes=[];
    if(r.spendingCoverage==='partial'||r.historicalPaymentsUnavailable)notes.push('Historical or payment coverage incomplete.');
    if(r.reviewRequired)notes.push('Conflicting/invalid evidence withheld; recognition and forecast may be withheld.');
    if(r.loyaltyReview)notes.push('Loyalty evidence unavailable or requires review.');
    if(notes.length)box.append(el('p',notes.join(' '),'intelligence-note'));
    return box;
  }
  function renderRows(){
    if(!data)return;
    const term=query.value.trim().toLowerCase();
    const rows=data.rows.filter(r=>r.name.toLowerCase().includes(term)||r.collectibleNumbers?.some(x=>x?.toLowerCase().includes(term)))
      .sort((a,b)=>val(b)-val(a)||a.name.localeCompare(b.name)||a.key.localeCompare(b.key));
    const pages=Math.max(1,Math.ceil(rows.length/SIZE));page=Math.min(page,pages-1);
    const panel=q('intelligenceRows');panel.replaceChildren(...rows.slice(page*SIZE,(page+1)*SIZE).map(rowCard));
    if(!rows.length)panel.append(el('p','No matching eligible guest records.'));
    q('intelligencePages').textContent=(page+1)+' / '+pages+' · '+rows.length+' guests';
    prev.disabled=page===0;next.disabled=page+1>=pages;
  }
  function draw(report){
    data=report;page=0;const s=report.summary;
    q('intelligenceMetrics').replaceChildren(metric('Included guests · recorded net',money(s.recordedNetCents)),metric('Recorded spending guests',s.recordedSpenders),
      metric('Verified attendance events',s.verifiedVisits),metric('Eligible guest records',s.included),
      metric('Historical payment gaps',s.historicalPaymentGaps),metric('Numbered founders',s.numberedFounders??'Unavailable'));
    q('intelligenceRosters').replaceChildren(roster('Top 10 recorded spending',report.rosters.spending,!report.missing.includes('payments')),
      roster('Top 10 loyalty & attendance',report.rosters.loyalty,!report.missing.includes('loyalty')),roster('Top 10 verified attendance',report.rosters.attendance,true));
    q('intelligenceMethod').textContent='Next realm: '+(report.nextRealm?.name||'Not scheduled')+'. The relative propensity score is a heuristic, not a calibrated probability: recency 35%, prior paid admission events 25%, verified attendance 25%, earned loyalty milestones 15%. Conditional repeat-order value uses only recorded historical paid orders; it is not guaranteed spending. Loyalty ranking uses earned tier first, then attendance. Rankings refresh from evidence; recognition candidates receive no automatic rewards or communications.';
    status.textContent='Snapshot '+timestamp(report.generatedAt)+'. '+s.excluded+' inactive or identity-review records excluded; '+s.archiveOnly+' archive-only records not ranked; '+s.uncertain+' require activity or loyalty review. Recorded totals exclude sandbox and uncertain payments and are not complete historical revenue.'+
      (report.missing.length?' Unavailable sources: '+report.missing.join(', ')+'.':'');
    results.hidden=false;renderRows();exp.disabled=false;
  }
  load.addEventListener('click',async()=>{
    load.disabled=true;exp.disabled=true;results.hidden=true;data=null;status.textContent='Reading private verified sources…';
    try{
      const res=await api('intelligence'),report=await res.json();
      if(!res.ok)throw Error(report.error||'Analysis unavailable.');
      if(!Array.isArray(report.rows)||!Array.isArray(report.missing)||!report.summary||!report.rosters)throw Error('Invalid analysis response.');
      draw(report);
    }catch(e){status.textContent=e.message||'Analysis unavailable. Retry.';}finally{load.disabled=false;}
  });
  exp.addEventListener('click',async()=>{
    exp.disabled=true;status.textContent='Preparing a fresh private snapshot export…';
    try{
      const res=await api('intelligence-export');if(!res.ok)throw Error((await res.json()).error||'Export unavailable.');
      if(!/^text\/csv\b/i.test(res.headers.get('content-type')||''))throw Error('Invalid export response.');
      const url=URL.createObjectURL(await res.blob()),a=el('a');a.href=url;a.download='wild-ones-guest-intelligence.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      status.textContent='A fresh private analytics snapshot was exported. Rankings may differ from the displayed snapshot if evidence changed. Store it securely.';
    }catch(e){status.textContent=e.message||'Export unavailable.';}finally{exp.disabled=!data;}
  });
  for(const input of [query,sort])input.addEventListener(input===query?'input':'change',()=>{page=0;renderRows();});
  prev.addEventListener('click',()=>{page--;renderRows();});next.addEventListener('click',()=>{page++;renderRows();});
})();
