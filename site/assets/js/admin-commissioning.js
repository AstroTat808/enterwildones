(() => {
  'use strict';
  const panel=document.querySelector('#protectedCommissioning');
  if(!panel)return;
  const q=id=>document.getElementById(id);
  const select=q('eventSelect'),run=q('runProtectedReport'),download=q('downloadProtectedReport'),inspect=q('inspectSandboxTicket'),reconcile=q('reconcileSandboxTicket'),open=q('openFirstLight'),close=q('closeFirstLight'),input=q('sandboxTicketId');
  const reportOutput=q('protectedReport'),planOutput=q('sandboxPlanResult'),launchOutput=q('protectedLaunchResult'),gatesOutput=q('operationFirstLightGates'),refreshGates=q('refreshLaunchGates');
  const AUREVA='aureva-2026',PRODUCTION='https://enterwildones.com',classify=q('classifyUsedRehearsal'),defer=q('approvePurchaseDeferral'),deferralOutput=q('purchaseDeferralResult'),deferralPanel=q('purchaseDeferralPanel');
  const exceptionPanel=q("salesExceptionPanel"),exceptionOutput=q("salesExceptionResult"),exceptionButton=q("approveSalesException");
  let busy=false,plan=null,report=null,reportTimer=null,planTimer=null;
  const eligible=()=>location.origin===PRODUCTION&&select?.value===AUREVA;
  function row(target,label,state,detail){
    const p=document.createElement('p');p.className='safe-fix-result';p.dataset.state=state;
    const b=document.createElement('b');b.textContent=label+' — '+state.toUpperCase()+': ';
    p.append(b,document.createTextNode(String(detail??'')));target.append(p);
  }
  function resetReport(){report=null;clearTimeout(reportTimer);open.disabled=true;close.disabled=true;download.disabled=true;if(defer)defer.disabled=true;if(exceptionButton)exceptionButton.disabled=true;if(exceptionPanel)exceptionPanel.hidden=true;if(exceptionOutput)exceptionOutput.replaceChildren();if(deferralPanel)deferralPanel.hidden=true;if(deferralOutput)deferralOutput.replaceChildren();gatesOutput.replaceChildren();row(gatesOutput,'Gate evidence','skipped','Refresh to verify current production status and purchase-deferral eligibility.');}
  function resetPlan(){plan=null;clearTimeout(planTimer);reconcile.disabled=true;classify.disabled=true;}
  function controls(){
    const allowed=eligible()&&!busy;
    run.disabled=!allowed;refreshGates.disabled=!allowed;inspect.disabled=!allowed;input.disabled=!allowed;
    const usedRetirement=plan?.retirement?.eligible===true&&plan?.eligible!==true;
    reconcile.textContent=usedRetirement?'Retire used practice admission & release seat':'Void unused sandbox admission & release seat';
    reconcile.disabled=!(allowed&&(plan?.eligible===true||usedRetirement)&&plan.ticketId===input.value.trim());
    classify.disabled=!(allowed&&plan?.usedRehearsal?.eligible===true&&!plan.usedRehearsal.archived&&plan.ticketId===input.value.trim());
    open.disabled=!(allowed&&report?.canOpen===true);
    close.disabled=!allowed; // Emergency close does not depend on external report availability.
    download.disabled=!(allowed&&report);
    if(defer)defer.disabled=!(allowed&&report?.report?.deferral?.eligible===true&&report.report.deferral.approved!==true);
    if(exceptionButton)exceptionButton.disabled=!(allowed&&report?.salesException?.eligible===true&&report.salesException.approved!==true);
  }
  async function request(query={},body=null){
    if(!eligible())throw Error('Select AUREVA on the published production site.');
    const params=new URLSearchParams({eventId:AUREVA,...query});
    const response=await fetch('/api/admin/readiness?'+params,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:AUREVA,...body})}:{})});
    const d=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(d.error||'Production request failed.');
    if(!eligible())throw Error('Realm changed. Recheck.');
    return d;
  }
  async function operation(output,fn){
    if(busy||!eligible())return;
    busy=true;const prior=select.disabled;select.disabled=true;controls();
    output.replaceChildren();row(output,'Production verification','checked','Checking current records…');
    try{await fn();}catch(e){output.replaceChildren();row(output,'Action blocked','blocked',e.message||'Verification failed.');}
    finally{busy=false;select.disabled=prior;controls();}
  }
  function renderReport(d){
    if(d.report?.eventId!==AUREVA||typeof d.canOpen!=='boolean'||typeof d.salesOpen!=='boolean')throw Error('Invalid commissioning report.');
    report=d;reportOutput.replaceChildren();gatesOutput.replaceChildren();
    const gates=Array.isArray(d.gates)?d.gates:[];
    const required=gates.filter(g=>g.required===true),passed=required.filter(g=>g.status==='passed').length,deferred=required.filter(g=>g.status==='deferred').length;
    row(gatesOutput,'Mandatory gate observations',required.length>0&&passed===required.length?'passed':passed+deferred===required.length?'checked':'blocked',passed+' / '+required.length+' passed; '+deferred+' owner-deferred; '+(required.length-passed-deferred)+' unresolved. These include individual and summary checks; only the server authorizes sales.');
    for(const g of gates){
      const status=['passed','blocked','failed','pending','optional','deferred'].includes(g.status)?g.status:'blocked';
      const card=document.createElement('details');card.className='safe-fix-result';card.dataset.state=status==='passed'?'passed':status==='optional'?'skipped':status==='deferred'?'checked':'blocked';
      const summary=document.createElement('summary');summary.textContent=g.label+' — '+status.toUpperCase();
      const detail=document.createElement('p');detail.textContent=g.detail;card.append(summary,detail);
      if(['/admin/launch','/admin/rehearsal','/admin','/admin/passport-identity','/admin/email','/check-in','/bar'].includes(g.href)){const link=document.createElement('a');link.href=g.href+'?eventId='+AUREVA;link.textContent='Open resolution';card.append(link);}
      gatesOutput.append(card);
    }
    if(!gates.length)row(gatesOutput,'Gate data','blocked','Detailed gate evidence unavailable.');
    const r=d.report,c=r.counts||{},i=r.inventory||{};
    row(reportOutput,'Historical reconciliation',r.auditReady?'passed':'blocked',String(c.tickets??'unknown')+' ticket records · '+String(c.payments??'unknown')+' payments · '+String(c.invitations??'unknown')+' invitations · '+String(c.applications??'unknown')+' applications.');
    row(reportOutput,'Neon inventory',i.ready?'passed':'blocked',String(i.issued??'unknown')+' issued / '+String(i.capacity??'unknown')+' · '+String(i.held??'unknown')+' held · '+String(i.remaining??'unknown')+' remaining.');
    row(reportOutput,'Live Stripe',r.orderVerified?'passed':'blocked',String(c.liveStripeSessions??'unknown')+' live sessions for AUREVA · controlled $155 order '+(r.orderVerified?'verified':'not verified')+'.');
    if(deferralPanel&&deferralOutput){const f=r.deferral;deferralPanel.hidden=!f;deferralOutput.replaceChildren();if(f){row(deferralOutput,'Purchase deferral',f.approved?'checked':f.eligible?'checked':'blocked',f.approved?'Owner-approved until '+f.expiresAt+' · ID '+f.id+' · payment is not verified.':f.eligible?'Eligible for a recorded owner decision. No current approval.':'Not eligible on this report. Review the release and cross-system findings.');if(f.watch)row(deferralOutput,'First customer order',f.watch.status==='verified'?'passed':f.watch.status==='blocked'?'blocked':'checked',f.watch.status+' · '+(f.watch.code||f.watch.checkedAt));}}
    if(exceptionPanel&&exceptionOutput){
      const x=d.salesException;exceptionPanel.hidden=!x||(!x.gateIds?.length&&!x.approved);exceptionOutput.replaceChildren();
      if(x){row(exceptionOutput,'Sales-only exception',x.approved?'checked':x.eligible?'checked':'blocked',x.approved?'Owner-approved for sales only · ID '+x.id+' · expires '+x.expiresAt:x.eligible?'Eligible for owner approval; event admission remains uncertified.':'Not currently eligible; finish every non-deferrable gate first.');
      if(x.gateIds?.length)row(exceptionOutput,'Pending operational evidence','blocked',x.gateIds.join(' · ')+' — NOT PASSED.');}
    }
    row(reportOutput,'Sandbox admissions' ,c.activeSandboxAdmissions===0?'passed':'blocked',String(c.activeSandboxAdmissions??'unknown')+' active · '+String(c.completedReconciliations??0)+' reconciled.');
    if(r.sandboxTickets?.length===1&&!input.value){input.value=r.sandboxTickets[0];resetPlan();}
    if(r.sandboxTickets?.length)row(reportOutput,'Sandbox ticket IDs','checked',r.sandboxTickets.join(', '));
    if(r.controlledOrder)row(reportOutput,'Controlled order',r.operationalEvidence?'passed':'blocked',r.controlledOrder.ticketId+' · live payment verified · gate '+(r.controlledOrder.checkedIn?'verified':'not verified')+' · credits '+String(r.controlledOrder.creditsRedeemed??'unknown')+' redeemed.');
    row(reportOutput,'Exact production release',d.release?.ready?'passed':'blocked',d.release?.sha||d.release?.reason||'Release SHA unavailable.');
    for(const check of [...(d.release?.workflows||[]),...(d.release?.releaseJobs||[]),...(d.release?.hosted||[])])if(!check.ok)row(reportOutput,check.name,'blocked','Missing or not certified.');
    for(const f of r.findings||[])row(reportOutput,'Evidence finding',f.code==='CONTROLLED_LIVE_ORDER_NOT_VERIFIED'&&r.deferral?.approved&&r.deferral?.eligible?'checked':'blocked',f.code+(f.ticketId?' · '+f.ticketId:''));
    if(r.findingCount>(r.findings||[]).length)row(reportOutput,'Additional findings','blocked',String(r.findingCount-r.findings.length)+' further findings require review.');
    for(const reason of d.reasons||[])row(reportOutput,'Launch gate','blocked',reason);
    row(reportOutput,'First Light decision',d.salesOpen?'passed':d.canOpen?'passed':'blocked',d.salesOpen?(d.salesException?.approved?'SALES ONLY — authorized and currently open. Event admission is NOT certified.':'Sales authorized and currently open.'):d.canOpen?(d.salesException?.approved?'Sales-only approval recorded. Explicit sales authorization is required; event admission is NOT certified.':'All mandatory gates satisfied under the current policy. Explicit authorization is required.'):'Sales closed. Resolve the remaining gates.');
    row(reportOutput,'Evidence time','checked',r.generatedAt);
    if(d.certificate)row(reportOutput,'Archived certificate','passed',d.certificate.id+' · SHA-256 '+d.certificate.digest);
    clearTimeout(reportTimer);reportTimer=setTimeout(()=>{resetReport();controls();row(reportOutput,'Report expired','skipped','Run a fresh report before opening sales. Emergency close remains available.');},300000);
    controls();
  }
  async function refreshReport(){resetReport();await operation(reportOutput,async()=>renderReport(await request({},{action:'record_commissioning_report'})));}
  run.addEventListener('click',refreshReport);
  defer?.addEventListener('click',async()=>{
    if(!eligible()||report?.report?.deferral?.eligible!==true||report.report.deferral.approved)return;
    const confirmation='DEFER AUREVA LIVE ORDER';
    if(prompt('Record that the dedicated paid rehearsal is deferred, not passed. Exact release and non-deferrable gates remain mandatory. No manual item is passed by purchase deferral. First real paid order monitoring may hold further sales. No sale or payment is created. Type exactly: '+confirmation)!==confirmation)return;
    resetReport();await operation(reportOutput,async()=>renderReport(await request({},{action:'approve_purchase_deferral',confirmation})));
  });
  exceptionButton?.addEventListener('click',async()=>{
    if(!eligible()||report?.salesException?.eligible!==true||report.salesException.approved)return;
    const confirmation='AUTHORIZE AUREVA SALES ONLY';
    if(prompt('Authorize only ticket sales for the listed pending rehearsal items. No event admission, legal or safety certification is granted. Approval expires and changes close sales. Type exactly: '+confirmation)!==confirmation)return;
    resetReport();await operation(reportOutput,async()=>renderReport(await request({},{action:'approve_sales_exception',confirmation})));
  });
  refreshGates.addEventListener('click',async()=>{resetReport();await operation(reportOutput,async()=>renderReport(await request({commissioningReport:'1'})));});
  download.addEventListener('click',()=>{
    if(!report||!eligible())return;
    const file=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(file),a=document.createElement('a');
    a.href=url;a.download='aureva-commissioning-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  input.addEventListener('input',()=>{resetPlan();planOutput.replaceChildren();controls();});
  inspect.addEventListener('click',async()=>{
    resetPlan();
    const ticketId=input.value.trim();
    if(!/^WLD-AUR-TKT-[A-F0-9]{16}$/.test(ticketId)){planOutput.replaceChildren();row(planOutput,'Ticket ID','blocked','Enter the exact AUREVA ticket ID.');return;}
    await operation(planOutput,async()=>{
      const d=await request({sandboxPlan:ticketId});
      if(d.plan?.ticketId!==ticketId||typeof d.plan.eligible!=='boolean')throw Error('Invalid reconciliation plan.');
      plan=d.plan;planOutput.replaceChildren();
      row(planOutput,'Sandbox reconciliation',plan.eligible?'passed':'blocked',plan.alreadyCompleted?'Already completed.':plan.requiresResume?'An existing journal will be resumed.':plan.eligible?'Eligible after explicit confirmation.':'Manual review required.');
      row(planOutput,'Evidence','checked',plan.paymentMode+' · ticket '+plan.ticketStatus+' · Neon '+plan.reservationStatus+' · '+plan.entitlementCount+' associated add-ons.');
      for(const reason of plan.reasons||[])row(planOutput,'Precondition','blocked',reason);
      const used=plan.usedRehearsal;
      if(used){row(planOutput,'Used rehearsal evidence',used.archived?'checked':used.eligible?'checked':'blocked',used.archived?'Classification archived; seat retained.':used.eligible?'Eligible for archive-only classification; '+String(used.creditsRedeemed)+' redeemed credits.':'Separate review required.');for(const reason of used.reasons||[])row(planOutput,'Used rehearsal precondition','blocked',reason);}
      if(plan.retirement){
        row(planOutput,'Used practice retirement',plan.retirement.eligible?'checked':'blocked',plan.retirement.eligible?String(plan.retirement.paymentCount)+' linked sandbox payment records · historical usage preserved · '+(plan.retirement.requiresResume?'resume prepared retirement':'eligible after owner confirmation'):'Retirement requires exact sandbox evidence.');
        for(const reason of plan.retirement.reasons||[])row(planOutput,'Retirement precondition','blocked',reason);
      }
      clearTimeout(planTimer);planTimer=setTimeout(()=>{resetPlan();controls();row(planOutput,'Inspection expired','skipped','Inspect the ticket again.');},300000);
    });
  });
  reconcile.addEventListener('click',async()=>{
    if(!(plan?.eligible||plan?.retirement?.eligible)||!eligible()||plan.ticketId!==input.value.trim())return;
    const current=plan,usedRetirement=current.eligible!==true&&current.retirement.eligible===true,confirmation=(usedRetirement?'RETIRE USED SANDBOX ':'VOID SANDBOX ADMISSION ')+current.ticketId;
    if(prompt((usedRetirement?'Confirm this exact ticket was a practice run, all staff scanning and bar activity for it has stopped, and its sandbox records and remaining benefits may be retired. No real payment or refund will be made. ':'Confirm staff are not scanning or using this sandbox admission. This preserves historical records and sends no refund. ')+'Type exactly: '+confirmation)!==confirmation)return;
    resetPlan();resetReport();
    await operation(planOutput,async()=>{
      const d=await request({},{action:usedRetirement?'retire_used_sandbox':'reconcile_sandbox',ticketId:current.ticketId,fingerprint:usedRetirement?current.retirement.fingerprint:current.fingerprint,confirmation});
      if(d.ok!==true||d.seatReleased!==true)throw Error('Seat release not verified.');
      planOutput.replaceChildren();row(planOutput,'Sandbox admission','passed','Reconciled; exact seat released. Historical records retained. Run a fresh commissioning report.');
    });
    q('commandRefresh')?.click();
  });
  classify.addEventListener('click',async()=>{
    if(!eligible()||!plan?.usedRehearsal?.eligible||plan.usedRehearsal.archived||plan.ticketId!==input.value.trim())return;
    const current=plan,confirmation='CLASSIFY USED REHEARSAL '+current.ticketId;
    if(prompt('Archive used sandbox evidence only. No seat release, payment change or launch approval. Type exactly: '+confirmation)!==confirmation)return;
    resetPlan();resetReport();
    await operation(planOutput,async()=>{
      const d=await request({},{action:'classify_used_rehearsal',ticketId:current.ticketId,fingerprint:current.fingerprint,confirmation});
      if(d.ok!==true||d.classified!==true||d.seatRetained!==true||d.releaseAuthorized!==false)throw Error('Historical classification not verified.');
      planOutput.replaceChildren();row(planOutput,'Historical rehearsal','checked','Evidence archived; seat retained. Separate clearance required.');
    });
    q('commandRefresh')?.click();
  });
  open.addEventListener('click',async()=>{
    if(report?.canOpen!==true||!eligible())return;
    const confirmation='OPEN AUREVA FIRST LIGHT';
    if(prompt('Authorize eligible invited guests to purchase First Light admission. The server will recheck every mandatory gate. Type exactly: '+confirmation)!==confirmation)return;
    resetReport();
    await operation(launchOutput,async()=>{
      const d=await request({},{action:'open_first_light',confirmation});
      if(d.ok!==true||d.authorization?.open!==true)throw Error('Open authorization not verified.');
      launchOutput.replaceChildren();row(launchOutput,'First Light authorization','passed','Authorized exact build '+d.authorization.buildSha+'. Recheck current sales state.');
      const finalLink=document.createElement('a');finalLink.href='/admin/launch-history?format=final';finalLink.textContent='Download final launch certification report (JSON)';launchOutput.append(finalLink);
      // A failed report export must never be represented as a failed or closed
      // sales authorization. Both outcomes are independently verified.
      try{
        const response=await fetch(finalLink.href,{credentials:'same-origin',cache:'no-store'});
        const finalReport=await response.json();
        if(!response.ok||finalReport.status!=='SALES_OPEN_VERIFIED'||finalReport.buildSha!==d.authorization.buildSha||!/^[a-f0-9]{64}$/.test(finalReport.reportDigest||''))throw Error('Final report not verified.');
        row(launchOutput,'Final launch certification report','passed','Certificate '+finalReport.certificateId+' · SHA-256 '+finalReport.reportDigest);
      }catch{row(launchOutput,'Final launch certification report','blocked','Authorization succeeded; final report export not verified. Recheck the link in Launch History.');}

    });
    q('commandRefresh')?.click();await refreshReport();
  });
  close.addEventListener('click',async()=>{
    const confirmation='CLOSE AUREVA SALES';
    if(!eligible()||prompt('Close invited-guest ticket sales. Existing paid tickets are preserved. Type exactly: '+confirmation)!==confirmation)return;
    resetReport();
    await operation(launchOutput,async()=>{
      const d=await request({},{action:'close_first_light',confirmation});
      if(d.ok!==true||d.authorization?.open!==false)throw Error('Close authorization not verified.');
      launchOutput.replaceChildren();row(launchOutput,'Sales authorization','passed','Closed. Existing paid admissions preserved.');
    });
    q('commandRefresh')?.click();
  });
  select?.addEventListener('change',()=>{resetReport();resetPlan();input.value='';reportOutput.replaceChildren();planOutput.replaceChildren();launchOutput.replaceChildren();controls();});
  if(select)new MutationObserver(controls).observe(select,{childList:true});
  controls();
})();
