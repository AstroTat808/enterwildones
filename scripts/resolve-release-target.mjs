import {maintenanceActive,maintenanceTarget,maintenanceProviderTarget} from '../netlify/functions/_maintenance-release.mjs';
import {appendFile} from 'node:fs/promises';
import {verifyPublicationLock} from './production-publication-guard.mjs';
import {findCandidate,netlifyReader,verifyTarget} from '../netlify/functions/_release-target.mjs';
import {resolvePublishedQaTarget} from './resolve-published-qa-target.mjs';
if(process.argv[2]==='--observe'){
  // Separate mode deliberately never sets the production resolver outputs.
  const {nativeObservation}=await import('../netlify/functions/_deployment-center.mjs');
  const result=await nativeObservation(process.env.REVISION,process.env.GH_TOKEN,fetch,process.env.GITHUB_EVENT_NAME==='pull_request');
  const summary=[
    '## Enter Wild Ones · read-only deployment checks',
    'Commit `'+result.sha+'`','',
    '| Observation | Result |','| --- | --- |',
    '| Netlify GitHub App rules | '+result.app.status+' |',
    '| Linked deployment | '+(result.app.deployId||'unverified')+' |',
    '| AUREVA public sales | '+result.sales+' |',
    '| First Light $55 USD | '+(result.offer===true?'verified':result.offer===false?'mismatch':'unverified')+' |',
    '',result.app.reason,'',
    '**Publication remains on hold.** This report cannot verify the production lock, full deployment history, protected grant or owner approval.'
  ].join('\n');
  await appendFile(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  console.log(summary);
}else if(process.argv.length===2){
  if(process.env.GITHUB_EVENT_NAME==='schedule'){
    const result=await resolvePublishedQaTarget({event:process.env.GITHUB_EVENT_NAME,ref:process.env.GITHUB_REF,sha:process.env.GITHUB_SHA,read:netlifyReader(process.env.NETLIFY_RELEASE_READ_TOKEN)});
    await appendFile(process.env.GITHUB_OUTPUT,'base_url='+result.base+'\ndeploy_id='+result.deployId+'\n');
    console.log('Verified exact locked published artifact for scheduled QA only',result.deployId,result.sha);
  }else if(maintenanceActive()){
    const token=process.env.NETLIFY_RELEASE_READ_TOKEN;
    let result;
    if(token?.trim()){
      result=await maintenanceProviderTarget({sha:process.env.GITHUB_SHA,read:netlifyReader(token),verifyLock:verifyPublicationLock});
    }else{
      const {nativeObservation}=await import('../netlify/functions/_deployment-center.mjs');
      result=await maintenanceTarget({sha:process.env.GITHUB_SHA,
        observe:sha=>nativeObservation(sha,process.env.GH_TOKEN),
        verify:candidate=>verifyTarget(fetch,candidate)});
    }
    await appendFile(process.env.GITHUB_OUTPUT,'base_url='+result.base+'\ndeploy_id='+result.deployId+'\n');
    console.log('Verified exact maintenance production-context artifact',result.deployId,result.sha);
  }else{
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
  }
}else throw Error('UNKNOWN_RESOLVER_MODE');

