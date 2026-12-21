(() => {
  'use strict';
  const get=id=>document.getElementById(id);
  const totals=get('peopleTotals'),integrity=get('peopleIntegrity'),status=get('peopleStatus'),list=get('peopleRows');
  const form=get('peopleFilter'),query=get('peopleQuery'),filter=get('peopleFilterStatus'),previous=get('peoplePrevious'),next=get('peopleNext');
  let offset=0,nextOffset=null,active={query:'',filter:'all'},busy=false;
  const make=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;};
  const date=v=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Honolulu'}).format(new Date(v))+' HST':'Not recorded';
  const value=v=>v===true?'Yes':v===false?'No':v===null||v===undefined||v===''?'Not recorded':String(v);
  const tag=(label,kind='')=>make('span',label,'people-tag '+kind);
  const field=(dl,label,v)=>{dl.append(make('dt',label),make('dd',value(v)));};
  const section=(title,fields)=>{const box=make('div',undefined,'people-detail'),dl=make('dl');box.append(make('h3',title),dl);for(const [label,v] of fields)field(dl,label,v);return box;};
  const labels={sourceId:'Original submission ID',status:'Original decision',createdAt:'Submitted',reviewedAt:'Reviewed',fullName:'Full name',preferredName:'Preferred name',email:'Email',phone:'Phone',location:'Location',instagram:'Instagram',referral:'Referral',community:'Community',whyNocturne:'Reason for applying',groupNames:'Group names',conductAck:'Conduct acknowledged',selectionAck:'Selection acknowledged',privacyAck:'Privacy acknowledged',marketingOptIn:'Original marketing choice (historical only)'};
  const decision=v=>({approved:'Approved',pending:'Pending',declined:'Declined',shortlist:'Shortlisted'})[v]||v;
  function drawTotals(s){
    totals.replaceChildren();
    for(const [label,n] of [['Original requests',s.applications],['Approved',s.decisions.approved],['Pending',s.decisions.pending],['Declined',s.decisions.declined],['Shortlisted',s.decisions.shortlist],['Passport records',s.passportRecords],['Linked requests',s.linkedRequests],['Archive only',s.archiveOnly],['Imported memberships',s.memberships],['Founding Wild Ones',s.founding]]){
      const box=make('div',undefined,'people-metric');box.append(make('span',label),make('strong',String(n)));totals.append(box);
    }
    integrity.textContent=s.directoryEntries+' directory entries · '+s.passportEntries+' Passport display groups · '+s.sourceExceptions+' source ownership exceptions · '+s.sharedContactEntries+' entries with shared contacts. Shared contacts remain separate; linked Passport records are displayed together without transferring access.';
  }
  function timelinePanel(r){
    const panel=make('section',undefined,'people-detail people-timeline'),notice=make('p','Select Load activity to view the complete recorded history.'),history=make('ol',undefined,'people-timeline-list'),loadButton=make('button','Load activity');
    const spending=make('div',undefined,'people-spending'),exportButton=make('button','Export guest history (CSV)'),exportNotice=make('p');
    exportButton.type='button';exportNotice.setAttribute('role','status');
    spending.append(make('h4','Lifetime spending'),make('p','Load activity to see recorded live payment totals.'));
    notice.setAttribute('role','status');history.setAttribute('aria-label','Guest activity, newest first');loadButton.type='button';
    panel.append(make('h3','Guest activity timeline'),spending,exportButton,exportNotice,notice,history,loadButton);
    let cursor=0,snapshot=null;
    const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'Unavailable';
    function drawSpending(data){
      spending.replaceChildren(make('h4','Lifetime spending'));
      const s=data.spending;
      if(!s){spending.append(make('p','No verified payment total available. Historical NOCTURNE payment amounts were not imported.'));return;}
      const dl=make('dl');
      for(const [label,n] of [['Recorded gross',s.grossCents],['Settled refunds',s.settledRefundCents],['Recorded net spending',s.netCents]])field(dl,label,money(n));
      field(dl,'Paid orders',s.paidOrders);field(dl,'Fully refunded orders',s.fullyRefundedOrders);
      spending.append(dl,make('p','Recorded live USD only · '+s.reviewRequired+' payment(s) require review. '+s.excludedSandbox+' sandbox, '+s.excludedPending+' pending/expired and '+s.excludedDuplicateRefunds+' duplicate-refunded records excluded. Historical payments without imported amounts are not included; this is not a settlement statement.'));
      if(s.coverage==='partial')spending.append(tag('Incomplete coverage · review sources','review'));
    }
    exportButton.addEventListener('click',async()=>{
      exportButton.disabled=true;exportNotice.textContent='Preparing a private guest history export…';
      try{
        const response=await fetch('/admin/people',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'report',key:r.key})});
        if(!response.ok)throw Error((await response.json()).error||'Export unavailable.');
        if(!/^text\/csv\b/i.test(response.headers.get('Content-Type')||''))throw Error('Invalid report response.');
        const url=URL.createObjectURL(await response.blob()),a=make('a');a.href=url;a.download='wild-ones-guest-history.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
        exportNotice.textContent='Guest history exported. Store this private report securely.';
      }catch(e){exportNotice.textContent=e.message||'Export unavailable.';}
      finally{exportButton.disabled=false;}
    });
    async function fetchPage(){
      if(cursor===null||loadButton.disabled)return;
      loadButton.disabled=true;notice.textContent='Retrieving activity…';
      try{
        const response=await fetch('/admin/people',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'timeline',key:r.key,offset:cursor,...(cursor>0?{snapshot}:{})})});
        const data=await response.json();
        if(response.status===409){cursor=0;snapshot=null;history.replaceChildren();throw Error(data.error||'Activity changed. Reload the timeline.');}
        if(!response.ok)throw Error(data.error||'Activity unavailable.');
        if(!Array.isArray(data.events)||!Array.isArray(data.missing))throw Error('Invalid activity response.');
        drawSpending(data);
        const warnings=[];
        if(data.missing.length)warnings.push('Unavailable sources: '+data.missing.join(', ')+'. Missing records are not verified zeroes.');
        if(data.exceptions)warnings.push(data.exceptions+' conflicting or invalid records withheld for review.');
        for(const event of data.events){
          const row=make('li'),header=make('div',undefined,'people-timeline-head');
          header.append(tag(event.category),make('span',event.at?date(event.at):'Time not recorded','people-timeline-date'));
          row.append(header,make('strong',event.title));
          const details=[event.event,event.status&&'Status: '+event.status,event.mode&&'Mode: '+event.mode,event.amount&&Number.isSafeInteger(event.amount.cents)&&event.amount.currency+' '+(event.amount.cents/100).toFixed(2),Number.isSafeInteger(event.refundedCents)&&'Refunded: '+(event.refundedCents/100).toFixed(2),event.account&&'Passport: '+event.account,event.record&&'Record: '+event.record,event.source&&'Source: '+event.source].filter(Boolean);
          row.append(make('p',details.join(' · ')));history.append(row);
        }
        notice.textContent=(data.total?history.children.length+' of '+data.total+' recorded events · newest first.':'No activity events in available sources.')+(warnings.length?' '+warnings.join(' '):'')+' Undated records appear last.';
        snapshot=data.snapshot;cursor=data.nextOffset;loadButton.textContent=cursor===null?'All recorded activity shown':'Load older activity';
      }catch(e){notice.textContent=e.message||'Activity unavailable. Retry.';loadButton.textContent='Retry activity';}
      finally{loadButton.disabled=cursor===null;}
    }
    loadButton.addEventListener('click',fetchPage);
    return panel;
  }
  function renderRow(r,events){
    const detail=make('details',undefined,'people-record'),summary=make('summary');
    summary.append(make('span',r.name,'people-record-title'));
    const tags=make('span',undefined,'people-tags');
    if(r.accounts.length)tags.append(tag(r.accounts.length===1?'Passport · '+r.accounts[0].status:r.accounts.length+' linked Passport records'));
    else tags.append(tag('Archive only'));
    for(const s of new Set(r.requests.map(a=>a.status)))tags.append(tag('NOCTURNE · '+decision(s)));
    if(r.memberships.some(m=>m.recognition))tags.append(tag('✦ Founding Wild One','founding'));
    if(r.memberships.some(m=>m.status==='approved-history'))tags.append(tag('Approved historical membership'));
    if(r.memberships.some(m=>m.status==='revoked'))tags.append(tag('Revoked membership','review'));
    if(r.review||r.sharedContact)tags.append(tag(r.review?'Source ownership review':'Shared contact · review only','review'));
    summary.append(tags);detail.append(summary);
    const body=make('div',undefined,'people-record-body');
    for(const a of r.accounts){
      const account=section('Passport identity',[['Name',a.name],['Passport ID',a.id],['Status',a.status],['Login email',a.email],['Original email',a.original],['Phone',a.phone],['Activation recorded',a.login?date(a.login):'Not recorded'],...events.map((event,i)=>[event,a.realms?.[i]||'No recorded activity'])]);
      const link=make('a','Open full guest record');link.href='/admin/users?user='+encodeURIComponent(a.id);account.append(link);body.append(account);
    }
    for(const a of r.requests){
      const fields=Object.entries(labels).map(([k,label])=>[label,['createdAt','reviewedAt'].includes(k)?date(a[k]):k==='status'?decision(a[k]):a[k]]);
      body.append(section('Original NOCTURNE application',fields));
    }
    for(const m of r.memberships){
      body.append(section('NOCTURNE 2026 membership',[['Passport ID',m.userId],['Submission ID',m.sourceId],['Recognition',m.recognition?'Founding Wild One · Verified attendance':m.status==='revoked'?'Revoked':'Approved historical membership'],['Attendance evidence',m.attendance],['Approved at',date(m.approvedAt)],['Checked in',date(m.checkedInAt)],['Historical ticket ID',m.ticketId],['Imported at',date(m.importedAt)],['Revoked at',date(m.revokedAt)]]));
    }
    if(r.review||r.sharedContact)body.append(make('p','Original records are preserved independently. Review identity ownership in Passport Health or User Management; this directory does not merge accounts.'));
    body.prepend(timelinePanel(r));detail.append(body);return detail;
  }
  async function load(at){
    if(busy)return;busy=true;previous.disabled=next.disabled=true;form.querySelector('button').disabled=true;query.disabled=filter.disabled=true;
    list.replaceChildren();totals.replaceChildren();integrity.textContent='Checking source integrity…';status.textContent='Loading verified people…';
    try{
      const response=await fetch('/admin/people',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...active,offset:at})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Directory unavailable.');
      drawTotals(data.summary);offset=data.offset;nextOffset=data.nextOffset;
      status.textContent=data.total?data.total+' matching entries · Showing '+(offset+1)+'–'+(offset+data.rows.length):'No people match these filters.';
      for(const row of data.rows)list.append(renderRow(row,data.events));
      previous.disabled=offset===0;next.disabled=nextOffset===null;
    }catch(e){status.textContent=e.message||'Directory unavailable.';integrity.textContent='Source data unavailable. No incomplete figures are displayed.';offset=0;nextOffset=null;}
    finally{busy=false;form.querySelector('button').disabled=false;query.disabled=filter.disabled=false;}
  }
  form.addEventListener('submit',e=>{e.preventDefault();if(busy)return;active={query:query.value.trim(),filter:filter.value};load(0);});
  filter.addEventListener('change',()=>{if(!busy){active={query:query.value.trim(),filter:filter.value};load(0);}});
  previous.addEventListener('click',()=>load(Math.max(0,offset-25)));
  next.addEventListener('click',()=>{if(nextOffset!==null)load(nextOffset);});
  load(0);
})();

