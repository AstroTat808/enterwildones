import {snapshot,runScheduled} from './admin-users.mjs';
import {blobStore} from './_blob-store.mjs';
import {accountSecurityEnabled} from './_password-store.mjs';
import {env} from './_env.mjs';
export default async()=>{
 if(globalThis.Netlify?.context?.deploy?.context!=='production'||!accountSecurityEnabled()||!env('RESEND_API_KEY')||!env('WILDONES_MARKETING_POSTAL_ADDRESS')||!env('WILDONES_ADMIN_SESSION_SECRET'))return new Response('Inactive');
 const store=blobStore('wildones-crm-v1');
 for await(const page of store.list({prefix:'schedule/',paginate:true})){
  for(const {key} of page.blobs){
   const job=await store.getWithMetadata(key,{type:'json'});
   if(job?.data.state!=='scheduled'||job.data.due>Date.now())continue;
   const s=await snapshot();
   if(s.missing.length)return new Response('Incomplete data',{status:503});
   await runScheduled(s,job);
   return new Response('Reviewed batch');
  }
 }
 return new Response('Idle');
};
export const config={schedule:'*/5 * * * *'};
