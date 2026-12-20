(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const file=el('requestFile'), review=el('requestReview'), confirm=el('requestConfirm');
  const save=el('requestSave'), status=el('requestStatus'), summary=el('requestSummary');
  const find=el('historyFind'), query=el('historyQuery'), next=el('historyNext');
  const count=el('historyCount'), list=el('historyRows');
  let reviewed=null, nextOffset=null;
  async function call(body) {
    const r=await fetch('/api/admin/request-archive',{method:'POST',credentials:'same-origin',
      cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await r.json();
    if (!r.ok) throw Error(data.error||'The archive could not be verified.');
    return data;
  }
  function reset() {
    reviewed=null;
    confirm.checked=false;
    confirm.disabled=save.disabled=true;
    status.textContent=summary.textContent='';
    review.disabled=!file.files.length;
  }
  file.addEventListener('change',reset);
  confirm.onchange=()=>{save.disabled=!reviewed||!confirm.checked;};
  review.onclick=async()=>{
    reset();
    file.disabled=review.disabled=true;
    try {
      const selected=file.files[0];
      if (!selected||selected.size>4100000) throw Error('Select an encrypted JSON export under 4.1 MB.');
      const envelope=JSON.parse(await selected.text());
      const proofs=[], contacts={};
      let offset=0, digest, last;
      do {
        status.textContent='Reviewing requests starting at '+(offset+1)+'…';
        const data=await call({action:'dry-run',envelope,offset});
        if (data.state==='already_imported') {
          status.textContent='This archive is already stored. '+data.total+' requests verified.';
          return;
        }
        if (data.state!=='review'||data.offset!==offset||!data.proof||!data.digest||
            (digest&&data.digest!==digest)||(data.nextOffset!==null&&data.nextOffset<=offset))
          throw Error('Incomplete review. Start again with a fresh file.');
        digest=data.digest;
        proofs.push(data.proof);
        for (const [key,n] of Object.entries(data.contacts)) contacts[key]=(contacts[key]||0)+n;
        last=data;
        offset=data.nextOffset;
      } while (offset!==null);
      if (Object.values(contacts).reduce((n,v)=>n+v,0)!==last.total) throw Error('Contact count mismatch.');
      reviewed={envelope,proofs,confirm:digest};
      summary.textContent=JSON.stringify({total:last.total,decisions:last.counts,contacts,digest},null,2);
      status.textContent='Review complete. Check totals against NOCTURNE before importing. No data saved.';
      confirm.disabled=false;
    } catch (e) { status.textContent=e instanceof SyntaxError?'Invalid export file or response.':e.message; }
    finally { file.disabled=false; review.disabled=!file.files.length; }
  };
  save.onclick=async()=>{
    if (!reviewed||!confirm.checked||save.disabled) return;
    const request=reviewed;
    reviewed=null;
    save.disabled=file.disabled=confirm.disabled=review.disabled=true;
    status.textContent='Saving and verifying the archive…';
    try {
      const saved=await call({action:'apply',...request});
      if (!['imported','already_imported'].includes(saved.state)||saved.digest!==request.confirm)
        throw Error('Read-back verification failed. Check stored history before continuing.');
      status.textContent=saved.total+' archived requests verified. No messages sent.';
      file.value='';
      query.value='';
      await browse(0);
    } catch(e) { status.textContent=e.message+' Check existing history before reviewing again.'; }
    finally { file.disabled=false; confirm.checked=false; review.disabled=!file.files.length; }
  };

  const labels={sourceId:'Submission ID',createdAt:'Submitted',reviewedAt:'Reviewed',preferredName:'Preferred name',
    email:'Email',phone:'Phone',location:'Location',instagram:'Instagram',referral:'Referral',
    community:'Community',whyNocturne:'Reason for applying',groupNames:'Group',
    conductAck:'Conduct acknowledged',selectionAck:'Selection acknowledged',privacyAck:'Privacy acknowledged',
    marketingOptIn:'Original marketing choice (historical only)'};
  async function browse(offset) {
    query.disabled=next.disabled=find.disabled=true;
    list.replaceChildren();
    next.hidden=true;
    try {
      const data=await call({action:'browse',query:query.value,offset});
      count.textContent=data.total ? data.matches+' matching requests out of '+data.total+
        (data.records.length?' · Showing '+(offset+1)+'–'+(offset+data.records.length):'') : 'No request archive yet.';
      for (const row of data.records) {
        const detail=document.createElement('details'), title=document.createElement('summary');
        title.textContent=(row.fullName||row.sourceId)+' · '+row.status;
        const body=document.createElement('pre');
        body.textContent=Object.entries(labels).map(([key,label])=>label+' — '+(row[key]??'Unrecorded')).join('\n');
        detail.append(title,body);
        list.append(detail);
      }
      nextOffset=data.nextOffset;
      next.hidden=nextOffset===null;
    } catch(e) { count.textContent=e.message; }
    finally { query.disabled=next.disabled=find.disabled=false; }
  }
  find.onclick=()=>browse(0);
  query.oninput=()=>{next.hidden=true;};
  query.onkeydown=e=>{if(e.key==='Enter') browse(0);};
  next.onclick=()=>browse(nextOffset);
})();
