// Read-only identity inspection and create-only repair. Never writes a user,
// application, ticket, invitation, payment, entitlement or waiver.
import { blobStore } from './_blob-store.mjs';
import { listEvents } from './_events.mjs';
import { STORES,emailIndexKey,eventKey,normalizedEmail,normalizedPhone,phoneIndexKey,sha256,userKey } from './_stores.mjs';
const validId = value => typeof value==='string' && /^usr_[a-f0-9]{32}$/.test(value);
export function validPassportEmail(value) {
  return typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
const read = (store,key) => store.get(key,{type:'json',consistency:'strong'});
export async function inspectPassportIdentity(value) {
  const email=normalizedEmail(value);
  if(!validPassportEmail(email))throw new Error('Invalid email address.');
  const canonicalId='usr_'+sha256(email).slice(0,32);
  const users=blobStore(STORES.users),indexes=blobStore(STORES.userIndexes),apps=blobStore(STORES.applications);
  const [index,canonical]=await Promise.all([read(indexes,emailIndexKey(email)),read(users,userKey(canonicalId))]);
  const appKeys=listEvents({includeHidden:true}).flatMap(event=>['app_','pub_'].map(prefix=>{
    const id=prefix+sha256(event.eventId+'|'+email).slice(0,32);
    return {eventId:event.eventId,id,key:eventKey(event.eventId,id)};
  }));
  const applications=(await Promise.all(appKeys.map(async key=>({key,record:await read(apps,key.key)})))).filter(x=>x.record!==null&&x.record!==undefined);
  const result={email,canonicalId,indexPresent:index!=null,userId:null,userStatus:null,
    applicationCount:applications.length,matchingApplications:0,phoneIndex:'not_checked',repairable:false,status:'unverified'};
  if(index!=null&&!validId(index.userId))return {...result,status:'invalid_email_index'};
  // Do not redirect an existing index, even if a different candidate exists.
  if(index!=null&&index.userId!==canonicalId&&canonical!=null)return {...result,status:'conflicting_user_records'};
  const id=index?.userId||canonicalId;
  const user=id===canonicalId?canonical:await read(users,userKey(id));
  if(!user)return {...result,userId:id,status:index!=null?'indexed_user_missing':'canonical_user_missing'};
  result.userId=id;
  result.userStatus=typeof user.status==='string'&&['active','inactive','disabled','suspended'].includes(user.status)?user.status:'unknown';
  if(user.userId!==id)return {...result,status:'user_identity_mismatch'};
  // A verified change of login preserves the original identity, address and
  // historical records. Treat the new login-only index as a separate credential.
  if(index?.loginOnly===true&&user.email!==email){
    const login=await read(blobStore('wildones-login-address'),id);
    const original=await read(indexes,emailIndexKey(user.email));
    const phone=normalizedPhone(user.phone);
    if(login?.email!==email||!login.version||original?.userId!==id||user.status!=='active'||!/^\d{10}$/.test(phone))
      return {...result,status:'login_alias_conflict'};
    const phoneRef=await read(indexes,phoneIndexKey(phone));
    result.phoneIndex=phoneRef==null?'missing':phoneRef.userId===id?'matches':'conflict';
    if(result.phoneIndex!=='matches')return {...result,status:'login_alias_conflict'};
    return {...result,status:'verified_login_alias'};
  }
  if(normalizedEmail(user.email)!==email||user.email!==email)return {...result,status:'user_identity_mismatch'};
  if(user.status!=='active')return {...result,status:'inactive_user'};
  const phone=normalizedPhone(user.phone);
  if(!/^\d{10}$/.test(phone))return {...result,status:'invalid_stored_phone'};
  const phoneRef=await read(indexes,phoneIndexKey(phone));
  result.phoneIndex=phoneRef==null?'missing':phoneRef.userId===id?'matches':'conflict';
  for(const {key,record} of applications){
    if(record.applicationId!==key.id||record.eventId!==key.eventId||
      record.userId!==id||normalizedEmail(record.email)!==email||normalizedPhone(record.phone)!==phone)
      return {...result,status:'historical_application_conflict'};
    result.matchingApplications++;
  }
  if(result.phoneIndex==='conflict')return {...result,status:'phone_index_conflict'};
  if(index!=null)return {...result,status:'email_index_healthy'};
  // Missing index recovery is permitted only for the deterministic original
  // user, with corroboration from a matching phone index and application.
  if(result.phoneIndex!=='matches'||result.matchingApplications<1)
    return {...result,status:'insufficient_identity_evidence'};
  return {...result,status:'missing_email_index',repairable:true};
}
export async function repairPassportEmailIndex({email,expectedUserId,audit}) {
  const current=await inspectPassportIdentity(email);
  if(!current.repairable||current.userId!==expectedUserId||typeof audit!=='function')
    return {ok:false,status:'repair_precondition_changed',inspection:current};
  const indexes=blobStore(STORES.userIndexes);
  await audit('passport.identity_repair_requested',current);
  const result=await indexes.setJSON(emailIndexKey(current.email),{userId:current.userId,createdAt:new Date().toISOString()},{onlyIfNew:true});
  if(result?.modified!==true){
    await audit('passport.identity_repair_conflict',current);
    return {ok:false,status:'concurrent_index_change',inspection:await inspectPassportIdentity(email)};
  }
  const verified=await inspectPassportIdentity(email);
  if(verified.status!=='email_index_healthy'||verified.userId!==current.userId)
    throw new Error('Index write requires administrator reconciliation.');
  await audit('passport.identity_repair_verified',verified);
  return {ok:true,status:'email_index_repaired',inspection:verified};
}
