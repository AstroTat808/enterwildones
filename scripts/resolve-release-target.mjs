import {appendFile} from 'node:fs/promises';
import {findCandidate,netlifyReader,verifyTarget} from '../netlify/functions/_release-target.mjs';
const read=netlifyReader(process.env.NETLIFY_RELEASE_READ_TOKEN);
const until=Date.now()+8*60*1000;
let result;
do{
  try{result=await verifyTarget(fetch,await findCandidate(read,process.env.GITHUB_SHA));break;}
  catch(e){
    if(!['EXACT_DEPLOY_NOT_READY','EXACT_RUNTIME_IDENTITY_UNAVAILABLE'].includes(e.message)||Date.now()>=until)throw e;
    await new Promise(r=>setTimeout(r,15000));
  }
}while(Date.now()<until);
if(!result)throw Error('EXACT_DEPLOY_NOT_READY');
await appendFile(process.env.GITHUB_OUTPUT,'base_url='+result.base+'\ndeploy_id='+result.deployId+'\n');
console.log('Verified exact production-context artifact',result.deployId,result.sha);
