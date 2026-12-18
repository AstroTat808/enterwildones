import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SALES_EXCEPTION_CONFIRMATION,SALES_EXCEPTION_POLICY,SALES_ONLY_GATE_IDS,REQUIRED_REHEARSAL_IDS,pendingSalesOnlyIds,exceptionMatches,salesExceptionCandidate,storedRehearsalItems,allAdmissionGatesPassed} from '../netlify/functions/_sales-exception-policy.mjs';
import {launchGateReasons,operationFirstLightGates} from '../netlify/functions/_commissioning-policy.mjs';
import {derive,STEPS} from '../site/assets/js/commissioning-wizard-model.mjs';
import {verifiedLaunchReport} from '../netlify/functions/_final-launch-report.mjs';
const now=Date.parse('2026-12-17T18:00:00Z'),iso=t=>new Date(t).toISOString(),sha='a'.repeat(40),eventId='aureva-2026',id='abcd1234-1234-1234-1234-abcd12345678';
function fixture(){
  const event={eventId,startsAt:iso(now+20*86400000),ticketSalesOpen:false};
  const runbook={ready:false,updatedAt:iso(now-1000),items:REQUIRED_REHEARSAL_IDS.map(id=>({id,label:id,detail:'fixture',status:SALES_ONLY_GATE_IDS.includes(id)?'pending':'passed'}))};
  const approval={id,eventId,scope:'sales-only',actor:'authenticated_admin',policy:SALES_EXCEPTION_POLICY,ownerAttestation:SALES_EXCEPTION_CONFIRMATION,buildSha:sha,rehearsalUpdatedAt:runbook.updatedAt,approvedAt:iso(now-1000),expiresAt:iso(now+86400000),gateIds:[...SALES_ONLY_GATE_IDS]};
  const ready={coreReady:true,launchReady:false,rehearsalReady:false,archive:{healthy:true},config:{stripeMode:'live'},pricing:{ready:true,approved:true,ticketScheduleComplete:true,ticketPhases:[5500,6500,7500].map(priceCents=>({priceCents})),ticketOffer:{priceCents:5500,name:'First Light'},drinkPackagePriceCents:7500,drinkPackageCredits:6,lateStayPriceCents:2500,lateStayDepartureTime:'10:00 AM'},inventory:{ready:true,capacity:200}};
  const report={eventId,ready:false,orderVerified:false,operationalEvidence:false,auditReady:true,inventory:{ready:true,capacity:200,issued:0,held:0},counts:{activeSandboxAdmissions:0,liveStripeSessions:0},findingCount:1,findings:[{code:'CONTROLLED_LIVE_ORDER_NOT_VERIFIED'}],deferral:{approved:true,eligible:true},generatedAt:iso(now)};
  return {event,runbook,ready,report,release:{ready:true,sha},salesException:approval,now};
}
test('separate owner exception permits only sales while every underlying checklist value stays pending',()=>{
  const f=fixture();
  assert.deepEqual(pendingSalesOnlyIds(f.runbook.items),SALES_ONLY_GATE_IDS);
  assert.equal(salesExceptionCandidate({...f,orderSatisfied:true,commercialTerms:true}),true);
  assert.equal(exceptionMatches(f.salesException,{...f,sha}),true);
  assert.deepEqual(launchGateReasons(f),[]);
  assert.ok(launchGateReasons({...f,salesException:null}).length);
  const gateRows=operationFirstLightGates({...f,archive:f.ready.archive});
  for(const id of SALES_ONLY_GATE_IDS)assert.equal(gateRows.find(g=>g.id==='manual-'+id).status,'deferred');
  assert.equal(gateRows.find(g=>g.id==='rehearsal').status,'deferred');
  assert.equal(f.runbook.items.filter(g=>g.status==='pending').length,SALES_ONLY_GATE_IDS.length);
  assert.equal(allAdmissionGatesPassed({items:Object.fromEntries(f.runbook.items.map(x=>[x.id,{status:x.status}]))}),false);
});
test('fail closed for non-deferrable, failed, incorrect, stale, expired or mismatched evidence',()=>{
  const changes=[
    x=>x.ready.coreReady=false,x=>x.ready.archive.healthy=false,x=>x.ready.config.stripeMode='test',x=>x.ready.inventory.capacity=201,
    x=>x.ready.pricing.ticketOffer.priceCents=6500,x=>x.release.ready=false,x=>x.release.sha='b'.repeat(40),x=>x.report.deferral.approved=false,x=>x.report.counts.liveStripeSessions=1,
    x=>x.runbook.items.find(v=>v.id==='waiver-qr').status='failed',x=>x.runbook.items.find(v=>v.id==='site-safety-inspection').status='pending',
    x=>x.runbook.items.push({id:'new-required',status:'pending'}),x=>x.runbook.items.pop(),x=>x.runbook.updatedAt=iso(now),x=>x.salesException.gateIds.pop(),
    x=>x.salesException.expiresAt=iso(now),x=>x.salesException.buildSha='b'.repeat(40),x=>x.salesException.ownerAttestation='wrong',
    x=>x.event.startsAt=iso(now+86400000),x=>x.event.ticketSalesOpen=true,x=>x.event.eventId='other'
  ];
  for(const change of changes){const f=fixture();change(f);assert.ok(launchGateReasons(f).length,change.toString());}
});
test('actual admission never inherits a sales-only exception; every required item must pass',()=>{
  const f=fixture();
  const stored={items:Object.fromEntries(f.runbook.items.map(x=>[x.id,{status:'passed'}]))};
  assert.equal(allAdmissionGatesPassed(stored),true);
  for(const id of REQUIRED_REHEARSAL_IDS){const changed=structuredClone(stored);changed.items[id].status='pending';assert.equal(allAdmissionGatesPassed(changed),false,id);delete changed.items[id];assert.equal(allAdmissionGatesPassed(changed),false,id);}
  assert.equal(allAdmissionGatesPassed(null),false);
  assert.equal(storedRehearsalItems({items:[]}),null);
});
test('read-only wizard recognizes only matching explicit sales deferrals and distinguishes sales from admission',()=>{
  const f=fixture(),x=f.salesException;
  const gates=[...new Set(STEPS.flatMap(s=>s.ids)), 'workflow-0','release-job-0','hosted-0'].map(id=>({id,label:id,detail:'fixture',required:!id.includes('wallet-install')&&id!=='manual-insurance-confirmed',status:id.includes('wallet-install')||id==='manual-insurance-confirmed'?'optional':id==='rehearsal'||SALES_ONLY_GATE_IDS.some(x=>id==='manual-'+x)?'deferred':'passed'}));
  const data={report:f.report,release:f.release,canOpen:true,salesOpen:false,rehearsalUpdatedAt:f.runbook.updatedAt,salesException:{...x,approved:true,eventAdmissionCertified:false},gates};
  assert.equal(derive(data,now).decision,'SALES ONLY READY FOR AUTHORIZATION');
  assert.equal(derive({...data,salesOpen:true},now).decision,'SALES ONLY OPEN');
  assert.throws(()=>derive({...data,salesException:{...data.salesException,approved:false}},now));
  assert.throws(()=>derive({...data,gates:gates.map(g=>g.id==='terms'?{...g,status:'deferred'}:g)},now));
});
test('final report binds the scope and approval to the immutable authorization and certificate',()=>{
 const f=fixture(),x=f.salesException,a={eventId,buildSha:sha,open:true,releaseVerified:true,operationId:'op',certificateId:'cert',certificateDigest:'cd',openedAt:iso(now),updatedAt:iso(now),salesExceptionId:x.id,salesScope:'sales-only',rehearsalUpdatedAt:x.rehearsalUpdatedAt};
 const base={eventId,buildSha:sha,createdAt:iso(now)};
 const report={runtimeOpen:true,authorization:a,certificate:{...base,type:'commissioning_certificate',id:'cert',digest:'cd',details:{decision:'GO',release:{ready:true,sha},report:{},gates:[],salesScope:'sales-only',eventAdmissionCertified:false,salesException:x}},requested:{...base,type:'sales_open_requested',id:'op',digest:'rd',details:{operationId:'op',certificateId:'cert',certificateDigest:'cd',salesExceptionId:x.id,salesScope:'sales-only'}},verified:{...base,type:'sales_open_verified',id:'op',digest:'vd',details:{operationId:'op',requestDigest:'rd',certificateId:'cert',authorizationOpen:true,updatedAt:a.updatedAt}}};
 assert.equal(verifiedLaunchReport(report).eventAdmissionCertified,false);
 for(const change of [v=>v.certificate.details.salesException.id='wrong',v=>v.certificate.details.eventAdmissionCertified=true,v=>v.requested.details.salesExceptionId='wrong',v=>v.authorization.salesScope='event']){const changed=structuredClone(report);change(changed);assert.throws(()=>verifiedLaunchReport(changed));}
});

test('protected storage approval is archived, exact-build and checklist bound, and cannot grant admission',async()=>{
  const {registerHooks}=await import('node:module');
  const {createHash}=await import('node:crypto');
  const map=new Map(),audits=[],archives=new Map(),history=[];
  const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
  const store=name=>{
    const prefix=name+':';
    return {
      get:async key=>structuredClone(map.get(prefix+key)?.data??null),
      getWithMetadata:async key=>structuredClone(map.get(prefix+key)??null),
      setJSON:async (key,data,opts={})=>{
        const old=map.get(prefix+key);
        if(opts.onlyIfNew&&old||opts.onlyIfMatch&&opts.onlyIfMatch!==old?.etag)return {modified:false};
        map.set(prefix+key,{data:structuredClone(data),etag:String(Number(old?.etag||0)+1)});
        return {modified:true};
      }
    };
  };
  globalThis.__salesExceptionFixture={store,archiveEvidence:async (key,data)=>{const d=digest(data);archives.set(key,d);return {digest:d};},verifyEvidence:async(key,d)=>archives.get(key)===d,archiveHealth:async()=>({healthy:true}),writeAudit:async x=>audits.push(x),appendLaunchHistory:async(...x)=>history.push(x),allow:(_e,_i,email)=>email==='tester@example.invalid'};
  const mocks={
    './_blob-store.mjs':'export const blobStore=globalThis.__salesExceptionFixture.store',
    './_published-build.mjs':'export const PUBLISHED_BUILD_SHA="'+sha+'"',
    './_worm-archive.mjs':'export const {archiveEvidence,verifyEvidence,archiveHealth}=globalThis.__salesExceptionFixture',
    './_audit.mjs':'export const {writeAudit}=globalThis.__salesExceptionFixture',
    './_launch-history.mjs':'export const {appendLaunchHistory}=globalThis.__salesExceptionFixture',
    './_checkout-access.mjs':'export const commissioningCheckoutAllowed=globalThis.__salesExceptionFixture.allow',
  };
  const hooks=registerHooks({resolve(spec,ctx,next){return mocks[spec]&&ctx.parentURL?.includes('_sales-exception.mjs')?{url:'data:text/javascript,'+encodeURIComponent(mocks[spec]),shortCircuit:true}:next(spec,ctx);}});
  const previous=globalThis.Netlify;
  globalThis.Netlify={context:{deploy:{context:'production'}}};
  try{
    const {approveSalesException,readSalesException,runtimeSalesExceptionMatches,admissionReadiness}=await import('../netlify/functions/_sales-exception.mjs?fixture');
    const f=fixture(),at=Date.now();
    f.event.startsAt=iso(at+20*86400000);f.runbook.updatedAt=iso(at-1000);
    const raw={updatedAt:f.runbook.updatedAt,items:Object.fromEntries(f.runbook.items.map(x=>[x.id,{status:x.status}]))};
    const rehearsalStore=store('wildones-rehearsal');await rehearsalStore.setJSON(eventId,raw);
    const approval=await approveSalesException(f);
    assert.equal((await readSalesException()).id,approval.id);
    assert.equal(audits.length,1);assert.equal(history.length,1);assert.deepEqual(await rehearsalStore.get(eventId),raw);
    assert.equal(await runtimeSalesExceptionMatches({salesExceptionId:approval.id,salesScope:'sales-only',buildSha:sha},raw,f.event),true);
    assert.equal(await runtimeSalesExceptionMatches({salesExceptionId:approval.id,salesScope:'sales-only',buildSha:'b'.repeat(40)},raw,f.event),false);
    assert.equal(await runtimeSalesExceptionMatches({salesExceptionId:approval.id,salesScope:'sales-only',buildSha:sha},{...raw,updatedAt:iso(at)},f.event),false);
    await assert.rejects(approveSalesException(f));
    const ticket={eventId,applicationId:'a',userId:'u'},app={eventId,applicationId:'a',userId:'u',email:'guest@example.invalid'};
    assert.equal(await admissionReadiness(f.event,app,ticket),false);
    assert.equal(await admissionReadiness(f.event,{...app,email:'tester@example.invalid'},ticket),true);
    assert.equal(await admissionReadiness({...f.event,startsAt:iso(at+3600000)},{...app,email:'tester@example.invalid'},ticket),false);
    const all=structuredClone(raw);for(const x of Object.values(all.items))x.status='passed';await rehearsalStore.setJSON(eventId,all);
    assert.equal(await admissionReadiness(f.event,app,ticket),true);
    archives.clear();assert.equal(await readSalesException(),null);
    globalThis.Netlify.context.deploy.context='deploy-preview';await assert.rejects(approveSalesException(f));assert.equal(await readSalesException(),null);
  }finally{hooks.deregister();globalThis.Netlify=previous;delete globalThis.__salesExceptionFixture;}
});

test('externally managed AUREVA insurance is neither required nor a sales-only deferral',()=>{
 const f=fixture();
 for(const status of ['pending','failed','passed']){
  const items=[...f.runbook.items,{id:'insurance-confirmed',label:'Insurance',detail:'Externally managed',optional:true,status}];
  assert.deepEqual(pendingSalesOnlyIds(items),SALES_ONLY_GATE_IDS);
  assert.equal(salesExceptionCandidate({...f,runbook:{...f.runbook,items},orderSatisfied:true,commercialTerms:true}),true);
  const stored={items:Object.fromEntries(items.map(x=>[x.id,{status:x.id==='insurance-confirmed'?status:'passed'}]))};
  assert.equal(allAdmissionGatesPassed(stored),true);
  stored.items['gate-scan'].status='pending';
  assert.equal(allAdmissionGatesPassed(stored),false);
  const gate=operationFirstLightGates({...f,runbook:{...f.runbook,items},archive:f.ready.archive}).find(g=>g.id==='manual-insurance-confirmed');
  assert.equal(gate.required,false);
  assert.equal(gate.status,status==='passed'?'passed':'optional');
 }
 assert.equal(exceptionMatches({...f.salesException,gateIds:[...f.salesException.gateIds,'insurance-confirmed']},{...f,sha}),false);
});
