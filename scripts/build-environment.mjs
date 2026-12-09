// Allow only process infrastructure required by npm/node. Application settings,
// payment/email/database credentials, deployment context, injected npm settings,
// and arbitrary NODE_OPTIONS are never inherited by synthetic test processes.
const SAFE=new Set(['PATH','Path','HOME','USERPROFILE','SYSTEMROOT','SystemRoot','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL','COMSPEC','ComSpec','PATHEXT']);
export function buildTestEnv(source={}){
 const clean={};
 for(const key of SAFE)if(typeof source[key]==='string')clean[key]=source[key];
 return {...clean,CI:'true',TZ:'UTC',NODE_ENV:'test'};
}
export function releaseStamp(source={}){
 return source.NETLIFY==='true'&&source.CONTEXT==='production'&&/^[a-f0-9]{40}$/.test(source.COMMIT_REF||'')?source.COMMIT_REF:'';
}
