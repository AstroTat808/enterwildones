// Fail closed before and after a production build. This is verification only:
// never unlock, publish, alter an authorization, or output a provider secret.
import {maintenanceActive,maintenanceBuild} from '../netlify/functions/_maintenance-release.mjs';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {SITE_ID,validDeploy,validSha,netlifyReader} from '../netlify/functions/_release-target.mjs';

export async function verifyPublicationLock(read, {context,siteId,branch,sha}={}) {
  if(context!=='production'||siteId!==SITE_ID||branch!=='main'||!validSha(sha))
    throw Error('PRODUCTION_BUILD_IDENTITY_UNVERIFIED');
  const site=await read('/sites/'+SITE_ID);
  const id=site?.published_deploy?.id;
  if(site?.id!==SITE_ID||!validDeploy(id))throw Error('PUBLISHED_INCUMBENT_UNVERIFIED');
  const incumbent=await read('/deploys/'+id);
  if(incumbent?.id!==id||incumbent.site_id!==SITE_ID||incumbent.context!=='production'||
     incumbent.branch!=='main'||incumbent.state!=='ready'||!validSha(incumbent.commit_ref))
    throw Error('PUBLISHED_INCUMBENT_UNVERIFIED');
  // A missing/null/false provider lock is NOT equivalent to locked.
  if(incumbent.locked!==true)throw Error('PRODUCTION_AUTO_PUBLICATION_NOT_LOCKED');
  const again=await read('/sites/'+SITE_ID);
  if(again?.id!==SITE_ID||again.published_deploy?.id!==id)
    throw Error('PUBLISHED_INCUMBENT_CHANGED');
  return {deployId:id,incumbentSha:incumbent.commit_ref,buildSha:sha};
}

// Re-check the SAME locked incumbent after the build. An unlocked or changed
// pointer aborts before the provider is allowed to publish this build.
export async function guardedBuild(read,identity,runBuild) {
  const before=await verifyPublicationLock(read,identity);
  await runBuild();
  const after=await verifyPublicationLock(read,identity);
  if(after.deployId!==before.deployId||after.incumbentSha!==before.incumbentSha)
    throw Error('PUBLISHED_INCUMBENT_CHANGED_DURING_BUILD');
  return after;
}
function buildWithoutReadCredential(){
  const env={...process.env};
  delete env.NETLIFY_RELEASE_READ_TOKEN;
  return new Promise((resolve,reject)=>{
    const child=spawn('npm',['run','build'],{stdio:'inherit',env});
    child.once('error',reject);
    child.once('exit',(code,signal)=>code===0&&!signal?resolve():reject(Error('PRODUCTION_BUILD_FAILED')));
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const identity={context:process.env.CONTEXT,siteId:process.env.SITE_ID,branch:process.env.BRANCH,sha:process.env.COMMIT_REF};
    if(maintenanceActive()){
      // Operator keeps Netlify locked and confirms it independently before
      // publication. Closed sales alone never prove the provider lock.
      const run=process.env.NETLIFY_RELEASE_READ_TOKEN
        ?()=>guardedBuild(netlifyReader(process.env.NETLIFY_RELEASE_READ_TOKEN),identity,buildWithoutReadCredential)
        :buildWithoutReadCredential;
      await maintenanceBuild(identity,run);
      console.log('Maintenance candidate built; public sales verified closed before and after. No publication authorized.');
    }else{
      const result=await guardedBuild(netlifyReader(process.env.NETLIFY_RELEASE_READ_TOKEN),identity,buildWithoutReadCredential);
      console.log('Production publication lock verified:',result.deployId,result.incumbentSha);
    }
  }catch{
    // Do not print remote response bodies, request metadata, or credentials.
    console.error('BLOCKED: production build or publication-lock verification failed. Keep the incumbent serving; verify build results, provider lock and read-only credential before retrying.');
    process.exitCode=1;
  }
}


