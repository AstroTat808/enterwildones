(()=>{
  'use strict';
  const q=s=>document.querySelector(s),file=q('#manifest'),dry=q('#dryRun'),apply=q('#applyImport'),confirm=q('#confirmImport'),status=q('#migrationStatus'),result=q('#migrationResult');
  let envelope=null,review=null,enabled=false,busy=false,launchProofs=null;
  const verifyButton=q('#verifyMigration'),authorize=q('#authorizeCampaign'),campaignConfirm=q('#campaignConfirmation'),launchStatus=q('#launchStatus'),launchResults=q('#launchResults');
  function reset(){launchProofs=null;authorize.disabled=true;campaignConfirm.disabled=true;campaignConfirm.value='';verifyButton.disabled=true;launchResults.textContent='';review=null;confirm.checked=false;confirm.disabled=true;apply.disabled=true;result.textContent='';}
  async function summary(){
    const r=await fetch('/admin/community?format=json',{cache:'no-store',credentials:'same-origin'}),d=await r.json();
    if(!r.ok)throw Error(d.error||'Community data unavailable.');
    enabled=d.migrationEnabled===true;dry.disabled=!enabled||!file.files.length||busy;
    q('#communityStatus').textContent='Migration '+(enabled?'enabled':'disabled')+' · Member access '+(d.communityEnabled?'enabled':'disabled');
    const dl=q('#communityCounts');dl.replaceChildren();
    for(const [key,value] of Object.entries(d.counts||{})){const group=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key.replace(/([A-Z])/g,' $1');dd.textContent=String(value);group.append(dt,dd);dl.append(group);}
    q('#rewardCounts').textContent=d.rewards?JSON.stringify(d.rewards,null,2):'Reward ledger not commissioned.';
    q('#campaignStatus').textContent=(d.counts?.campaignEligible||0)+' verified opt-in founding recipients · AUREVA sales '+(d.salesOpen===true&&d.salesStatus==='open'?'open':'closed or unverified')+' · campaign send disabled.';
  }
  async function runBatch(action,offset,reviewToken,digest,approvedIds){
    const body={action,export:envelope,offset,limit:25,...(action==='apply'?{confirm:digest,reviewToken,approvedIds}:{})};
    const r=await fetch('/api/admin/legacy-migration',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)}),d=await r.json();
    if(!r.ok||!d.ok)throw Error(d.error||'Migration batch failed.');
    return d;
  }
  file.addEventListener('change',()=>{envelope=null;reset();dry.disabled=!enabled||!file.files.length||busy;});
  confirm.addEventListener('change',()=>{apply.disabled=busy||!review||!confirm.checked;});
  dry.addEventListener('click',async()=>{
    if(busy||!enabled)return;busy=true;file.disabled=true;dry.disabled=true;reset();
    try{
      if(!file.files[0]||file.files[0].size>2500000)throw Error('Select a signed JSON export smaller than 2.5 MB.');
      envelope=JSON.parse(await file.files[0].text());
      let offset=0,counts={},rows=[],batches=[],digest=null;
      do{
        status.textContent='Reviewing record '+(offset+1)+'…';
        const d=await runBatch('dry-run',offset);
        if(digest&&digest!==d.digest)throw Error('Export changed during review.');
        digest=d.digest;batches.push({offset,token:d.reviewToken,approvedIds:d.approvedIds});rows.push(...d.results);
        for(const [k,v] of Object.entries(d.counts||{}))counts[k]=(counts[k]||0)+v;
        offset=d.nextOffset;
      }while(offset!==null);
      review={digest,batches};verifyButton.disabled=false;result.textContent=JSON.stringify({digest,counts,records:rows},null,2);status.textContent='Dry run complete. Review results before authorizing import.';confirm.disabled=false;
    }catch(e){reset();status.textContent=e.message||'Dry run failed.';}finally{busy=false;file.disabled=false;dry.disabled=!enabled||!file.files.length;}
  });
  apply.addEventListener('click',async()=>{
    if(busy||!review||!confirm.checked)return;
    busy=true;file.disabled=true;dry.disabled=true;apply.disabled=true;confirm.disabled=true;
    const counts={},rows=[];
    try{
      for(const batch of review.batches){
        status.textContent='Importing reviewed batch starting at '+(batch.offset+1)+'…';
        const d=await runBatch('apply',batch.offset,batch.token,review.digest,batch.approvedIds);
        rows.push(...d.results);for(const [k,v] of Object.entries(d.counts||{}))counts[k]=(counts[k]||0)+v;
        result.textContent=JSON.stringify({counts,records:rows},null,2);
      }
      status.textContent='Import finished. Review exceptions and updated totals. No email was sent.';review=null;verifyButton.disabled=false;
      await summary();
    }catch(e){status.textContent=(e.message||'Import stopped.')+' Run a fresh dry run before resuming; successful records are preserved.';review=null;}finally{busy=false;file.disabled=false;dry.disabled=!enabled||!file.files.length;confirm.checked=false;confirm.disabled=true;apply.disabled=true;}
  });
  async function launchRequest(body){
    const r=await fetch('/api/admin/community-launch',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({...body,export:envelope})}),d=await r.json();
    if(!r.ok)throw Error([d.error,...(d.blockers||[])].filter(Boolean).join('\n'));
    return d;
  }
  verifyButton.addEventListener('click',async()=>{
    if(busy||!envelope)return;busy=true;file.disabled=true;dry.disabled=true;apply.disabled=true;verifyButton.disabled=true;authorize.disabled=true;campaignConfirm.disabled=true;campaignConfirm.value='';launchProofs=null;
    try{
      let offset=0,digest=null,proofs=[],results=[];
      do{launchStatus.textContent='Verifying imported record '+(offset+1)+'…';const d=await launchRequest({action:'verify',offset});if(digest&&digest!==d.digest)throw Error('Export changed.');digest=d.digest;proofs.push(d.proof);results.push(...d.results);offset=d.nextOffset;}while(offset!==null);
      const exceptions=results.filter(x=>!x.verified),count=proofs.reduce((n,p)=>n+p.audience.length,0);
      launchResults.textContent=JSON.stringify({verified:results.length-exceptions.length,exceptions,eligibleCampaignRecipients:count},null,2);
      if(exceptions.length)throw Error('Resolve all historical and Passport exceptions before authorizing.');
      launchProofs={digest,proofs};launchStatus.textContent='All imported identity records verified. No user mailbox sign-in was impersonated. Review audience count and authorize only after live release gates pass.';campaignConfirm.disabled=false;
    }catch(e){launchStatus.textContent=e.message;launchProofs=null;}finally{busy=false;file.disabled=false;dry.disabled=!enabled||!file.files.length;verifyButton.disabled=!envelope;apply.disabled=!review||!confirm.checked;}
  });
  campaignConfirm.addEventListener('input',()=>{authorize.disabled=busy||!launchProofs||campaignConfirm.value!=='AUTHORIZE FOUNDING CAMPAIGN';});
  authorize.addEventListener('click',async()=>{
    if(busy||!launchProofs||campaignConfirm.value!=='AUTHORIZE FOUNDING CAMPAIGN')return;busy=true;authorize.disabled=true;verifyButton.disabled=true;file.disabled=true;dry.disabled=true;
    try{const d=await launchRequest({action:'authorize',...launchProofs,confirmation:campaignConfirm.value});launchStatus.textContent='Campaign audience authorized: '+d.recipientCount+' recipients. Authorization '+d.authorizationId+'. No emails sent.';launchProofs=null;campaignConfirm.disabled=true;}
    catch(e){launchStatus.textContent=e.message;}finally{busy=false;file.disabled=false;verifyButton.disabled=false;dry.disabled=!enabled||!file.files.length;authorize.disabled=!launchProofs||campaignConfirm.value!=='AUTHORIZE FOUNDING CAMPAIGN';}
  });
  summary().catch(e=>{q('#communityStatus').textContent=e.message;});
})();