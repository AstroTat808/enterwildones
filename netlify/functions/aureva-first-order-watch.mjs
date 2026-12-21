import {activeReleaseGrant} from './_release-grant.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
// Only observations are written. The checkout runtime reads them and fails
// closed on stale/blocked monitoring; this job never opens or closes the
// authorization record and never issues/refunds/edits a customer ticket.
import {salesAuthorization} from './_sales-control.mjs';
import {readPurchaseDeferral,readPurchaseWatch,recordPurchaseWatch} from './_purchase-deferral.mjs';
import {firstCustomerOrderVerification} from './_commissioning-control.mjs';
import {getEvent} from './_events.mjs';
import {currentApproval} from './_purchase-deferral-policy.mjs';
export default async()=>{
  if(globalThis.Netlify?.context?.deploy?.context!=='production'||globalThis.Netlify?.context?.deploy?.published===false)return new Response('Not production.',{status:200});
  const auth=await salesAuthorization();
  if(!auth?.open||!auth.purchaseDeferralId)return new Response('No deferred authorization.',{status:200});
  if(auth.buildSha!==PUBLISHED_BUILD_SHA&&!await activeReleaseGrant(auth))return new Response('No exact release grant.',{status:200});
  const watch=await readPurchaseWatch(auth);
  if(['verified','blocked'].includes(watch?.status))return new Response('Terminal watch state.',{status:200});
  const approval=await readPurchaseDeferral({sha:auth.buildSha});
  let result;
  if(!currentApproval(approval,auth.buildSha)||approval.id!==auth.purchaseDeferralId)result={status:'blocked',code:'DEFERRAL_EXPIRED_OR_INVALID'};
  else try{result=await firstCustomerOrderVerification(auth,getEvent('aureva-2026'));}catch{result={status:'blocked',code:'FIRST_ORDER_VERIFICATION_UNAVAILABLE'};}
  // Re-read in case owner closed/re-authorized while the evidence was collected.
  const current=await salesAuthorization();
  if(current?.open!==true||current.operationId!==auth.operationId)return new Response('Authorization changed.',{status:200});
  await recordPurchaseWatch(auth,result);
  return new Response(result.status,{status:200});
};
export const config={schedule:'*/5 * * * *'};
