// A deliberately isolated qualification target, not a release authority.
// No raw API response, credential, or permission beyond site:read is returned.
export const SITE_ID='b7e6353b-4449-44ac-aad6-7187ca7b7830';
export const TEAM_ID='68a7955b624adb6abe7235f9';
const API='https://api.netlify.com/api/v1';
const validID=v=>typeof v==='string'&&/^[a-f0-9]{24}$/.test(v);
const validSHA=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const headers={'Cache-Control':'private, no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'};
const reply=(status,value)=>new Response(JSON.stringify(value),{status,headers});
const fail=code=>{throw Error(code);};
const safeErrors=new Set(['PROVIDER_READ_UNAVAILABLE','PROVIDER_RESPONSE_INVALID','PUBLISHED_POINTER_CHANGED','INCUMBENT_NOT_LOCKED']);

function projectDeploy(d){
  if(d?.site_id!==SITE_ID||!validID(d.id)||!validSHA(d.commit_ref)||
     d.context!=='production'||d.branch!=='main'||d.state!=='ready'||
     typeof d.locked!=='boolean')fail('PROVIDER_RESPONSE_INVALID');
  // Do not project commit messages, operators, names, access URLs, tokens,
  // build/form details, environment variables, or any raw provider payload.
  return {id:d.id,site_id:SITE_ID,commit_ref:d.commit_ref,context:'production',
    branch:'main',state:'ready',locked:d.locked};
}

export async function metadataEndpoint(req,context,fetcher=fetch){
  if(req.method!=='GET')return reply(405,{code:'GET_ONLY'});
  // Context must come from withNetlifySDKContext, never user headers/body.
  // The extension must be configured only on the one intended project.
  const team=context?.teamId??context?.accountId;
  if(team!==TEAM_ID||(context?.teamId&&context.teamId!==TEAM_ID)||
     (context?.accountId&&context.accountId!==TEAM_ID)||
     context?.siteId!==SITE_ID||typeof context?.auth?.netlifyToken!=='string'||
     !context.auth.netlifyToken.trim())return reply(403,{code:'AUTHENTICATED_TARGET_CONTEXT_REQUIRED'});

  const query=new URL(req.url).searchParams;
  const op=query.get('operation'),page=query.get('page');
  if(query.getAll('operation').length!==1||query.getAll('page').length>1||
     [...query.keys()].some(k=>k!=='operation'&&k!=='page')||
     (op==='incumbent'&&page!==null)||
     (op==='ready-page'&&!/^(?:[1-9]|10)$/.test(page??''))||
     !['incumbent','ready-page'].includes(op))return reply(400,{code:'UNSUPPORTED_READ'});

  // Only fixed provider URL and GET; redirect and timeout are fail-closed.
  // The installation token never leaves the SDK endpoint or enters a build.
  const read=async path=>{
    const response=await fetcher(API+path,{
      method:'GET',headers:{Authorization:'Bearer '+context.auth.netlifyToken,
        Accept:'application/json','Cache-Control':'no-cache'},cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(2500)
    });
    if(!response.ok)fail('PROVIDER_READ_UNAVAILABLE');
    return response.json();
  };
  const sitePath='/sites/'+SITE_ID;
  const identity=site=>{
    if(site?.id!==SITE_ID||!validID(site.published_deploy?.id)||
       (site.account_id!==undefined&&site.account_id!==TEAM_ID))fail('PROVIDER_RESPONSE_INVALID');
    return site.published_deploy.id;
  };
  try{
    if(op==='incumbent'){
      const id=identity(await read(sitePath));
      // Only a provider-supplied, previously verified published ID can be read.
      const deploy=projectDeploy(await read('/deploys/'+id));
      if(deploy.id!==id)fail('PROVIDER_RESPONSE_INVALID');
      if(identity(await read(sitePath))!==id)fail('PUBLISHED_POINTER_CHANGED');
      if(deploy.locked!==true)fail('INCUMBENT_NOT_LOCKED');
      return reply(200,{schema:1,qualificationOnly:true,observedAt:new Date().toISOString(),
        site:{id:SITE_ID,published_deploy:{id}},deploy});
    }
    // A bounded page preserves duplicates. Consumers must check every page
    // until the short final page and reject a full tenth page; never guess.
    const rows=await read(sitePath+'/deploys?production=true&branch=main&state=ready&per_page=100&page='+page);
    if(!Array.isArray(rows)||rows.length>100)fail('PROVIDER_RESPONSE_INVALID');
    const deploys=rows.map(projectDeploy);
    return reply(200,{schema:1,qualificationOnly:true,observedAt:new Date().toISOString(),
      page:Number(page),complete:rows.length<100,deploys});
  }catch(e){
    // Never propagate raw provider errors, response bodies or token values.
    const code=safeErrors.has(e?.message)?e.message:'PROVIDER_READ_UNAVAILABLE';
    return reply(409,{code});
  }
}
