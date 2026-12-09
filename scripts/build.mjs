import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTestEnv, releaseStamp } from './build-environment.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const marker=new URL('../netlify/functions/_published-build.mjs',import.meta.url);
const inactive="export const PUBLISHED_BUILD_SHA = '';\n";
// Never leave a previously generated production marker active during tests,
// including after interrupted or failed local builds.
await writeFile(marker,inactive);
const cli=process.env.npm_execpath;
if(!cli||!resolve(cli).endsWith('npm-cli.js'))throw Error('Run this build through npm run build.');
const env=buildTestEnv(process.env);
for(const step of ['prepare-static','check','test']){
 console.log('[build] Starting '+step+' with isolated fixture environment.');
 const child=spawnSync(process.execPath,[resolve(cli),'run',step],{cwd:root,env,stdio:'inherit'});
 if(child.error||child.signal||child.status!==0){
   console.error('[build] '+step+' failed (exit '+String(child.status??'unknown')+'). Production marker remains inactive.');
   process.exitCode=child.status&&child.status>0?child.status:1;
   break;
 }
 console.log('[build] '+step+' passed.');
}
if(!process.exitCode){
 const sha=releaseStamp(process.env);
 await writeFile(marker,'export const PUBLISHED_BUILD_SHA = '+JSON.stringify(sha)+';\n');
 console.log('[build] All checks passed; '+(sha?'production release marker written.':'nonproduction marker remains inactive.'));
}
