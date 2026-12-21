// Read-only deployment identity. Never call a Netlify write API here.
export const SITE_ID='b7e6353b-4449-44ac-aad6-7187ca7b7830';
export const SITE_NAME='enterwildones';
export const CANONICAL='https://enterwildones.com';
export const validSha=s=>/^[a-f0-9]{40}$/.test(s||'');
export const validDeploy=s=>/^[a-f0-9]{24}$/.test(s||'');
export const permalink=id=>{if(!validDeploy(id))throw Error('INVALID_DEPLOY_ID');return 'https://'+id+'--'+SITE_NAME+'.netlify.app';};
export function identity(context,sha){
  const d=context?.deploy;
  if(context?.site?.id!==SITE_ID||d?.context!=='production'||!validDeploy(d.id)||!validSha(sha)||typeof d.published!=='boolean')return null;
  return {siteId:SITE_ID,deployId:d.id,sha,published:d.published,context:'production'};
}
export function selectCandidate(deploys,sha){
  if(!validSha(sha))throw Error('INVALID_SHA');
  const matches=deploys.filter(d=>d.site_id===SITE_ID&&d.context==='production'&&d.branch==='main'&&d.state==='ready'&&d.commit_ref===sha&&validDeploy(d.id));
  if(matches.length!==1)throw Error(matches.length?'AMBIGUOUS_EXACT_DEPLOY':'EXACT_DEPLOY_NOT_READY');
  return matches[0];
}
export function netlifyReader(token,fetcher=fetch){
  if(!token)throw Error('NETLIFY_RELEASE_READ_TOKEN_MISSING');
  return async path=>{
    if(!/^\/(?:sites|deploys)\/[a-z0-9-]+(?:\/deploys\?[a-z0-9_=&]+)?$/.test(path))throw Error('INVALID_PROVIDER_PATH');
    const r=await fetcher('https://api.netlify.com/api/v1'+path,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error('NETLIFY_READ_FAILED_'+r.status);
    return r.json();
  };
}
export async function findCandidate(read,sha){
  const rows=[];
  for(let page=1;page<=10;page++){
    const data=await read('/sites/'+SITE_ID+'/deploys?production=true&branch=main&state=ready&per_page=100&page='+page);
    if(!Array.isArray(data))throw Error('PROVIDER_RESPONSE_INVALID');
    rows.push(...data);
    if(data.length<100)return selectCandidate(rows,sha);
  }
  throw Error('PROVIDER_LIST_INCOMPLETE');
}
export async function verifyTarget(fetcher,candidate){
  const base=permalink(candidate.id);
  const r=await fetcher(base+'/api/release-identity',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('EXACT_RUNTIME_IDENTITY_UNAVAILABLE');
  const i=await r.json();
  if(i.siteId!==SITE_ID||i.deployId!==candidate.id||i.sha!==candidate.commit_ref||i.context!=='production'||typeof i.published!=='boolean')throw Error('EXACT_RUNTIME_IDENTITY_MISMATCH');
  return {base,...i};
}
