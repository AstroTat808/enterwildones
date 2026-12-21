// Machine-readable, observation-only gate. A dashboard decision is not a
// publication grant; the exact-candidate protected handoff is authoritative.
const SHA=/^[a-f0-9]{40}$/;
const DEPLOY=/^[a-f0-9]{24}$/;
const validSha=v=>typeof v==='string'&&SHA.test(v);
const validId=v=>typeof v==='string'&&DEPLOY.test(v);
function after(a,b){const x=Date.parse(a),y=Date.parse(b);return Number.isFinite(x)&&Number.isFinite(y)&&x>y;}

export function deploymentSafety({sales,provider,identityConfirmed,mainSha,candidate,candidateAmbiguous,live,main}={}){
 const current=provider?.current;
 const known=provider?.available===true&&identityConfirmed===true&&validId(current?.id)&&
   validSha(current?.sha)&&current?.current===true&&current?.state==='ready';
 const locked=known&&current.locked===true;
 const liveCertified=known&&live?.ready===true&&live.sha===current.sha&&live.event==='push';
 const latestAttempts=known&&Array.isArray(provider?.history)?provider.history
   .filter(d=>!d.current&&validId(d.id)&&validSha(d.sha)&&after(d.createdAt,current.publishedAt))
   .slice(0,20):[];
 const distinct=validSha(mainSha)&&known&&mainSha!==current.sha;
 const attempted=Boolean(distinct||latestAttempts.length);
 const salesAtRisk=sales!=='closed';
 const findings=[];
 const add=(code,severity,message)=>findings.push({code,severity,message});
 if(!known)add('LIVE_IDENTITY_UNVERIFIED','critical','Current publication and serving runtime are not independently matched.');
 if(!locked)add('PUBLICATION_LOCK_UNVERIFIED','critical','The current production deployment is not positively locked. Do not merge or publish.');
 if(!validSha(mainSha))add('MAIN_IDENTITY_UNVERIFIED','critical','Current main commit is unverified.');
 if(sales!=='open'&&sales!=='closed')add('SALES_STATE_UNVERIFIED','critical','Canonical ticket sales state is unknown. Treat active sales as at risk.');
 if(!liveCertified)add('LIVE_CERTIFICATION_UNVERIFIED','warning','Serving release certification is not positively verified.');
 const exact=distinct&&!candidateAmbiguous&&validId(candidate?.id)&&candidate.id!==current.id&&
   candidate.sha===mainSha&&candidate.current===false&&candidate.state==='ready'&&!candidate.publishedAt;
 const attested=exact&&main?.sha===mainSha&&main?.event==='push'&&main?.ready===true&&main?.attested===true;
 if(attempted&&!exact)add('NO_UNIQUE_UNPUBLISHED_CANDIDATE','warning','Production build activity detected without one exact, ready, unpublished candidate.');
 if(exact&&!attested)add('CANDIDATE_CERTIFICATION_UNVERIFIED','warning','Exact candidate deployment has not passed all required production checks and attestation.');
 if(attempted)add('PROTECTED_HANDOFF_REQUIRED','warning','Publication remains blocked until a fresh protected exact-candidate handoff and separate operator authorization are verified.');
 const reviewReady=Boolean(known&&locked&&sales==='open'&&liveCertified&&validSha(mainSha)&&attested);
 return {
  authority:'deployment-center-and-protected-exact-candidate-handoff',
  decision:reviewReady?'review_handoff':'hold',
  candidateReviewReady:reviewReady,
  // This cannot authorize provider publication. Only the protected grant may
  // be prepared, with its independent server rechecks, by the signed admin.
  publicationAuthorized:false,
  interruptionRisk:salesAtRisk?(findings.some(x=>x.severity==='critical')?'critical':attempted||!liveCertified?'warning':'protected'):'not_active',
  attempted,
  observedProductionAttempts:latestAttempts.map(d=>({id:d.id,sha:d.sha,state:d.state})),
  findings
 };
}
