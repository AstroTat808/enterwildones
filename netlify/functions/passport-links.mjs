import {readVerifiedPassportSession} from './_passport-auth.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {json} from './_response.mjs';
import {normalizeLinks} from './_profile-links.mjs';
export default async req=>{
 try{
  const session=await readVerifiedPassportSession(req);
  if(!session)return json({error:'Sign in again.'},401);
  const id=session.userId,user=await blobStore(STORES.users).get(id,{type:'json'});
  if(user?.status!=='active'||user.userId!==id)return json({error:'Account unavailable.'},403);
  const store=blobStore('wildones-profile-links-v1');
  const read=()=>store.getWithMetadata(id,{type:'json',consistency:'strong'});
  if(req.method==='GET'){
   const current=await read();
   return json({links:current?.data?.links||{},version:current?.etag||'',userId:id});
  }
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site'||!/^application\/json\b/i.test(req.headers.get('content-type')||''))return json({error:'Reload Passport Settings.'},403);
  const body=await req.json().catch(()=>null);
  if(body?.userId!==id||typeof body.version!=='string')return json({error:'Reload this profile.'},409);
  let links;try{links=normalizeLinks(body.links)}catch(e){return json({error:'Check the HTTPS profile URL for '+e.message+'.'},400)}
  const result=await store.setJSON(id,{links,updatedAt:new Date().toISOString()},body.version?{onlyIfMatch:body.version}:{onlyIfNew:true});
  if(!result?.modified)return json({error:'Profile changed. Reopen Settings before saving.'},409);
  return json({ok:true});
 }catch{return json({error:'Links unavailable. Reopen Settings to verify.'},503)}
};
export const config={path:'/api/passport/links'};
