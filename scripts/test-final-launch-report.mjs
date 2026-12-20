import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedLaunchReport} from '../netlify/functions/_final-launch-report.mjs';
const sha='a'.repeat(40),now='2026-12-17T00:00:00Z',eventId='aureva-2026';
function fixture(){
  const a={eventId,buildSha:sha,open:true,releaseVerified:true,operationId:'op',certificateId:'cert',certificateDigest:'cd',openedAt:now,updatedAt:now,purchaseDeferralId:'defer'};
  const base={eventId,buildSha:sha,createdAt:now};
  return {runtimeOpen:true,authorization:a,certificate:{...base,type:'commissioning_certificate',id:'cert',digest:'cd',details:{decision:'GO',release:{ready:true,sha},report:{deferral:{id:'defer'}},gates:[]}},requested:{...base,type:'sales_open_requested',id:'op',digest:'rd',details:{operationId:'op',certificateId:'cert',certificateDigest:'cd'}},verified:{...base,type:'sales_open_verified',id:'op',digest:'vd',details:{operationId:'op',requestDigest:'rd',certificateId:'cert',authorizationOpen:true,updatedAt:now}}};
}
test('matching archived certificate and verified current authorization generate final report',()=>{
  const r=verifiedLaunchReport(fixture());assert.equal(r.status,'SALES_OPEN_VERIFIED');assert.equal(r.buildSha,sha);assert.equal(r.certificateDigest,'cd');assert.equal(r.purchaseVerification,'OWNER_DEFERRED_FIRST_CUSTOMER_VERIFICATION_REQUIRED');
});
test('fail closed for closed, stale, unverified or inconsistent records',()=>{
  for(const change of [x=>x.runtimeOpen=false,x=>x.authorization.open=false,x=>x.certificate.buildSha='b'.repeat(40),x=>x.certificate.details.decision='NO-GO',x=>x.certificate.digest='wrong',x=>x.requested.details.certificateDigest='wrong',x=>x.verified.details.requestDigest='wrong',x=>x.verified.details.authorizationOpen=false,x=>x.authorization.purchaseDeferralId='other']){
    const x=fixture();change(x);assert.throws(()=>verifiedLaunchReport(x),/prerequisites/);
  }
});
