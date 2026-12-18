import {blobStore} from './_blob-store.mjs';
import {loginAddress,loginUser} from './_passport-auth.mjs';
import {accountAllowed,accountSecurityEnabled,credentialState} from './_password-store.mjs';
import {sha256,normalizedEmail} from './_stores.mjs';
import {identityApproval,pilotReady} from './_passport-cohort.mjs';

export const LOGIN_EVIDENCE_STORE='wildones-passport-login-evidence-v1';
const DAY=86400000;
const timestamp=value=>typeof value==='string'?Date.parse(value):NaN;
const recent=(value,now)=>Number.isFinite(timestamp(value))&&timestamp(value)<=now&&timestamp(value)>=now-DAY;
const version=address=>address?.version||'';
const addressHash=(user,address)=>sha256(normalizedEmail(address?.email||user.email));
const read=(store,key)=>store.get(key,{type:'json',consistency:'strong'});

// A record is valid only for the current verified address and credential version.
export function matchesLoginEvidence(evidence,user,address,credentialVersion,now=Date.now()){
 return Boolean(evidence?.id===user.userId&&evidence?.proof&&evidence.version===version(address)&&
  evidence.addressHash===addressHash(user,address)&&evidence.credentialVersion===credentialVersion&&
  recent(evidence.at,now)&&(!address||Number.isFinite(timestamp(address.changedAt))&&timestamp(address.changedAt)<=timestamp(evidence.at)));
}
export function matchesLegacyPilot(pilot,login,loaded,user,address,credentialVersion,now=Date.now()){
 return Boolean(address?.version&&credentialVersion===0&&pilot?.id===user.userId&&pilot.proof===identityApproval(user)&&
  pilotReady(pilot,login,loaded)&&recent(login.at,now)&&recent(loaded.at,now)&&
  Number.isFinite(timestamp(address.changedAt))&&timestamp(address.changedAt)<=timestamp(login.at));
}
async function current(user){
 if(!user||!await accountAllowed(user))return null;
 const address=await loginAddress(user.userId);
 if((await loginUser(address?.email||user.email))?.userId!==user.userId)return null;
 const credentialVersion=accountSecurityEnabled()?(await credentialState(user.userId)).version:0;
 return {address,credentialVersion};
}
// Called only after the single-use link and identity/credential checks succeed.
export async function recordVerifiedEmailLogin(user,token){
 try{
  const identity=await current(user);
  if(!identity||version(identity.address)!==(token.loginVersion||'')||identity.credentialVersion!==Number(token.credentialVersion||0))return null;
  const proof=sha256(token.tokenId),evidence={id:user.userId,version:version(identity.address),addressHash:addressHash(user,identity.address),credentialVersion:identity.credentialVersion,proof,at:new Date().toISOString()};
  await blobStore(LOGIN_EVIDENCE_STORE).setJSON(user.userId,evidence);
  return proof;
 }catch{console.warn('Verified email-login evidence unavailable');return null;}
}
export async function recordVerifiedPassportLoad(user,session){
 if(!session.emailProof)return;
 try{
  const identity=await current(user);
  if(!identity)return;
  const store=blobStore(LOGIN_EVIDENCE_STORE),evidence=await read(store,user.userId);
  if(evidence?.proof!==session.emailProof||!matchesLoginEvidence(evidence,user,identity.address,identity.credentialVersion))return;
  await store.setJSON('loaded/'+user.userId,{id:user.userId,proof:evidence.proof,at:new Date().toISOString()});
 }catch{console.warn('Verified Passport-load evidence unavailable');}
}
export async function verifiedRecentLogin(user){
 try{
  const identity=await current(user);
  if(!identity)return false;
  return matchesLoginEvidence(await read(blobStore(LOGIN_EVIDENCE_STORE),user.userId),user,identity.address,identity.credentialVersion);
 }catch{return false;}
}
export async function verifiedPilotLogin(user,pilot,login,loaded){
 try{
  const identity=await current(user);
  if(!identity?.address?.version||pilot?.id!==user.userId||pilot.proof!==identityApproval(user)||!pilotReady(pilot,login,loaded))return false;
  const store=blobStore(LOGIN_EVIDENCE_STORE);
  const [evidence,load]=await Promise.all([read(store,user.userId),read(store,'loaded/'+user.userId)]);
  if(matchesLoginEvidence(evidence,user,identity.address,identity.credentialVersion)&&load?.id===user.userId&&load.proof===evidence.proof&&recent(load.at,Date.now())&&timestamp(load.at)>=timestamp(evidence.at))return true;
  // Previous deployed code persisted authenticated login and subsequent Passport load.
  // Accept that legacy proof only while the verified address has remained unchanged.
  return matchesLegacyPilot(pilot,login,loaded,user,identity.address,identity.credentialVersion);
 }catch{return false;}
}
