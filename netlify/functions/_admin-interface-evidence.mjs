import { completeGithubListing } from './_commissioning-evidence.mjs';
export const ADMIN_INTERFACE_JOB = 'Release · Admin Interface QA';
const REPO = 'AstroTat808/enterwildones';
const API = 'https://api.github.com/repos/'+REPO+'/';
export async function readAdminInterfaceEvidence({sha,production,read=github}) {
  const unknown = reason => ({sha:sha||null,state:'unverified',reason,findings:[]});
  if(!production||! /^[a-f0-9]{40}$/.test(sha||''))return unknown('Exact published production SHA is unavailable.');
  try {
    const runs=await completeGithubListing(read,'actions/runs?event=push&head_sha='+sha,'workflow_runs');
    const run=runs.filter(x=>x.name==='Release Certification'&&x.head_sha===sha&&x.event==='push'&&x.head_branch==='main')
      .sort((a,b)=>Number(b.run_number)-Number(a.run_number))[0];
    if(!run)return unknown('No production certification run for this exact commit.');
    const jobs=await completeGithubListing(read,'actions/runs/'+run.id+'/jobs?filter=latest','jobs');
    const job=jobs.filter(x=>x.name===ADMIN_INTERFACE_JOB).sort((a,b)=>b.id-a.id)[0];
    if(!job)return unknown('Admin interface certification has not been recorded for this build.');
    const url='https://github.com/'+REPO+'/actions/runs/'+run.id+'/job/'+job.id;
    const state=job.status!=='completed'?'pending':job.conclusion==='success'?'passed':'failed';
    let findings=[],detailAvailable=true;
    if(state==='failed'){
      // Only annotations produced by our synthetic geometry suite are shown.
      // Never fetch arbitrary URLs or depend on contributor-provided link text.
      const match=String(job.check_run_url||'').match(/^https:\/\/api\.github\.com\/repos\/AstroTat808\/enterwildones\/check-runs\/([1-9][0-9]*)$/i);
      if(match){
        try{
          const rows=await read('check-runs/'+match[1]+'/annotations?per_page=100&page=1');
          if(!Array.isArray(rows))throw Error('Missing annotations');
          findings=rows.filter(x=>typeof x.message==='string'&&x.message.startsWith('ADMIN_INTERFACE_QA: '))
            .slice(0,40).map(x=>x.message.slice(20,820));
        }catch{detailAvailable=false;}
      }else detailAvailable=false;
    }
    return {sha,state,reason:state==='passed'?'Both browser engines and all configured viewports passed the synthetic admin suite.':state==='pending'?'The exact-build browser job has not finished.':'The exact-build admin QA job did not pass.',url,runId:run.id,checkedAt:job.completed_at||null,findings,detailAvailable};
  }catch{return unknown('GitHub certification evidence could not be verified.');}
}
async function github(path){
  const response=await fetch(API+path,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'enterwildones-admin-interface-health'},signal:AbortSignal.timeout(9000),redirect:'error'});
  if(!response.ok)throw Error('GitHub evidence unavailable');
  return response.json();
}

export const LOGO_INTEGRITY_JOB='Logo Integrity';
const MAX_LOGO_AGE_MS=36*60*60*1000;
export async function readLogoIntegrityEvidence({sha,production,read=github,now=Date.now()}){
 const unknown=reason=>({sha:sha||null,state:'unverified',reason,findings:[]});
 if(!production||! /^[a-f0-9]{40}$/.test(sha||''))return unknown('Exact published production SHA is unavailable.');
 try{
  const runs=await completeGithubListing(read,'actions/workflows/production-visual-qa.yml/runs?head_sha='+sha+'&branch=main','workflow_runs');
  const run=runs.filter(x=>x.name==='Production visual QA'&&x.head_branch==='main'&&x.head_sha===sha&&['push','schedule','workflow_dispatch'].includes(x.event)).sort((a,b)=>Number(b.run_number)-Number(a.run_number))[0];
  if(!run)return unknown('No daily or deployment logo integrity scan for the exact published commit.');
  const jobs=await completeGithubListing(read,'actions/runs/'+run.id+'/jobs?filter=latest','jobs');
  const job=jobs.filter(x=>x.name===LOGO_INTEGRITY_JOB).sort((a,b)=>b.id-a.id)[0];
  if(!job)return unknown('The latest production scan has not recorded a logo integrity job.');
  const checkedAt=job.completed_at||null, when=Date.parse(checkedAt);
  let state=job.status!=='completed'?'pending':job.conclusion==='success'?'passed':'failed';
  if(state==='passed'&&(!Number.isFinite(when)||when>now||now-when>MAX_LOGO_AGE_MS))state='stale';
  const url='https://github.com/'+REPO+'/actions/runs/'+run.id+'/job/'+job.id;
  let findings=[];
  if(state==='failed'){
   const match=String(job.check_run_url||'').match(/^https:\/\/api\.github\.com\/repos\/AstroTat808\/enterwildones\/check-runs\/([1-9][0-9]*)$/i);
   if(match)try{
    const rows=await read('check-runs/'+match[1]+'/annotations?per_page=100&page=1');
    if(Array.isArray(rows))findings=rows.filter(x=>typeof x.message==='string'&&x.message.startsWith('LOGO_INTEGRITY: ')).slice(0,40).map(x=>x.message.slice(16,816));
   }catch{}
  }
  return {sha,state,checkedAt,event:run.event,url,findings,reason:({passed:'Exact-production logo integrity scan passed. Public artwork and repository Wallet package verified.',failed:'Latest exact-production logo integrity job did not pass.',pending:'Latest exact-production logo scan is pending.',stale:'The last passing logo scan is more than 36 hours old or has an invalid timestamp.'})[state]};
 }catch{return unknown('Daily logo integrity evidence could not be verified.');}
}
