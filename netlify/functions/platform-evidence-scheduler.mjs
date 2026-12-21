import {runtimeIdentity,scanEvidence,saveEvidence} from './_platform-evidence.mjs';
// Existing Netlify scheduler/storage. No API writes, provider transactions,
// staff login, emails or automated approvals. Unknown observations are retained.
export default async(_req,context)=>{
 const runtime=context?.deploy?context:globalThis.Netlify?.context;
 if(runtime?.deploy?.context!=='production')return new Response('Production only',{status:403});
 const local=runtimeIdentity(runtime);
 try{await saveEvidence(await scanEvidence({local}));return new Response('Redacted evidence recorded');}
 catch{return new Response('Evidence unavailable; no certification issued',{status:503});}
};
// Poll ordinary publication; preserve daily scans and changes in CI decision.
export const config={schedule:'17 * * * *'};
