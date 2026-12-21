import {readVerifiedPassportSession} from './_passport-auth.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {json} from './_response.mjs';
import {validateProfile} from './_member-profile.mjs';
export default async req=>{
 try{
  const session=await readVerifiedPassportSession(req);
  if(!session)return json({error:'Sign in again.'},401);
  const id=session.userId,u=await blobStore(STORES.users).get(id,{type:'json'});
  if(!u||u.userId!==id||u.status!=='active')return json({error:'Account unavailable.'},403);
  const store=blobStore('wildones-member-profile-v1');
  const old=await store.getWithMetadata(id,{type:'json',consistency:'strong'});
  const version=old?.etag||'';
  if(req.method==='GET')return json({id,version,birthday:old?.data.birthday||'',photo:old?.data.photo||''});
  if(req.method!=='POST')return json({error:'Method unavailable.'},405);
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site'||!/^application\/json\b/i.test(req.headers.get('content-type')||''))return json({error:'Reload Settings.'},403);
  const raw=await req.text();if(raw.length>351000)return json({error:'Image too large.'},413);
  let b,clean;try{b=JSON.parse(raw);clean=validateProfile(b)}catch{return json({error:'Check your photo and birthday.'},400)}
  if(id!==b.id||version!==b.version)return json({error:'Profile changed. Reopen Settings.'},409);
  const result=await store.setJSON(id,{birthday:clean.birthday,photo:clean.photo??old?.data.photo??'',updatedAt:new Date().toISOString()},old?{onlyIfMatch:version}:{onlyIfNew:true});
  return result?.modified?json({ok:true}):json({error:'Profile changed. Reopen Settings.'},409);
 }catch{return json({error:'Reopen Settings to check your profile.'},503)}
};
export const config={path:'/api/passport/profile'};
