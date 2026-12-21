import { runtimeIdentity } from './_platform-evidence.mjs';
import { ORIGIN } from './_platform-evidence-policy.mjs';
// Exposes only public commit/deploy identity, not operational or customer data.
export default async(req,context)=>{
 const identity=runtimeIdentity(context?.deploy?context:globalThis.Netlify?.context);
 if(req.method!=='GET')return new Response(null,{status:405});
 if(new URL(req.url).origin!==ORIGIN||!identity)return new Response(null,{status:404});
 return Response.json(identity,{headers:{'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'}});
};
export const config={path:'/.well-known/wildones-release.json'};
