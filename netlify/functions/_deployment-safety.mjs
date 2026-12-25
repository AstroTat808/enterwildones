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

// GitHub's app identity and the check's exact revision matter. Names alone
// can be copied. A provider check never proves a production lock or grant.
export function netlifyChecks(rows,sha){
 const evidence=(status,reason,id=null)=>({status,reason,deployId:id});
 if(!validSha(sha)||!Array.isArray(rows))return evidence('unknown','GitHub check evidence is unavailable.');
 const matching=rows.filter(r=>r?.head_sha===sha&&r.app?.id===13473&&r.app.slug==='netlify');
 const rules=['Header rules - enterwildones','Redirect rules - enterwildones'];
 const groups=rules.map(name=>matching.filter(r=>r.name===name));
 if(groups.some(g=>g.length>1))return evidence('blocked','More than one check matches this revision. Reconcile the build attempts.');
 const found=groups.flat();
 if(found.some(r=>r.status==='completed'&&r.conclusion!=='success'))return evidence('blocked','A Netlify header or redirect rule check did not pass.');
 if(found.length!==rules.length||found.some(r=>r.status!=='completed'))return evidence('pending','Waiting for both Netlify rule checks on this commit.');
 const ids=found.map(r=>/^https:\/\/app\.netlify\.com\/projects\/enterwildones\/deploys\/([a-f0-9]{24})$/.exec(r.details_url)?.[1]);
 if(!validId(ids[0])||ids[0]!==ids[1])return evidence('blocked','The project or deployment IDs on the two checks disagree.');
 return evidence('verified','Both rule checks passed for one deployment. Its publication state requires separate verification.',ids[0]);
}

export function securityReadiness({provider,identityConfirmed,live,main,mainSha,sales,offer,candidate,candidateAmbiguous,treeReview}){
 const checks=[];
 const add=(key,label,status,action)=>checks.push({key,label,status,action});
 const current=provider?.current;
 const observed=provider?.available===true&&validId(current?.id)&&validSha(current?.sha);
 const flag=x=>x===true?'verified':x===false?'blocked':'unknown';
 const build=(label,key,result,sha)=>{
   const status=result?.available&&validSha(sha)&&result.sha===sha&&result.event==='push'
     ?result.ready===true?'verified':[...(result.workflows||[]),...(result.releaseJobs||[]),...(result.hosted||[])].some(x=>x.status==='failed')?'blocked':'pending':'unknown';
   add(key,label,status,'Inspect the workflow, job and browser results below for the exact commit.');
 };
 add('main','GitHub main revision',validSha(mainSha)?'verified':'unknown','Refresh the GitHub reference before reviewing a build.');
 add('sales','First Light checkout',sales==='open'?'verified':sales==='closed'?'blocked':'unknown','Confirm both public sales flags agree and are open.');
 add('offer','First Light at $55 USD',flag(offer),'Verify the live AUREVA phase and price before continuing.');
 add('metadata','Netlify production metadata',observed?'verified':provider?.reason==='NETLIFY_RELEASE_READ_TOKEN_MISSING'?'blocked':'unknown',
   provider?.reason==='NETLIFY_RELEASE_READ_TOKEN_MISSING'?'Restricted read access is missing. Keep publication locked.':'Verify provider access and the current production pointer.');
 add('identity','Serving build matches Netlify',observed?flag(identityConfirmed):'unknown','Match the published runtime, deployment ID and commit.');
 add('lock','Automatic publishing locked',observed?flag(current.locked):'unknown','Verify the lock on the serving deployment. Leave queued builds unpublished.');
 build('Live release certification','live',live,current?.sha);
 const exact=observed&&validSha(mainSha)&&mainSha!==current.sha&&validId(candidate?.id)&&candidate.id!==current.id&&
    candidate.sha===mainSha&&candidate.state==='ready'&&candidate.current===false&&!candidate.publishedAt&&!candidateAmbiguous;
 add('candidate','Unpublished candidate in recent history',candidateAmbiguous?'blocked':exact?'verified':!observed?'unknown':candidate?'blocked':'pending',
   'Identify a single ready main build. Protected preflight must also check the full deployment history.');
 add('review','Independent change review',treeReview||'unknown','Compare the reviewed tree with the actual candidate. Never approve from this display.');
 build('Candidate release certification','ci',main,exact?mainSha:null);
 add('attest','Hosted tests match the deployment',exact&&main?.available&&main.sha===mainSha&&main.event==='push'?flag(main.attested):'unknown',
    'Verify the production browser workflow attested this exact deployment ID.');
 // The published site cannot inspect the separate candidate session or authorize a cutover.
 const protectedSteps=[
   'Verify publication isolation, before and after build lock checks, and exclusive operator control.',
   'Check runtime settings, shared storage, inventory and in-flight payment fulfillment.',
   'Revalidate the original sales authorization, purchase watch and launch certificate.',
   'Confirm the exact candidate in Master Admin and verify the five-minute grant and lease.',
   'Obtain separate owner approval for that deployment before forward publication.'
 ];
 return {checks,protectedSteps,verified:checks.filter(c=>c.status==='verified').length,total:checks.length};
}
