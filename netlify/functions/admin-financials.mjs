import { encodeCsv } from './_aureva-command.mjs';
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
  const url=new URL(req.url),params=url.searchParams;
  if(globalThis.Netlify?.context?.deploy?.context!=='production'||url.origin!=='https://enterwildones.com')
    return json({error:'Production only.'},403,headers);
  const exporting=params.has('export'),scope=params.get('realm')??'all';
  if([...params.keys()].some(k=>!['cycle','realm','export'].includes(k)||params.getAll(k).length!==1)||
      (params.get('cycle')??CYCLE_ID)!==CYCLE_ID||(!exporting&&params.has('realm'))||
      (exporting&&params.get('export')!=='receipts'))return json({error:'Unknown reporting scope.'},400,headers);
  if(exporting&&(req.headers.get('X-Requested-With')!=='CycleFinancials'||
      (req.headers.has('Sec-Fetch-Site')&&req.headers.get('Sec-Fetch-Site')!=='same-origin')))
    return json({error:'Use the financial dashboard.'},403,headers);
  try{
    const events=listEvents({includeHidden:true}).filter(e=>e.cycleId===CYCLE_ID);
    if(scope!=='all'&&!events.some(e=>e.eventId===scope))return json({error:'Unknown realm.'},400,headers);
    const values=await Promise.all(events.map(async e=>[e.eventId,await realmPayments(e.eventId)]));
    const snapshot=cycleFinancials(Object.fromEntries(values));
    if(!exporting)return json(snapshot,200,headers);
    const rows=snapshot.realms.filter(r=>scope==='all'||r.eventId===scope);
    const fields=['grossCents','settledRefundCents','unknownRefunds','recordedNetCents','admissionRevenueCents','addonRevenueCents','vipNetCents','vipUpgradeNetCents','recognizedPayments','reviewExcluded','pendingExcluded','sandboxExcluded','duplicateRefunded'];
    const csv=encodeCsv(['snapshot_utc','source','cycle_id','event_id','currency',...fields],
      rows.map(r=>[snapshot.generatedAt,snapshot.source,CYCLE_ID,r.eventId,snapshot.currency,...fields.map(k=>r[k])]));
    console.info(JSON.stringify({action:'admin.receipts.generated',role:'admin',cycleId:CYCLE_ID,scope,snapshotUtc:snapshot.generatedAt}));
    return new Response(csv,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="receipts-'+scope+'-'+snapshot.generatedAt.slice(0,10)+'.csv"','Referrer-Policy':'no-referrer'}});
  }catch{
    console.error('Four Realms finance snapshot could not be reconciled.');
    return json({error:'Current cycle receipts could not be verified. No totals available.'},503,headers);
  }
};
export const config={path:'/api/admin/financials'};
