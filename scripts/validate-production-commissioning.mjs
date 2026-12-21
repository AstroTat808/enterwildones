import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {optionalRehearsal,legalSafetyRehearsals,summarizeRehearsal,commissioningPlan,commissioningOrderEvidence} from '../netlify/functions/_launch-commissioning.mjs';
assert.equal(optionalRehearsal('wallet-install'),true);
assert.equal(optionalRehearsal('google-wallet-install'),true);
assert.equal(optionalRehearsal('waiver-qr'),false);
const required=['waiver-qr','passport-login','gate-scan','bartender-redemption','refund','waiver-archive-restore'].map(id=>({id,status:'passed'}));
const optional=[{id:'wallet-install',status:'failed'},{id:'google-wallet-install',status:'pending'}];
assert.equal(summarizeRehearsal([...required,...optional]).ready,true);
assert.equal(summarizeRehearsal([...required,{id:'failed-payment',status:'pending'},...optional]).ready,false);
assert.equal(summarizeRehearsal([{id:'wallet-install',status:'passed'}]).ready,false);
// Only AUREVA may omit internal insurance verification; failed or missing
// insurance evidence must never be represented as a passed required check.
const externalEvent='aureva-2026',otherEvent='nocturne-2026';
assert.equal(optionalRehearsal('insurance-confirmed',externalEvent),true);
assert.equal(optionalRehearsal('insurance-confirmed',otherEvent),false);
assert.equal(optionalRehearsal('insurance-confirmed'),false);
const legalIds=['waiver-legal-approval','site-safety-inspection','safety-briefing','late-stay-verify','waiver-archive-restore'];
assert.deepEqual(legalSafetyRehearsals(externalEvent),legalIds);
assert.ok(legalSafetyRehearsals(otherEvent).includes('insurance-confirmed'));
const remaining=Array.from(new Set([...required.map(x=>x.id),...legalIds])).map(id=>({id,status:'passed'}));
for(const status of ['pending','failed','passed']){
  const insurance={id:'insurance-confirmed',status};
  const result=summarizeRehearsal([...remaining,insurance,...optional],externalEvent);
  assert.equal(result.ready,true);
  assert.equal(result.required,remaining.length);
  assert.equal(result.optional,3);
  assert.equal(result.passed,remaining.length);
  assert.equal(summarizeRehearsal([...remaining,insurance,...optional],otherEvent).ready,status==='passed');
  assert.equal(insurance.status,status);
}
for(const id of remaining.map(x=>x.id)){
  for(const status of ['pending','failed']){
    assert.equal(summarizeRehearsal([...remaining.map(x=>x.id===id?{...x,status}:x),{id:'insurance-confirmed',status:'pending'}],externalEvent).ready,false,id);
  }
}
const event={eventId:'aureva-2026',ticketSalesOpen:false};
const pricing={ticketPriceCents:5500,ticketOffer:{name:'First Light'},drinkPackagePriceCents:7500,lateStayPriceCents:2500,drinkPackageCredits:6,lateStayDepartureTime:'10:00 AM'};
assert.equal(commissioningPlan(event,pricing,{ready:true},1).checkoutReady,true);
assert.equal(commissioningPlan(event,{...pricing,ticketOffer:{...pricing.ticketOffer,name:'FIRST LIGHT RELEASE'}},{ready:true},1).checkoutReady,true);
assert.equal(commissioningPlan(event,{...pricing,ticketOffer:{...pricing.ticketOffer,name:'FULL RADIANCE RELEASE'}},{ready:true},1).checkoutReady,false);
for(const plan of [commissioningPlan({...event,ticketSalesOpen:true},pricing,{ready:true},1),commissioningPlan(event,{...pricing,ticketPriceCents:7000},{ready:true},1),commissioningPlan(event,pricing,{ready:false},1),commissioningPlan(event,pricing,{ready:true},0)])assert.equal(plan.checkoutReady,false);
const ticket={eventId:event.eventId,ticketId:'WLD-AUR-TKT-1234567890ABCDEF',userId:'qa-user',invitationId:'qa-invite',applicationId:'qa-app',paymentId:'cs_test_qa',ticketSource:'stripe',ticketTierName:'First Light',ticketPriceCents:5500,status:'checked_in',checkedInAt:'2027-01-23T19:00:00-10:00'};
const identity={eventId:ticket.eventId,ticketId:ticket.ticketId,userId:ticket.userId};
const invitation={eventId:ticket.eventId,userId:ticket.userId,invitationId:ticket.invitationId,applicationId:ticket.applicationId,status:'fulfilled',purchaseCount:1};
const payment={...identity,paymentId:ticket.paymentId,invitationId:ticket.invitationId,applicationId:ticket.applicationId,status:'paid',paymentStatus:'paid',admissionPriceCents:5500,amountTotal:15500,currency:'usd',selectedAddons:[{addonType:'drink_package',priceCents:7500,credits:6},{addonType:'late_stay',priceCents:2500,departureTime:'10:00 AM'}]};
const drink={...identity,paymentId:ticket.paymentId,purchaseSource:'admission_bundle',status:'active',priceCents:7500,creditsPurchased:6};
const late={...identity,paymentId:ticket.paymentId,purchaseSource:'admission_bundle',status:'active',priceCents:2500,departureTime:'10:00 AM'};
const ledger={...identity,creditsPurchased:6,creditsRedeemed:6,creditsRemaining:0,wristbandCode:'QA',wristbandActivatedAt:'2027-01-23T19:00:00-10:00'};
const waiver={baseSigned:true,lateRequired:true,lateSigned:true,ready:true};
const input={ticket,payment,invitation,drink,late,ledger,waiver};
const result=commissioningOrderEvidence(input);
assert.ok(result.exactOrder&&result.paidRecorded&&result.drinkActive&&result.lateActive&&result.admissionEligible&&result.checkedIn&&result.wristbandActivated);
assert.equal(result.creditsRemaining,0);
assert.equal(commissioningOrderEvidence({...input,ticket:{...ticket,ticketTierName:'FIRST LIGHT RELEASE'}}).exactOrder,true);
assert.equal(commissioningOrderEvidence({...input,ticket:{...ticket,ticketTierName:'FULL RADIANCE RELEASE'}}).exactOrder,false);
assert.equal(commissioningOrderEvidence({...input,payment:{...payment,amountTotal:17000}}).exactOrder,false);
assert.equal(commissioningOrderEvidence({...input,waiver:{...waiver,ready:false,lateSigned:false}}).admissionEligible,false);
assert.equal(commissioningOrderEvidence({...input,ticket:{...ticket,status:'refunded'}}).paidRecorded,false);
assert.equal(commissioningOrderEvidence({...input,ledger:{...ledger,userId:'other'}}).ledgerVerified,false);
assert.equal(commissioningOrderEvidence({...input,drink:{...drink,paymentId:'other'}}).drinkActive,false);
const src=await readFile(new URL('../netlify/functions/admin-readiness.mjs',import.meta.url),'utf8');
for(const invariant of ["!publishedProduction","commissioningCheckoutAllowed(event,null,app.email)","body.confirmation!=='VERIFY STORAGE'","await runArchiveDrill()","summarizeRehearsal(items,eventId)","legalSafetyRehearsals(runbook.eventId)","optional:optionalRehearsal(id,eventId)","commissionAdmissionInventory","waiverGate(ticket)"])assert.ok(src.includes(invariant),invariant);
assert.ok(!src.includes("launchBlockers.push('Apple Wallet signing')"));
assert.ok(!src.includes("['wallet-install', 'Apple Wallet device install']"));
console.log('Production commissioning policy: optional Wallets, AUREVA external insurance, exact $155 plan, allowlist, verified evidence, no payment or sales mutation.');

const client=await readFile(new URL('../site/assets/js/admin-command.js',import.meta.url),'utf8');
for(const match of src.matchAll(/\['([a-z-]+)',\s*'[^']+',\s*'[^']+'\]/g)){const id=match[1];if(src.slice(0,src.indexOf('async function records')).includes(match[0]))assert.ok(client.includes("'"+id+"':["), 'Missing remediation: '+id);}
for(const invariant of ["function makeDiagnostic","function diagnosticPanel","document.createElement('details')","query:{audit:'1'}","verifyCommissioningArchive","No result is marked passed automatically.","latestData=data","await load();setStatus('Rehearsal item saved"])assert.ok(client.includes(invariant),invariant);
console.log('Readiness diagnostics: manual item coverage, protected actions and refreshed certification state.');

const launchHtml=await readFile(new URL('../site/admin-launch.html',import.meta.url),'utf8');
assert.match(launchHtml, /id="fixAllSafeIssues" type="button" disabled/);
assert.match(launchHtml, /id="safeFixResults"[^>]+aria-live="polite"/);
const bulk=client.slice(client.indexOf('async function fixAllSafeIssues('),client.indexOf('function showEvidence('));
for(const required of ["safeFixRunning","location.origin!=='https://enterwildones.com'","if(!confirm(","query:{audit:'1'}","if(d.archive.healthy)","action:'verify_archive',confirmation:'VERIFY STORAGE'","query:{commissioningTicket:ticketId}","initial.event?.eventId!==eventId","d.event?.eventId!==eventId","Manual rehearsal approval is unchanged","finally{","await load()"])assert.ok(bulk.includes(required),required);
for(const prohibited of ["action:'commission_inventory'","action:'set_rehearsal'","action:'refund'","ticketSalesOpen=true","/api/create-checkout"])assert.ok(!bulk.includes(prohibited),'Forbidden bulk action: '+prohibited);
assert.equal((bulk.match(/method:'POST'/g)||[]).length,1,'Only protected synthetic archive recovery may write');
console.log('Safe bulk remediation: production only, explicit consent, event scoping, skip healthy archive, no payment/admission/manual approval mutation.');

import {AUREVA,REQUIRED_WORKFLOWS,REQUIRED_RELEASE_JOBS,HOSTED_JOBS,releaseResult,exactCommercialTerms,launchGateReasons,sandboxEligibility} from '../netlify/functions/_commissioning-policy.mjs';
const releaseSha='a'.repeat(40);
const runs=REQUIRED_WORKFLOWS.map((name,i)=>({name,id:i+1,run_number:i+1,head_sha:releaseSha,event:'push',head_branch:'main',status:'completed',conclusion:'success'}));
const jobs=REQUIRED_RELEASE_JOBS.map((name,i)=>({name,id:i+1,status:'completed',conclusion:'success'}));
const checks=HOSTED_JOBS.map((name,i)=>({name,id:i+1,app:{slug:'github-actions'},head_sha:releaseSha,status:'completed',conclusion:'success'}));
const cert=releaseResult({sha:releaseSha,runs,jobs,checks});
assert.equal(cert.ready,true);
assert.equal(releaseResult({sha:releaseSha,runs:runs.slice(1),jobs,checks}).ready,false);
assert.equal(releaseResult({sha:releaseSha,runs,jobs:jobs.map((j,i)=>i?j:{...j,conclusion:'skipped'}),checks}).ready,false);
assert.equal(releaseResult({sha:releaseSha,runs,jobs,checks:checks.map((j,i)=>i?j:{...j,conclusion:'failure'})}).ready,false);
assert.equal(releaseResult({sha:'b'.repeat(40),runs,jobs,checks}).ready,false);
assert.equal(releaseResult({sha:releaseSha,runs:[...runs,{...runs[0],id:999,run_number:999,status:'queued',conclusion:null}],jobs,checks}).ready,false);
const salesTerms={ready:true,approved:true,ticketScheduleComplete:true,ticketPhases:[{priceCents:5500},{priceCents:6500},{priceCents:7500}],ticketOffer:{name:'FIRST LIGHT RELEASE',priceCents:5500},drinkPackagePriceCents:7500,drinkPackageCredits:6,lateStayPriceCents:2500,lateStayDepartureTime:'10:00 AM'};
const approvedInventory={ready:true,capacity:200};
assert.equal(exactCommercialTerms(salesTerms,approvedInventory),true);
assert.equal(exactCommercialTerms({...salesTerms,ticketPhases:[{priceCents:5500},{priceCents:7000}]},approvedInventory),false);
assert.equal(exactCommercialTerms(salesTerms,{...approvedInventory,capacity:201}),false);
const launchInput={event:{eventId:AUREVA,startsAt:'2027-01-23T19:00:00-10:00',ticketSalesOpen:false},now:Date.parse('2026-12-09T00:00:00Z'),ready:{launchReady:true,rehearsalReady:true,archive:{healthy:true},config:{stripeMode:'live'},pricing:salesTerms,inventory:approvedInventory},report:{ready:true,orderVerified:true,operationalEvidence:true},release:cert};
assert.deepEqual(launchGateReasons(launchInput),[]);
assert.ok(launchGateReasons({...launchInput,report:{ready:false,orderVerified:true}}).length);
assert.ok(launchGateReasons({...launchInput,ready:{...launchInput.ready,archive:{healthy:false}}}).length);
assert.ok(launchGateReasons({...launchInput,release:{ready:false}}).length);
assert.ok(launchGateReasons({...launchInput,event:{...launchInput.event,ticketSalesOpen:true}}).length);
const sid='cs_test_fixture',tid='WLD-AUR-TKT-1234567890ABCDEF',uid='usr_fixture',iid='inv_fixture',aid='app_fixture';
const sandboxIdentity={eventId:AUREVA,userId:uid,applicationId:aid};
const sandboxFixture={
  ticket:{...sandboxIdentity,ticketId:tid,invitationId:iid,paymentId:sid,ticketSource:'stripe',status:'paid'},
  payment:{...sandboxIdentity,ticketId:tid,invitationId:iid,paymentId:sid,status:'paid',purchaseType:'admission'},
  invite:{...sandboxIdentity,invitationId:iid,status:'fulfilled',purchaseCount:1},app:{...sandboxIdentity},
  user:{userId:uid,status:'active'},reservation:{invitation_id:iid,user_id:uid,session_id:sid,status:'issued'},
  entitlements:[{...sandboxIdentity,ticketId:tid,paymentId:sid,addonType:'drink_package',status:'active'}]
};
assert.equal(sandboxEligibility(sandboxFixture).eligible,true);
for(const bad of [
  {...sandboxFixture,ticket:{...sandboxFixture.ticket,paymentId:'cs_live_fixture'}},
  {...sandboxFixture,ticket:{...sandboxFixture.ticket,status:'checked_in'}},
  {...sandboxFixture,ledger:{creditsRedeemed:1}},
  {...sandboxFixture,liveSessions:[{id:'cs_live_other'}]},
  {...sandboxFixture,reservation:{...sandboxFixture.reservation,user_id:'other'}},
  {...sandboxFixture,payment:{...sandboxFixture.payment,livemode:true}},
  {...sandboxFixture,checkins:[{ticketId:tid}]},
  {...sandboxFixture,entitlements:[{...sandboxFixture.entitlements[0],paymentId:'different'}]}
])assert.equal(sandboxEligibility(bad).eligible,false);
const marker='fixture-journal';
const resumed={...sandboxFixture,journal:{status:'prepared',reconciliationId:marker,ticketId:tid,paymentId:sid,invitationId:iid,userId:uid},ticket:{...sandboxFixture.ticket,status:'void',sandboxReconciliationId:marker},payment:{...sandboxFixture.payment,status:'void',sandboxReconciliationId:marker},invite:{...sandboxFixture.invite,status:'revoked',sandboxReconciliationId:marker},entitlements:[{...sandboxFixture.entitlements[0],status:'void',sandboxReconciliationId:marker}],reservation:{...sandboxFixture.reservation,status:'released'}};
assert.equal(sandboxEligibility(resumed).eligible,true);
assert.equal(sandboxEligibility({...resumed,journal:{...resumed.journal,reconciliationId:'other'}}).eligible,false);
const protectedClient=await readFile(new URL('../site/assets/js/admin-commissioning.js',import.meta.url),'utf8');
const protectedServer=await readFile(new URL('../netlify/functions/admin-readiness.mjs',import.meta.url),'utf8');
const protectedRecon=await readFile(new URL('../netlify/functions/_commissioning-control.mjs',import.meta.url),'utf8');
const protectedSales=await readFile(new URL('../netlify/functions/_sales-control.mjs',import.meta.url),'utf8');
for(const boundary of ["confirm", "fingerprint", "report?.canOpen===true","OPEN AUREVA FIRST LIGHT","CLOSE AUREVA SALES"])assert.ok(protectedClient.includes(boundary),boundary);
for(const boundary of ["!browserAdmin","req.headers.get('origin')!==url.origin","launchGateReasons({event,ready,report,release,runbook,salesException:approved?exception:null})","if(!state.canOpen)","persistSalesAuthorization"])assert.ok(protectedServer.includes(boundary),boundary);
for(const boundary of ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY","onlyIfMatch:s.etag","onlyIfNew:true","SANDBOX_RECONCILIATION_INCOMPLETE","await releaseAdmission","await inspect(event,ticketId)","stripeGet('refunds/","historicalBlobKeys"])assert.ok(protectedRecon.includes(boundary),boundary);
assert.ok(!protectedRecon.includes('stripePost('));
assert.ok(!protectedRecon.includes('.delete('));
for(const boundary of ["state.buildSha===PUBLISHED_BUILD_SHA","archive.healthy===true","rehearsal.updatedAt===state.rehearsalUpdatedAt","onlyIfMatch:before.etag"])assert.ok(protectedSales.includes(boundary),boundary);
console.log('Protected sandbox reconciliation, exact release and production launch gates: policy and source boundary tests passed.');

import {operationFirstLightGates} from '../netlify/functions/_commissioning-policy.mjs';
const gateRows=operationFirstLightGates({event:launchInput.event,ready:launchInput.ready,runbook:{ready:false,items:[{id:'gate-scan',label:'Physical gate',status:'pending',detail:'Scan'},{id:'wallet-install',label:'Wallet',status:'pending',optional:true,detail:'Optional'}]},report:{ready:false,orderVerified:false,counts:{activeSandboxAdmissions:1}},release:{ready:false},archive:{healthy:false}});
assert.equal(gateRows.find(g=>g.id==='manual-gate-scan').status,'pending');
assert.equal(gateRows.find(g=>g.id==='manual-wallet-install').required,false);
assert.equal(gateRows.find(g=>g.id==='historical').status,'blocked');
assert.equal(gateRows.find(g=>g.id==='order').status,'blocked');
assert.ok(protectedClient.includes("commissioningReport:'1'"));
for(const eventId of [externalEvent,otherEvent]){
  const items=[...remaining,{id:'insurance-confirmed',status:'failed'},...optional].map(item=>({...item,label:item.id,detail:item.id,optional:optionalRehearsal(item.id,eventId)}));
  const runbook={items,...summarizeRehearsal(items,eventId)};
  const gates=operationFirstLightGates({event:{...launchInput.event,eventId},ready:launchInput.ready,runbook,report:{},release:{},archive:{}});
  const insurance=gates.find(g=>g.id==='manual-insurance-confirmed');
  assert.equal(insurance.required,eventId!==externalEvent);
  assert.equal(insurance.status,eventId===externalEvent?'optional':'failed');
  assert.equal(gates.find(g=>g.id==='rehearsal').status,eventId===externalEvent?'passed':'blocked');
}
console.log('Server-derived Operation First Light gates: optional Wallets and AUREVA-only external insurance.');

import {usedRehearsalEligibility} from '../netlify/functions/_commissioning-policy.mjs';
const usedFixture={...sandboxFixture,identityVerified:true,allowlisted:true,inventory:{commissioned:true,capacity:200,held:0},reservation:{...sandboxFixture.reservation,event_id:AUREVA},ticket:{...sandboxFixture.ticket,status:'checked_in'},entitlements:[{...sandboxFixture.entitlements[0],creditsPurchased:6}],ledger:{eventId:AUREVA,ticketId:tid,userId:uid,creditsPurchased:6,creditsRedeemed:6,creditsRemaining:0,wristbandCode:'fixture',wristbandActivatedAt:'2026-12-08T00:00:00Z'},checkins:[{eventId:AUREVA,ticketId:tid,userId:uid}]};
assert.equal(usedRehearsalEligibility(usedFixture).eligible,true);
assert.equal(sandboxEligibility(usedFixture).eligible,false);
for(const bad of [{...usedFixture,allowlisted:false},{...usedFixture,identityVerified:false},{...usedFixture,liveSessions:[{id:'cs_live_fixture'}]},{...usedFixture,ledger:{...usedFixture.ledger,creditsRemaining:1}},{...usedFixture,reservation:{...usedFixture.reservation,status:'released'}},{...usedFixture,payment:{...usedFixture.payment,livemode:true}},{...usedFixture,inventory:{...usedFixture.inventory,held:1}}])assert.equal(usedRehearsalEligibility(bad).eligible,false);
const usedSource=protectedRecon.slice(protectedRecon.indexOf('export async function classifyUsedRehearsal('));
for(const required of ['archiveEvidence(scope,evidence)','verifyEvidence(scope,receipt.digest)','onlyIfNew:true','seatRetained:true','releaseAuthorized:false'])assert.ok(usedSource.includes(required),required);
for(const prohibited of ['releaseAdmission(', 'transition(', 'stripePost(','.delete('])assert.ok(!usedSource.includes(prohibited),prohibited);
assert.ok(protectedServer.includes("CLASSIFY USED REHEARSAL "));
console.log('Used rehearsal classification: archive-only, exact identity, preserve used seat, fail closed.');

// Preserve visible labels and provide explicit accessible names, including inside closed diagnostic details.
for(const label of ["recheck.setAttribute('aria-label',`Recheck status: ${label}`)","run.setAttribute('aria-label',`Run read-only audit: ${label}`)","run.setAttribute('aria-label',`Verify archive recovery: ${label}`)","save.setAttribute('aria-label',`Save: ${item.label}`)"])assert.ok(client.includes(label),'Accessible diagnostic name missing: '+label);
console.log('Diagnostic and rehearsal buttons: explicit context-specific accessible names verified.');

// Regression for the published build with 123 check runs. All pages must be
// read, and a failed second page must never grant release authorization.
import {completeGithubListing,completeCommissioningSources,incompleteCommissioningReport,CommissioningSourceError} from '../netlify/functions/_commissioning-evidence.mjs';
const manyChecks=[...Array.from({length:104},(_,i)=>({name:'unrelated '+i,id:10000+i})),...checks];
assert.equal(manyChecks.length,123);
const seenPages=[];
const listChecks=async path=>{const p=Number(new URL('https://fixture.invalid/'+path).searchParams.get('page'));seenPages.push(p);return {total_count:manyChecks.length,check_runs:manyChecks.slice((p-1)*100,p*100)};};
const paged=await completeGithubListing(listChecks,'commits/'+releaseSha+'/check-runs?filter=latest','check_runs');
assert.deepEqual(seenPages,[1,2]);assert.equal(paged.length,123);
assert.equal(releaseResult({sha:releaseSha,runs,jobs,checks:paged}).ready,true);
for(const transform of [r=>({...r,check_runs:r.check_runs.slice(1)}),r=>({...r,total_count:r.total_count+1}),r=>({...r,check_runs:[manyChecks[0],...r.check_runs.slice(1)]})]){
 await assert.rejects(completeGithubListing(async path=>{const r=await listChecks(path);return path.endsWith('page=2')?transform(r):r;},'commits/'+releaseSha+'/check-runs?filter=latest','check_runs'));
}
await assert.rejects(completeGithubListing(async()=>({total_count:1001,check_runs:[]}),'checks','check_runs'));
await assert.rejects(completeGithubListing(async path=>{if(path.endsWith('page=2'))throw Error('network');return listChecks(path);},'checks','check_runs'));
const partialInventory={configured:true,initialized:true,commissioned:true,capacity:200,issued:1,held:0,remaining:199,ready:true};
const readers={tickets:async()=>[],payments:async()=>[],invitations:async()=>[],applications:async()=>[],entitlements:async()=>[],checkins:async()=>[],journals:async()=>[],neon:async()=>({inventory:partialInventory,reservations:[]}),stripe:async()=>[]};
assert.equal((await completeCommissioningSources(readers)).neon.inventory.ready,true);
let incomplete;
try{await completeCommissioningSources({...readers,stripe:async()=>{throw Error('private provider error');},payments:async()=>{throw Error('private record error');}});assert.fail('Missing sources accepted');}
catch(error){assert.ok(error instanceof CommissioningSourceError);incomplete=incompleteCommissioningReport(AUREVA,error);}
assert.deepEqual(incomplete.sourceFailures,['SOURCE_PAYMENTS_UNAVAILABLE','SOURCE_STRIPE_LIVE_SESSIONS_UNAVAILABLE']);
assert.equal(incomplete.inventory.capacity,200);assert.equal(incomplete.inventory.issued,1);assert.equal(incomplete.inventory.ready,false);assert.equal(incomplete.ready,false);assert.equal(incomplete.orderVerified,false);assert.equal(incomplete.auditReady,false);assert.ok(!JSON.stringify(incomplete).includes('private'));
assert.ok(launchGateReasons({...launchInput,report:incomplete}).length);
const blockedRows=operationFirstLightGates({event:launchInput.event,ready:{...launchInput.ready,config:{inventory:false}},runbook:{items:[]},report:incomplete,release:{ready:false,reason:'GitHub release evidence could not be verified.'}});
assert.match(blockedRows.find(g=>g.id==='config-inventory').detail,/SOURCE_STRIPE_LIVE_SESSIONS_UNAVAILABLE/);assert.equal(blockedRows.find(g=>g.id==='config-inventory').status,'blocked');
assert.match(blockedRows.find(g=>g.id==='release').detail,/GitHub release evidence/);
console.log('Complete exact-SHA pagination and fail-closed source diagnostics passed.');

import {usedSandboxRetirementPlan,USED_RETIREMENT_KIND} from '../netlify/functions/_used-sandbox-retirement.mjs';
const originalAdmission={...sandboxFixture.payment,amountTotal:100,currency:'usd'};
const oldDrinkPayment={...sandboxIdentity,ticketId:tid,paymentId:'cs_test_drink',purchaseType:'addon',addonType:'drink_package',amountTotal:100,credits:6,status:'paid'};
const oldLatePayment={...sandboxIdentity,ticketId:tid,paymentId:'cs_test_late',purchaseType:'addon',addonType:'late_stay',amountTotal:100,departureTime:'10:00 AM',status:'paid'};
const oldAttempt={...sandboxIdentity,paymentId:'cs_test_attempt',invitationId:iid,purchaseType:'admission',amountTotal:100,status:'checkout_created'};
const retiredFixture={...usedFixture,ticket:{...usedFixture.ticket,checkedInAt:'2026-09-12T19:00:00Z'},payment:originalAdmission,payments:[originalAdmission,oldDrinkPayment,oldLatePayment,oldAttempt],entitlements:[{...usedFixture.entitlements[0],paymentId:oldDrinkPayment.paymentId,priceCents:100},{...sandboxIdentity,ticketId:tid,paymentId:oldLatePayment.paymentId,addonType:'late_stay',status:'active',priceCents:100,departureTime:'10:00 AM'}],inventory:{...usedFixture.inventory,ready:true},aliases:[],allowlisted:false};
const retiredPlan=usedSandboxRetirementPlan(retiredFixture);
assert.equal(retiredPlan.eligible,true,JSON.stringify(retiredPlan.reasons));
assert.equal(retiredPlan.paymentCount,4);assert.equal(retiredPlan.targets.length,8);
assert.equal(retiredPlan.targets[0].record.ticketId,tid);
assert.equal(retiredPlan.targets[0].next,'void');
for(const bad of [{...retiredFixture,identityVerified:false},{...retiredFixture,liveSessions:[{id:'cs_live_fixture'}]},{...retiredFixture,otherTickets:[{status:'paid'}]},{...retiredFixture,payments:[...retiredFixture.payments,{...oldAttempt,paymentId:'cs_live_attempt'}]},{...retiredFixture,entitlements:retiredFixture.entitlements.map((e,i)=>i?e:{...e,priceCents:200})},{...retiredFixture,inventory:{...retiredFixture.inventory,held:1}},{...retiredFixture,ledger:{...retiredFixture.ledger,creditsRemaining:1}},{...retiredFixture,reservation:{...retiredFixture.reservation,status:'released'}}])assert.equal(usedSandboxRetirementPlan(bad).eligible,false);
const retirementJournal={kind:USED_RETIREMENT_KIND,status:'prepared',reconciliationId:'retirement-marker',ticketId:tid,paymentId:sid,invitationId:iid,userId:uid,evidence:retiredPlan.evidence};
const markRetired=(record,next)=>({...record,status:next,originalSandboxStatus:record.status,sandboxReconciliationId:retirementJournal.reconciliationId,sandboxReconciledAt:'2026-12-14T00:00:00Z',updatedAt:'2026-12-14T00:00:00Z',...(next==='revoked'?{revokedAt:'2026-12-14T00:00:00Z'}:{})});
const retiredPay=markRetired(originalAdmission,'void'),retiredState={...retiredFixture,journal:retirementJournal,ticket:markRetired(retiredFixture.ticket,'void'),invite:markRetired(retiredFixture.invite,'revoked'),payment:retiredPay,payments:[retiredPay,...retiredFixture.payments.slice(1).map(p=>markRetired(p,'void'))],entitlements:retiredFixture.entitlements.map(e=>markRetired(e,'void'))};
assert.equal(usedSandboxRetirementPlan({...retiredFixture,journal:retirementJournal}).eligible,true);
assert.equal(usedSandboxRetirementPlan(retiredState).allRetired,true);
assert.equal(usedSandboxRetirementPlan(retiredState).eligible,true,JSON.stringify(usedSandboxRetirementPlan(retiredState).reasons));
assert.equal(usedSandboxRetirementPlan({...retiredState,reservation:{...retiredState.reservation,status:'released'}}).eligible,true);
assert.equal(usedSandboxRetirementPlan({...retiredState,ledger:{...retiredState.ledger,updatedAt:'changed'}}).eligible,false);
assert.equal(usedSandboxRetirementPlan({...retiredState,ticket:{...retiredState.ticket,userId:'different'}}).eligible,false);
assert.ok(protectedServer.includes("RETIRE USED SANDBOX "));
assert.ok(protectedClient.includes("retire_used_sandbox"));
console.log('PASS: owner-confirmed used sandbox retirement, separately purchased add-ons, exact record matching, no live payments, immutable journal resume, preservation of physical evidence and release only after record retirement.');

// Explicit deferral is *not* payment evidence. No unrelated source, identity,
// inventory, rehearsal, archive, or exact-release gate is waived.
import {eligibleForDeferral,orderRequirementSatisfied,currentApproval,watchAllowsSales,customerBundleMatches,MAX_WATCH_AGE_MS,MAX_DEFERRAL_MS} from '../netlify/functions/_purchase-deferral-policy.mjs';
const noOrder={eventId:AUREVA,auditReady:true,ready:false,inventory:{ready:true,issued:0,held:0,capacity:200},counts:{activeSandboxAdmissions:0,liveStripeSessions:0},orderVerified:false,operationalEvidence:false,findingCount:1,findings:[{code:'CONTROLLED_LIVE_ORDER_NOT_VERIFIED'}]};
const deferred={...noOrder,deferral:{approved:true,id:'fixture',eligible:true}};
assert.equal(eligibleForDeferral(noOrder),true);
assert.equal(orderRequirementSatisfied(noOrder),false);
assert.equal(orderRequirementSatisfied(deferred),true);
assert.equal(deferred.orderVerified,false);
assert.deepEqual(launchGateReasons({...launchInput,report:deferred}),[]);
for(const bad of [
  {...deferred,sourceFailures:['SOURCE_STRIPE_LIVE_SESSIONS_UNAVAILABLE']},
  {...deferred,inventory:{...deferred.inventory,issued:1}},
  {...deferred,inventory:{...deferred.inventory,held:1}},
  {...deferred,counts:{...deferred.counts,liveStripeSessions:1}},
  {...deferred,counts:{...deferred.counts,activeSandboxAdmissions:1}},
  {...deferred,findings:[...deferred.findings,{code:'LOCAL_PAID_PAYMENT_WITHOUT_LIVE_STRIPE_EVIDENCE'}],findingCount:2},
  {...deferred,deferral:{approved:false}}
])assert.ok(launchGateReasons({...launchInput,report:bad}).length);
assert.ok(launchGateReasons({...launchInput,report:deferred,ready:{...launchInput.ready,rehearsalReady:false}}).length);
assert.ok(launchGateReasons({...launchInput,report:deferred,ready:{...launchInput.ready,archive:{healthy:false}}}).length);
assert.ok(launchGateReasons({...launchInput,report:deferred,release:{ready:false}}).length);
const dr=operationFirstLightGates({event:launchInput.event,ready:launchInput.ready,report:deferred,release:cert,archive:{healthy:true},runbook:{ready:false,items:[{id:'refund',label:'Refund',status:'pending'}]}});
assert.equal(dr.find(x=>x.id==='order').status,'deferred');
assert.equal(dr.find(x=>x.id==='manual-refund').status,'pending');
const at=Date.parse('2026-12-15T21:00:00Z'),iso=x=>new Date(x).toISOString();
const a={eventId:AUREVA,buildSha:releaseSha,id:'2c0c496f-c9f5-47f1-b3cf-b54de2495be5',policy:'first-real-order-v1',actor:'authenticated_admin',reason:'Owner elects not to perform a dedicated paid rehearsal.',approvedAt:iso(at),expiresAt:iso(at+MAX_DEFERRAL_MS)};
const auth={buildSha:releaseSha,purchaseDeferralId:a.id,operationId:'auth-fixture',openedAt:iso(at+1)};
assert.equal(currentApproval(a,releaseSha,at+2),true);
assert.equal(currentApproval(a,'f'.repeat(40),at+2),false);
assert.equal(currentApproval(a,releaseSha,at+MAX_DEFERRAL_MS),false);
assert.equal(watchAllowsSales(auth,a,null,at+2),true);
assert.equal(watchAllowsSales(auth,a,null,at+MAX_WATCH_AGE_MS+1),false);
const w={authorizationId:auth.operationId,deferralId:a.id,buildSha:a.buildSha,status:'awaiting_first_order',checkedAt:iso(at+1000)};
assert.equal(watchAllowsSales(auth,a,w,at+1001),true);
assert.equal(watchAllowsSales(auth,a,{...w,status:'blocked'},at+1001),false);
assert.equal(watchAllowsSales(auth,a,{...w,authorizationId:'another'},at+1001),false);
assert.equal(watchAllowsSales(auth,a,w,at+MAX_DEFERRAL_MS),false);
assert.equal(watchAllowsSales(auth,a,{...w,status:'verified',evidenceDigest:'f'.repeat(64)},at+MAX_DEFERRAL_MS+1),true);
assert.equal(watchAllowsSales(auth,a,{...w,status:'verified'},at+MAX_DEFERRAL_MS+1),false);
const firstTicket={eventId:AUREVA,ticketId:tid,userId:uid,ticketPriceCents:5500};
const firstPay={paymentId:'cs_live_first',admissionPriceCents:5500,amountTotal:5500,currency:'usd',selectedAddons:[]};
const firstSession={amount_total:5500,metadata:{expected_amount:'5500',expected_currency:'usd'}};
assert.equal(customerBundleMatches(firstTicket,firstPay,firstSession,[]),true);
assert.equal(customerBundleMatches(firstTicket,{...firstPay,amountTotal:15500},firstSession,[]),false);
const bundlePay={...firstPay,amountTotal:13000,selectedAddons:[{addonType:'drink_package',priceCents:7500,credits:6}]};
const bundleSession={...firstSession,amount_total:13000,metadata:{...firstSession.metadata,expected_amount:'13000'}};
const entitlement={...firstTicket,paymentId:bundlePay.paymentId,addonType:'drink_package',priceCents:7500,creditsPurchased:6,status:'active',purchaseSource:'admission_bundle'};
assert.equal(customerBundleMatches(firstTicket,bundlePay,bundleSession,[entitlement]),true);
assert.equal(customerBundleMatches(firstTicket,bundlePay,bundleSession,[]),false);
assert.equal(customerBundleMatches(firstTicket,bundlePay,bundleSession,[{...entitlement,creditsPurchased:5}]),false);
assert.equal(customerBundleMatches(firstTicket,bundlePay,bundleSession,[{...entitlement,ticketId:'wrong'}]),false);
console.log('Owner deferral: only dedicated purchase evidence deferred, no false payment passes; exact build, time-bound monitor, independent rehearsal gates, actual first-order cart reconciliation.');

// Contextual deferral appears only with a fresh server-derived report. Exercise
// the real client event handlers against isolated DOM/HTTP fixtures, never production.
import {runInNewContext} from 'node:vm';
const commissioningClient=await readFile(new URL('../site/assets/js/admin-commissioning.js',import.meta.url),'utf8');
assert.match(launchHtml, /id="purchaseDeferralPanel" hidden/);
class FixtureElement {
  constructor(){this.children=[];this.dataset={};this.listeners={};this.disabled=false;this.hidden=false;this.value='';this.ownText='';}
  set textContent(v){this.ownText=String(v);this.children=[];}
  get textContent(){return this.ownText+this.children.map(c=>typeof c==='string'?c:c.textContent).join('');}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.ownText='';this.children=nodes;}
  addEventListener(name,fn){this.listeners[name]=fn;}
  async dispatch(name){await this.listeners[name]?.();}
}
function clientHarness(origin='https://enterwildones.com'){
  const nodes=new Map(),requests=[],timers=new Map();
  const get=id=>{if(!nodes.has(id))nodes.set(id,new FixtureElement());return nodes.get(id);};
  get('eventSelect').value=AUREVA;get('purchaseDeferralPanel').hidden=true;
  let response=null,promptValue=null,timerId=0;
  const state={get,requests,timers,setResponse(d){response=d;},setPrompt(v){promptValue=v;}};
  runInNewContext(commissioningClient,{
    document:{querySelector:()=>get('protectedCommissioning'),getElementById:get,createElement:()=>new FixtureElement(),createTextNode:String},
    location:{origin},URLSearchParams,MutationObserver:class{observe(){}},
    fetch:async(url,opts)=>{requests.push({url,body:opts.body?JSON.parse(opts.body):null});assert.ok(response,'Missing fixture response');return {ok:!response.error,json:async()=>response};},
    prompt:()=>promptValue,setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id)
  });
  return state;
}
function fixtureReport(deferral){return {report:{...noOrder,deferral,generatedAt:iso(at)},canOpen:false,salesOpen:false,gates:[],release:{ready:true,sha:releaseSha}};}
const context=clientHarness(),panelFixture=context.get('purchaseDeferralPanel'),buttonFixture=context.get('approvePurchaseDeferral'),reportButton=context.get('refreshLaunchGates');
assert.equal(panelFixture.hidden,true,'No stale approval panel before a fresh report');
assert.equal(buttonFixture.disabled,true);
await buttonFixture.dispatch('click');
assert.equal(context.requests.length,0);
context.setResponse(fixtureReport({eligible:false,approved:false}));
await reportButton.dispatch('click');
assert.equal(panelFixture.hidden,false);
assert.equal(buttonFixture.disabled,true);
assert.match(context.get('purchaseDeferralResult').textContent,/Not eligible/);
context.setResponse(fixtureReport({eligible:true,approved:false}));
await reportButton.dispatch('click');
assert.equal(panelFixture.hidden,false);
assert.equal(buttonFixture.disabled,false);
assert.equal(context.get('openFirstLight').disabled,true);
const beforeCancel=context.requests.length;
await buttonFixture.dispatch('click');
assert.equal(context.requests.length,beforeCancel,'No request without typed confirmation');
context.setPrompt('DEFER AUREVA LIVE ORDER');
context.setResponse(fixtureReport({eligible:true,approved:true,id:'fixture',expiresAt:iso(at+MAX_DEFERRAL_MS)}));
await buttonFixture.dispatch('click');
assert.deepEqual(context.requests.at(-1).body,{eventId:AUREVA,action:'approve_purchase_deferral',confirmation:'DEFER AUREVA LIVE ORDER'});
assert.equal(context.get('openFirstLight').disabled,true,'Approval must not open sales');
assert.equal(panelFixture.hidden,false);
assert.equal(buttonFixture.disabled,true);
assert.match(context.get('purchaseDeferralResult').textContent,/payment is not verified/);
for(const expire of [...context.timers.values()])expire();
assert.equal(panelFixture.hidden,true,'Report expiry clears deferral UI');
assert.equal(buttonFixture.disabled,true);
context.setResponse(fixtureReport({eligible:true,approved:false}));
await reportButton.dispatch('click');
context.setResponse({error:'Server refused fixture approval'});
await buttonFixture.dispatch('click');
assert.equal(panelFixture.hidden,true,'Failed approval invalidates the prior report');
assert.equal(buttonFixture.disabled,true);
assert.match(context.get('protectedReport').textContent,/Server refused fixture approval/);
context.setResponse(fixtureReport({eligible:true,approved:false}));
await reportButton.dispatch('click');
context.get('eventSelect').value='halora-2027';
await context.get('eventSelect').dispatch('change');
assert.equal(panelFixture.hidden,true);
assert.equal(buttonFixture.disabled,true);
const previewContext=clientHarness('https://preview.invalid');
await previewContext.get('refreshLaunchGates').dispatch('click');
assert.equal(previewContext.get('purchaseDeferralPanel').hidden,true);
assert.equal(previewContext.requests.length,0);
console.log('Contextual purchase-deferral UI: fresh report visibility, eligibility, explicit confirmation, independent sales authorization, errors, expiry, realm change, and preview isolation passed.');
