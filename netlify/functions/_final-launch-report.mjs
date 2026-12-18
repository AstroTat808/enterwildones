// Build a deterministic report from the immutable authorization evidence.
// The caller separately verifies current runtime sales status before export.
export function verifiedLaunchReport({authorization,certificate,requested,verified,runtimeOpen}){
  const a=authorization,c=certificate,r=requested,v=verified;
  const sha=a?.buildSha;
  const fail=()=>{throw Error('Final launch report prerequisites not verified.');};
  if(runtimeOpen!==true||a?.open!==true||a.releaseVerified!==true||!/^([a-f0-9]{40})$/.test(sha||'')||
    typeof a.operationId!=='string'||typeof a.certificateId!=='string'||!a.certificateDigest||
    a.eventId!=='aureva-2026'||!Number.isFinite(Date.parse(a.openedAt)))fail();
  if(c?.type!=='commissioning_certificate'||r?.type!=='sales_open_requested'||v?.type!=='sales_open_verified'||
    [c,r,v].some(x=>x.eventId!==a.eventId||x.buildSha!==sha||!x.digest)||
    c.id!==a.certificateId||c.digest!==a.certificateDigest||c.details?.decision!=='GO'||
    c.details?.release?.ready!==true||c.details.release.sha!==sha||
    r.id!==a.operationId||v.id!==a.operationId||
    r.details?.operationId!==a.operationId||v.details?.operationId!==a.operationId||
    r.details.certificateId!==c.id||r.details.certificateDigest!==c.digest||
    v.details.requestDigest!==r.digest||v.details.certificateId!==c.id||
    v.details.authorizationOpen!==true||v.details.updatedAt!==a.updatedAt)fail();
  const d=c.details;
  if((a.purchaseDeferralId||null)!==(d.report?.deferral?.id||null))fail();
  if((a.salesExceptionId||null)!==(d.salesException?.id||null)||(a.salesScope||null)!==(d.salesScope||null)||(r.details.salesExceptionId||null)!==(a.salesExceptionId||null)||(r.details.salesScope||null)!==(a.salesScope||null))fail();
  if(a.salesScope&&(a.salesScope!=='sales-only'||d.eventAdmissionCertified!==false||!d.salesException?.gateIds?.length||d.salesException.rehearsalUpdatedAt!==a.rehearsalUpdatedAt))fail();
  return {schema:1,status:'SALES_OPEN_VERIFIED',eventId:a.eventId,buildSha:sha,authorizationId:a.operationId,
    openedAt:a.openedAt,verifiedAt:v.createdAt,certificateId:c.id,certificateDigest:c.digest,
    requestDigest:r.digest,verificationDigest:v.digest,release:d.release,gates:d.gates,
    commissioning:d.report,rehearsalUpdatedAt:d.rehearsalUpdatedAt, ...(a.salesScope?{salesScope:a.salesScope,salesException:d.salesException,eventAdmissionCertified:false}:{}),
    pricing:{currency:'USD',admissionCents:[5500,6500,7500],drinkCents:7500,drinkCredits:6,lateStayCents:2500,lateStayDeparture:'10:00 AM HST'},
    purchaseVerification:a.purchaseDeferralId?'OWNER_DEFERRED_FIRST_CUSTOMER_VERIFICATION_REQUIRED':'CONTROLLED_ORDER_PATH',
    note:(a.salesScope?'SALES ONLY; pending event-admission certification. ':'')+'Opening evidence at authorization time. Current runtime gates were also checked at export; first real customer verification is separate and not implied.'};
}
