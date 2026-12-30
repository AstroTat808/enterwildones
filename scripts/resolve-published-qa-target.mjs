// Scheduled QA observes the incumbent, not a candidate for publication.
// Never use this path for push or workflow_dispatch release certification.
import {CANONICAL,SITE_ID,validSha,verifyTarget} from '../netlify/functions/_release-target.mjs';
import {verifyPublicationLock} from './production-publication-guard.mjs';

export async function resolvePublishedQaTarget({event,ref,sha,read,fetcher=fetch}){
  if(event!=='schedule'||ref!=='refs/heads/main'||!validSha(sha))
    throw Error('SCHEDULED_QA_IDENTITY_UNVERIFIED');
  const identity={context:'production',siteId:SITE_ID,branch:'main',sha};
  const check=()=>verifyPublicationLock(read,identity);
  const before=await check();
  // Never run current checked-out source against an older or unpublished SHA.
  if(before.incumbentSha!==sha)throw Error('SCHEDULED_QA_PUBLISHED_SHA_MISMATCH');
  const result=await verifyTarget(fetcher,{id:before.deployId,commit_ref:sha});
  if(result.published!==true)throw Error('SCHEDULED_QA_RUNTIME_NOT_PUBLISHED');
  const response=await fetcher(CANONICAL+'/api/release-identity',{
    method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw Error('SCHEDULED_QA_CANONICAL_IDENTITY_UNAVAILABLE');
  const live=await response.json();
  if(live?.siteId!==SITE_ID||live.deployId!==before.deployId||live.sha!==sha||
     live.context!=='production'||live.published!==true)
    throw Error('SCHEDULED_QA_CANONICAL_IDENTITY_MISMATCH');
  const after=await check();
  if(after.deployId!==before.deployId||after.incumbentSha!==sha)
    throw Error('SCHEDULED_QA_PUBLICATION_CHANGED');
  return result;
}
