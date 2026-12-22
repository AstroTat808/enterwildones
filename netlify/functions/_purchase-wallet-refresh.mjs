// Private provider snapshot registry, not a payment or entitlement ledger.
// All financial and entitlement decisions come from the authoritative sources.
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {STORES,eventKey} from './_stores.mjs';
import {getEvent} from './_events.mjs';
import {purchaseState} from './_purchase-records.mjs';
import {purchaseWalletModel} from './_purchase-wallet.mjs';
export const REFRESH_STORE='wildones-purchase-wallet-refresh';
export const validSerial=id=>typeof id==='string'&&/^document-[a-f0-9]{40}$/.test(id);
const sha=s=>createHash('sha256').update(s).digest('hex');
const digest=model=>sha(JSON.stringify(model));
const key=(provider,id)=>provider+'/'+id;
const readOptions={type:'json'};
const validDevice=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16,200}$/.test(s);
const validPush=s=>typeof s==='string'&&/^[a-fA-F0-9]{32,256}$/.test(s)&&s.length%2===0;
const registration=(device,serial)=>'device/'+sha(device)+'/'+serial;
const validTag=s=>typeof s==='string'&&/^\d{1,16}$/.test(s)&&Number.isSafeInteger(Number(s));
const secureEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const sameIdentity=(a,b)=>['eventId','ticketId','userId','kind','reference'].every(k=>a[k]===b[k]);
const noCache={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
const reply=(status,body=null,headers={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{...noCache,...(body===null?{}:{'Content-Type':'application/json'}),...headers}});

export function createWalletRefresh({store,read,stateFor=purchaseState,eventFor=getEvent,now=Date.now,sendApple,patchGoogle,signApple,passType,googleIdentity=null}){
 const get=k=>store.get(k,readOptions);
 const snapshot=(provider,id)=>get(key(provider,id));
 // Track only passes explicitly requested from an authenticated Passport.
 async function track(provider,identity,model){
   if(!['apple','google'].includes(provider)||!validSerial(model.id))throw Error('Invalid pass');
   const k=key(provider,model.id),tag=String(now());
   const item={...identity,id:model.id,provider,passType:provider==='apple'?passType:null,token:provider==='apple'?randomBytes(32).toString('hex'):null,googleIdentity:provider==='google'?googleIdentity:null,tag,model,hash:provider==='google'?null:digest(model)};
   await store.setJSON(k,item,{onlyIfNew:true});
   const record=await store.getWithMetadata(k,readOptions),saved=record?.data;
   if(!saved||saved.provider!==provider||!sameIdentity(saved,identity)||(provider==='apple'&&saved.passType!==passType)||(provider==='google'&&(!googleIdentity||saved.googleIdentity!==googleIdentity)))throw Error('Wallet ownership or provider changed');
   if(provider==='google'&&saved.hash!==null){
     if(!(await store.setJSON(k,{...saved,hash:null},{onlyIfMatch:record.etag})).modified)throw Error('Concurrent Wallet update');
   }
   return saved;
 }
 async function current(saved){
   const event=eventFor(saved.eventId);
   const [user,ticket]=await Promise.all([read(STORES.users,saved.userId),read(STORES.tickets,eventKey(saved.eventId,saved.ticketId))]);
   const model=event&&user?.userId===saved.userId&&user.status==='active'&&ticket?.userId===saved.userId&&ticket.ticketId===saved.ticketId&&ticket.eventId===saved.eventId&&!ticket.sandboxReconciliationId
     ?purchaseWalletModel(event,ticket,await stateFor(event,ticket,null,{read,liveOnly:true}),saved.kind,saved.reference):null;
   if(model?.id===saved.id)return model;
   // Do not continue displaying stale active benefits when entitlement,
   // identity or payment proof is no longer available. No QR is ever present.
   return {...saved.model,status:saved.kind==='vip'?'VIP no longer verified':'Payment status unavailable',
     benefits:[],netAmount:null,originalAmount:null,inactive:true,date:'See Passport',reference:'See Passport',link:'https://enterwildones.com/passport',
     note:'Reference only — not valid for admission. Sign in to Passport to review current verified status.'};
 }
 async function refreshApple(id){
   const k=key('apple',id);
   for(let tries=0;tries<3;tries++){
     const record=await store.getWithMetadata(k,readOptions),old=record?.data;
     if(!old||old.provider!=='apple'||old.passType!==passType)return null;
     const model=await current(old),hash=digest(model);
     if(hash===old.hash)return old;
     const next={...old,model,hash,tag:String(Math.max(now(),Number(old.tag)+1))};
     if((await store.setJSON(k,next,{onlyIfMatch:record.etag})).modified)return next;
   }
   throw Error('Concurrent wallet refresh');
 }
 const authorized=(req,saved)=>saved&&secureEqual(req.headers.get('authorization'), 'ApplePass '+saved.token);
 async function appleHandler(req){
   const url=new URL(req.url),prefix='/api/wallet/purchase-updates/v1/';
   if(!url.pathname.startsWith(prefix))return reply(404);
   const path=url.pathname.slice(prefix.length).split('/');
   try{
     if(path[0]==='devices'&&path[2]==='registrations'&&path[3]===passType&&validDevice(path[1])){
       const device=path[1];
       if(path.length===5&&validSerial(path[4])&&['POST','DELETE'].includes(req.method)){
         const serial=path[4],saved=await snapshot('apple',serial);
         if(!authorized(req,saved)||saved.passType!==passType)return reply(401);
         const k=registration(device,serial);
         if(req.method==='DELETE'){await store.delete(k);return reply(200);}
         if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply(415);
         if(Number(req.headers.get('content-length'))>1024)return reply(413);
         const body=await req.text();if(body.length>1024)return reply(413);
         let input;try{input=JSON.parse(body);}catch{return reply(400);}
         if(!validPush(input?.pushToken))return reply(400);
         const old=await get(k);
         if(!old){
           const list=await store.list({prefix:'device/'+sha(device)+'/'});
           if(list.blobs.length>=50)return reply(429);
         }
         const item={serial,pushToken:input.pushToken,notified:old?.pushToken===input.pushToken?old.notified:null};
         await store.setJSON(k,item);
         return reply(old?200:201);
       }
       // Apple's list endpoint uses the device-library identifier as the
       // device credential. The opaque device ID is hashed at rest.
       if(path.length===4&&req.method==='GET'){
         const since=url.searchParams.get('passesUpdatedSince');
         if(since!==null&&!validTag(since))return reply(400);
         const rows=(await store.list({prefix:'device/'+sha(device)+'/'})).blobs;
         if(rows.length>50)return reply(429);
         const serialNumbers=[];let last=Number(since||0);
         for(const row of rows){
           const reg=await get(row.key);if(!validSerial(reg?.serial)||!validPush(reg.pushToken)||row.key!==registration(device,reg.serial))continue;
           const saved=await snapshot('apple',reg.serial);
           if(saved?.passType===passType&&Number(saved.tag)>Number(since||0)){serialNumbers.push(saved.id);last=Math.max(last,Number(saved.tag));}
         }
         return serialNumbers.length?reply(200,{serialNumbers,lastUpdated:String(last)}):reply(204);
       }
     }
     if(path.length===3&&path[0]==='passes'&&path[1]===passType&&validSerial(path[2])&&req.method==='GET'){
       const saved=await snapshot('apple',path[2]);
       if(!authorized(req,saved)||saved.passType!==passType)return reply(401);
       const latest=await refreshApple(saved.id);if(!latest)return reply(503);
       return new Response(await signApple(latest.model,latest.token),{headers:{...noCache,'Content-Type':'application/vnd.apple.pkpass'}});
     }
     // Wallet's optional diagnostic endpoint: deliberately do not store client
     // log messages, which may include sensitive device or pass information.
     if(path.length===1&&path[0]==='log'&&req.method==='POST')return reply(200);
     return reply(404);
   }catch{return reply(503);}
 }
 async function sweep({limit=2,appleEnabled,googleEnabled}={}){
   // Bounded rotating sweep over explicit saved-pass registrations. The
   // cursor is operational metadata only; missing updates are retried on the
   // next cycle. Never scan customers or create passes from a payment alone.
   const stats={checked:0,changed:0,failed:0};
   async function rotate(prefix,process){
     const cursorKey='cursor/'+prefix.slice(0,-1),cursor=await get(cursorKey);
     const list=(await store.list({prefix})).blobs.map(x=>x.key).sort();
     const start=list.findIndex(k=>k>String(cursor?.last||''));
     const ordered=start<0?list:[...list.slice(start),...list.slice(0,start)];
     const batch=ordered.slice(0,limit);
     // Parallel only across different saved records; provider timeouts keep run bounded.
     await Promise.all(batch.map(async k=>{
       stats.checked++;
       try{if(await process(k))stats.changed++;}catch{stats.failed++;}
     }));
     if(batch.length)await store.setJSON(cursorKey,{last:batch.at(-1)});
   }
   await Promise.all([
     appleEnabled?rotate('device/',async k=>{
       const record=await store.getWithMetadata(k,readOptions),reg=record?.data;
       if(!validSerial(reg?.serial)||!validPush(reg.pushToken))return false;
       const latest=await refreshApple(reg.serial);
       if(!latest||latest.tag===reg.notified)return false;
       const result=await sendApple(reg.pushToken);
       // Never delete a subsequently replaced registration on a stale error.
       if(result==='invalid'){
         const current=await get(k);if(current?.pushToken===reg.pushToken)await store.setJSON(k,{...reg,pushToken:null,notified:null},{onlyIfMatch:record.etag});
         return true;
       }
       if(result!=='accepted')throw Error('Apple push unavailable');
       await store.setJSON(k,{...reg,notified:latest.tag},{onlyIfMatch:record.etag});return true;
     }):null,
     googleEnabled?rotate('google/',async k=>{
       const record=await store.getWithMetadata(k,readOptions),saved=record?.data;
       if(!saved||saved.provider!=='google'||!validSerial(saved.id)||!googleIdentity||saved.googleIdentity!==googleIdentity)return false;
       const model=await current(saved),hash=digest(model);
       if(hash===saved.hash)return false;
       await patchGoogle(model);
       await store.setJSON(k,{...saved,model,hash,tag:String(now())},{onlyIfMatch:record.etag});
       return true;
     }):null
   ]);
   return stats;
 }
 return {track,appleHandler,sweep};
}
