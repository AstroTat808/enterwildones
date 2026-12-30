// Time-limited release mode, explicitly reviewed in source. Never authorizes
// publication or a ticket sale. Change this window only in a reviewed PR.
import {CANONICAL,SITE_ID,validSha,validDeploy,findCandidate,verifyTarget} from './_release-target.mjs';
export const MAINTENANCE_FROM='2026-12-27T04:35:00Z';
export const MAINTENANCE_UNTIL='2026-12-31T10:00:00Z';
export const maintenanceActive=(now=Date.now())=>Number.isFinite(now)&&now>=Date.parse(MAINTENANCE_FROM)&&now<Date.parse(MAINTENANCE_UNTIL);
export async function verifyMaintenancePause(fetcher=fetch,now=Date.now()){
 if(!maintenanceActive(now))throw Error('MAINTENANCE_WINDOW_EXPIRED');
 const response=await fetcher(CANONICAL+'/api/public/pricing?event=aureva',{
  method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw Error('MAINTENANCE_SALES_STATE_UNVERIFIED');
 const data=await response.json();
 if(data?.event?.eventId!=='aureva-2026'||data.salesOpen!==false||data.event.ticketSalesOpen!==false)
  throw Error('MAINTENANCE_REQUIRES_VERIFIED_CLOSED_SALES');
 return true;
}
export async function maintenanceBuild(identity,runBuild,{fetcher=fetch,clock=Date.now}={}){
 if(identity?.context!=='production'||identity.siteId!==SITE_ID||identity.branch!=='main'||!validSha(identity.sha))
  throw Error('PRODUCTION_BUILD_IDENTITY_UNVERIFIED');
 await verifyMaintenancePause(fetcher,clock());
 await runBuild();
 await verifyMaintenancePause(fetcher,clock());
 return {sha:identity.sha,mode:'maintenance',publicationAuthorized:false};
}
// This reads evidence only. The GitHub App must identify one exact deploy,
// whose immutable endpoint must independently report this production SHA.
export async function maintenanceTarget({sha,observe,verify,clock=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!validSha(sha)||!maintenanceActive(clock()))throw Error('MAINTENANCE_IDENTITY_UNVERIFIED');
 const until=clock()+8*60*1000;
 for(let attempt=0;attempt<33&&clock()<=until;attempt++){
  if(!maintenanceActive(clock()))throw Error('MAINTENANCE_WINDOW_EXPIRED');
  const data=await observe(sha);
  if(data?.sha!==sha||data.sales!=='closed')throw Error('MAINTENANCE_REQUIRES_VERIFIED_CLOSED_SALES');
  if(data.app?.status==='blocked'||data.app?.status==='unknown')throw Error('MAINTENANCE_PROVIDER_EVIDENCE_UNVERIFIED');
  if(data.app?.status==='verified'){
   if(!validDeploy(data.app.deployId))throw Error('MAINTENANCE_IDENTITY_UNVERIFIED');
   const result=await verify({id:data.app.deployId,commit_ref:sha});
   if(result.sha!==sha||result.deployId!==data.app.deployId||result.siteId!==SITE_ID||result.context!=='production'||typeof result.published!=='boolean')throw Error('MAINTENANCE_IDENTITY_UNVERIFIED');
   return result;
  }
  if(data.app?.status!=='pending')throw Error('MAINTENANCE_PROVIDER_EVIDENCE_UNVERIFIED');
  if(attempt<32)await pause(15000);
 }
 throw Error('MAINTENANCE_EXACT_DEPLOY_NOT_READY');
}

// Authenticated production metadata is authoritative when the configured read
// credential is available. Netlify's GitHub App rule checks are preview-only.
// Validate the serving lock before and after resolving the immutable candidate.
export async function maintenanceProviderTarget({sha,read,verifyLock,fetcher=fetch,clock=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!validSha(sha)||!maintenanceActive(clock()))throw Error('MAINTENANCE_IDENTITY_UNVERIFIED');
 const current=()=>verifyLock(read,{context:'production',siteId:SITE_ID,branch:'main',sha});
 await verifyMaintenancePause(fetcher,clock());
 const incumbent=await current(),until=clock()+8*60*1000;
 for(let attempt=0;attempt<33&&clock()<=until;attempt++){
  await verifyMaintenancePause(fetcher,clock());
  let result;
  try{
   result=await verifyTarget(fetcher,await findCandidate(read,sha));
  }catch(e){
   if(!['EXACT_DEPLOY_NOT_READY','EXACT_RUNTIME_IDENTITY_UNAVAILABLE'].includes(e.message)||attempt===32||clock()>=until)throw e;
   await pause(15000);
   continue;
  }
  const again=await current();
  if(again.deployId!==incumbent.deployId||again.incumbentSha!==incumbent.incumbentSha)throw Error('MAINTENANCE_PUBLICATION_CHANGED');
  if(result.published!==(result.deployId===again.deployId))throw Error('MAINTENANCE_PUBLICATION_IDENTITY_MISMATCH');
  await verifyMaintenancePause(fetcher,clock());
  return result;
 }
 throw Error('MAINTENANCE_EXACT_DEPLOY_NOT_READY');
}
