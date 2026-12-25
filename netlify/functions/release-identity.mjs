import {identity} from './_release-target.mjs';
import {PUBLISHED_BUILD_SHA} from './_published-build.mjs';
export default req=>{
  const i=identity(globalThis.Netlify?.context,PUBLISHED_BUILD_SHA);
  return Response.json(req.method==='GET'&&i?i:{error:'Production deploy identity unavailable.'},{status:req.method!=='GET'?405:i?200:403,headers:{'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
};
export const config={path:'/api/release-identity'};
