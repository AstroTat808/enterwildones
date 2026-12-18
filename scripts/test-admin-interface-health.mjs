import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readAdminInterfaceEvidence, ADMIN_INTERFACE_JOB, readLogoIntegrityEvidence, LOGO_INTEGRITY_JOB } from '../netlify/functions/_admin-interface-evidence.mjs';
import health,{readWalletLogoIntegrity} from '../netlify/functions/admin-interface-health.mjs';
import {PUBLIC_LOGOS,WALLET_LOGOS,inspectPng,opaqueBounds} from '../site/assets/js/logo-integrity.js';
import { createAdminSession } from '../netlify/functions/_admin-auth.mjs';
const sha='a'.repeat(40),other='b'.repeat(40);
const run={id:12,name:'Release Certification',head_sha:sha,head_branch:'main',event:'push',run_number:1};
const job={id:33,name:ADMIN_INTERFACE_JOB,status:'completed',conclusion:'success',check_run_url:'https://api.github.com/repos/AstroTat808/enterwildones/check-runs/33'};
const fixture=({runs=[run],jobs=[job],annotations=[],incomplete=false}={})=>async path=>{
 if(path.startsWith('actions/runs?'))return {total_count:incomplete?runs.length+1:runs.length,workflow_runs:runs};
 if(path.startsWith('actions/runs/12/jobs?'))return {total_count:jobs.length,jobs};
 if(path.startsWith('check-runs/33/annotations?'))return annotations;
 throw Error('Unexpected request '+path);
};
test('exact SHA production push certification only',async()=>{
 const result=await readAdminInterfaceEvidence({sha,production:true,read:fixture()});
 assert.equal(result.state,'passed');assert.equal(result.sha,sha);assert.match(result.url,/runs\/12\/job\/33$/);
 for(const bad of [{...run,head_sha:other},{...run,event:'pull_request'},{...run,head_branch:'feature'}]){
  assert.equal((await readAdminInterfaceEvidence({sha,production:true,read:fixture({runs:[bad]})})).state,'unverified');
 }
 assert.equal((await readAdminInterfaceEvidence({sha,production:true,read:fixture({incomplete:true})})).state,'unverified');
 assert.equal((await readAdminInterfaceEvidence({sha,production:false,read:()=>assert.fail('preview must not fetch')})).state,'unverified');
});
test('pending, failed, missing and unavailable evidence remain distinct',async()=>{
 assert.equal((await readAdminInterfaceEvidence({sha,production:true,read:fixture({jobs:[{...job,status:'in_progress',conclusion:null}]})})).state,'pending');
 const result=await readAdminInterfaceEvidence({sha,production:true,read:fixture({jobs:[{...job,conclusion:'failure'}],annotations:[{message:'ADMIN_INTERFACE_QA: Chromium /admin 320px overflow'},{message:'Unrelated message'}]})});
 assert.equal(result.state,'failed');assert.deepEqual(result.findings,['Chromium /admin 320px overflow']);
 assert.equal((await readAdminInterfaceEvidence({sha,production:true,read:fixture({jobs:[]})})).state,'unverified');
 assert.equal((await readAdminInterfaceEvidence({sha,production:true,read:()=>{throw Error('Offline')}})).state,'unverified');
});
test('Health requires production admin auth, permits GET only, inventories protected APIs without requesting them',async()=>{
 process.env.WILDONES_ADMIN_SESSION_SECRET='local-synthetic-test-secret';
 globalThis.Netlify={context:{deploy:{context:'production'}}};
 const cookie='wildones_admin='+createAdminSession(), url='https://enterwildones.com/admin/interface-health';
 assert.equal((await health(new Request(url))).status,401);
 assert.equal((await health(new Request(url,{headers:{cookie},method:'POST'}))).status,405);
 const response=await health(new Request(url,{headers:{cookie}}));
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/no-store/);
 const html=await response.text();
 assert.equal([...html.matchAll(/data-kind="api" data-health-path=/g)].length,7);
 assert.equal([...html.matchAll(/data-kind="protected"/g)].length,7);
 assert.doesNotMatch(html,/data-kind="protected" data-health-path/);
 assert.equal([...html.matchAll(/data-kind="logo" data-health-path=/g)].length,PUBLIC_LOGOS.length);
 assert.match(html,/data-kind="wallet-logo" data-health-path=/);
 assert.match(response.headers.get('content-security-policy'),/img-src 'self' blob:/);
 for(const endpoint of ['auth','applications','overview','operations','package-report','email-health','readiness','passport-cohort','legacy-migration','community-launch','request-archive','create-invites'])assert.ok(html.includes('/api/admin/'+endpoint),endpoint);
 const client=await readFile(new URL('../site/assets/js/admin-interface-health.js',import.meta.url),'utf8');
 assert.doesNotMatch(client,/method:\s*['"](?:POST|PUT|PATCH|DELETE)/);
 assert.equal((await health(new Request('https://preview.example.invalid/admin/interface-health',{headers:{cookie}}))).status,403);
 globalThis.Netlify.context.deploy.context='deploy-preview';
 assert.equal((await health(new Request(url,{headers:{cookie}}))).status,403);
});

test('logo inventory detects clipping and damaged artwork without sending requests',async()=>{
 const icon=WALLET_LOGOS[0],bytes=await readFile(new URL('../netlify/functions/wallet-assets/'+icon.name,import.meta.url));
 assert.equal(inspectPng(bytes,icon).width,29);
 const corrupt=Buffer.from(bytes);corrupt[corrupt.length-5]^=1;
 assert.throws(()=>inspectPng(corrupt,icon),/checksum|ending/);
 assert.throws(()=>inspectPng(bytes.subarray(0,bytes.length-6),icon),/Truncated|ending/);
 assert.throws(()=>inspectPng(bytes,{width:30,height:29}),/dimensions/);
 const rgba=new Uint8ClampedArray(5*5*4);rgba[(2*5+2)*4+3]=255;
 assert.deepEqual(opaqueBounds(rgba,5,5),{left:2,top:2,right:2,bottom:2});
 rgba[3]=255;assert.equal(opaqueBounds(rgba,5,5).left,0);
 assert.throws(()=>opaqueBounds(new Uint8ClampedArray(4),1,1),/no visible artwork/);
 const scan=await readWalletLogoIntegrity(async()=>{throw Object.assign(Error('missing'),{code:'ENOENT'});});
 assert.equal(scan.length,WALLET_LOGOS.length);assert.ok(scan.every(x=>x.state==='failed'));
});

test('daily logo evidence requires recent exact-production scan and fails closed',async()=>{
 const now=Date.parse('2026-12-18T19:00:00Z');
 const scan={...run,name:'Production visual QA',event:'schedule'};
 const logo={...job,name:LOGO_INTEGRITY_JOB,completed_at:'2026-12-18T14:20:00Z'};
 const read=({runs=[scan],jobs=[logo],annotations=[]}={})=>async path=>{
  if(path.startsWith('actions/workflows/production-visual-qa.yml/runs?'))return {total_count:runs.length,workflow_runs:runs};
  if(path.startsWith('actions/runs/12/jobs?'))return {total_count:jobs.length,jobs};
  if(path.startsWith('check-runs/33/annotations?'))return annotations;
  throw Error('Unexpected evidence path');
 };
 const verify=opts=>readLogoIntegrityEvidence({sha,production:true,now,read:read(opts)});
 assert.equal((await verify()).state,'passed');
 assert.equal((await verify({runs:[{...scan,head_sha:other}]})).state,'unverified');
 assert.equal((await verify({runs:[{...scan,event:'pull_request'}]})).state,'unverified');
 assert.equal((await verify({jobs:[{...logo,completed_at:'2026-12-16T14:20:00Z'}]})).state,'stale');
 assert.equal((await verify({jobs:[{...logo,status:'in_progress'}]})).state,'pending');
 const failed=await verify({jobs:[{...logo,conclusion:'failure'}],annotations:[{message:'LOGO_INTEGRITY: corrupt logo.png'},{message:'unrelated'}]});
 assert.equal(failed.state,'failed');assert.deepEqual(failed.findings,['corrupt logo.png']);
 assert.equal((await readLogoIntegrityEvidence({sha,production:false,read:()=>assert.fail('No production evidence for preview')})).state,'unverified');
});
