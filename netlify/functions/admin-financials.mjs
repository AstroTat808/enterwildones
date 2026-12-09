import { isAdmin } from './_admin-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { historicalBlobKeys } from './_historical-ticket-audit.mjs';
import { listEvents,CYCLE_ID } from './_events.mjs';
import { cycleFinancials } from './_cycle-financials.mjs';
import { json } from './_response.mjs';

const headers={'Cache-Control':'no-store, private, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff'};
async function realmPayments(eventId){
  const store=blobStore(STORES.payments);
  const keys=(await historicalBlobKeys(store,eventId)).filter(k=>!k.slice(eventId.length+1).includes('/'));
  const out=new Array(keys.length);
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(6,keys.length)},async()=>{
    while(cursor<keys.length){
      const i=cursor++,key=keys[i],p=await store.get(key,{type:'json'});
      if(!p||p.eventId!==eventId||!p.paymentId||key!==eventKey(eventId,p.paymentId))throw Error('Unverified canonical payment record');
      out[i]=p;
    }
  }));
  return out;
}
export default async(req)=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405,headers);
  if(!isAdmin(req))return json({error:'Unauthorized.'},401,headers);
  try{
    const events=listEvents({includeHidden:true}).filter(e=>e.cycleId===CYCLE_ID);
    const values=await Promise.all(events.map(async e=>[e.eventId,await realmPayments(e.eventId)]));
    return json(cycleFinancials(Object.fromEntries(values)),200,headers);
  }catch{
    console.error('Four Realms finance snapshot could not be reconciled.');
    return json({error:'Current cycle receipts could not be verified. No totals available.'},503,headers);
  }
};
export const config={path:'/api/admin/financials'};
