import { isAdmin } from './_admin-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { historicalBlobKeys } from './_historical-ticket-audit.mjs';
import { STORES,eventKey } from './_stores.mjs';
import { listDrinkLedgers } from './_drink-ledger.mjs';
import { getAdmissionInventory,admissionCapacity } from './_admission-inventory.mjs';
import { currentTicketOffer,ticketPricingSchedule } from './_payments.mjs';
import { addonCatalog } from './_addons.mjs';
import { commandView,forecastView,financeRows,rosterCsv,financeCsv,csvResponse } from './_aureva-command.mjs';
import { runtimeEvent } from './_sales-control.mjs';
import { getEvent } from './_events.mjs';
import { json } from './_response.mjs';
import { AUREVA,buildAurevaInsights } from './_aureva-insights.mjs';

async function readRecords(storeName){
  const store=blobStore(storeName);
  const keys=(await historicalBlobKeys(store,AUREVA)).filter(key=>storeName!==STORES.payments||!key.slice(AUREVA.length+1).includes('/'));
  const result=new Array(keys.length);let cursor=0;
  await Promise.all(Array.from({length:Math.min(10,keys.length)},async()=>{
    while(cursor<keys.length){
      const index=cursor++,key=keys[index],record=await store.get(key,{type:'json'});
      if(!record||record.eventId!==AUREVA)throw new Error('Incomplete event snapshot.');
      if(storeName===STORES.payments&&(!record.paymentId||key!==eventKey(AUREVA,record.paymentId)))throw new Error('Noncanonical payment record.');
      result[index]=record;
    }
  }));
  return result;
}
export default async(req)=>{
  if(req.method!=='GET')return json({error:'Method not allowed.'},405);
  if(!isAdmin(req))return json({error:'Unauthorized.'},401);
  if(globalThis.Netlify?.context?.deploy?.context!=='production'||new URL(req.url).origin!=='https://enterwildones.com')
    return json({error:'Production only.'},403);
  const params=new URL(req.url).searchParams;
  const kind=params.get('export');
  if(kind!==null){
    if(params.getAll('export').length!==1||!['vip-roster','financial-reconciliation'].includes(kind))
      return json({error:'Unknown export.'},400);
    if(req.headers.get('X-Requested-With')!=='AurevaInsights'||(req.headers.has('Sec-Fetch-Site')&&req.headers.get('Sec-Fetch-Site')!=='same-origin'))
      return json({error:'Use the reporting dashboard.'},403);
  }
  try{
    const [tickets,payments,entitlements,applications,inventory,ledger]=await Promise.all([
      readRecords(STORES.tickets),readRecords(STORES.payments),readRecords(STORES.entitlements),readRecords(STORES.applications),
      getAdmissionInventory(AUREVA,{initialize:false}),
      listDrinkLedgers(AUREVA).then(ledgers=>({ledgers,ledgerAvailable:true})).catch(()=>({ledgers:[],ledgerAvailable:false}))
    ]);
    const event=await runtimeEvent(getEvent(AUREVA));
    const now=Date.now(),offer=currentTicketOffer(AUREVA,now);
    const snapshot=buildAurevaInsights({tickets,payments,entitlements,applications,...ledger,inventory:{...inventory,configuredCapacity:admissionCapacity(AUREVA)},offer,salesOpen:event.ticketSalesOpen,now});
    if(kind){
      const csv=kind==='vip-roster'?rosterCsv(snapshot):financeCsv(snapshot,financeRows(payments,tickets));
      console.info(JSON.stringify({action:'admin.report.generated',role:'admin',eventId:AUREVA,kind,snapshotUtc:snapshot.generatedAt}));
      return csvResponse(csv,kind,snapshot.generatedAt);
    }
    return json({...snapshot,eventTiming:{startsAt:event.startsAt,endsAt:event.endsAt,timezone:event.timezone},command:commandView({tickets,payments,entitlements,applications,...ledger,roster:snapshot.roster}),forecast:forecastView({capacity:snapshot.capacity,offer,schedule:ticketPricingSchedule(AUREVA),catalog:addonCatalog(AUREVA),revenue:snapshot.revenue,endsAt:event.endsAt,now})});
  }catch{
    // Never leak guest identities or provider errors in logs or responses.
    console.error('AUREVA insights snapshot incomplete.');
    return json({error:'Reporting records could not be verified. No current figures are available.'},503);
  }
};
export const config={path:'/api/admin/aureva-insights'};
