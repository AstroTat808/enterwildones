import {sha256} from './_stores.mjs';

export function invitationReport(eventId,ids,mail,tickets){
 const cohort=new Set(ids), recipients=new Map(),payments=new Set(),buyers=new Set();
 const totals={accepted:0,delivered:0,failed:0,tickets:0,buyers:0,cents:0,missingPrices:0,rate:null};
 for(const m of mail){
  if(m?.eventId!==eventId||m.kind!=='cohort_aureva'||!cohort.has(m.sourceId))continue;
  if(['bounced','failed','api_failed','suppressed','complained'].includes(m.status))totals.failed++;
  if(!m.providerId)continue;
  totals.accepted++;
  if(m.status!=='delivered')continue;
  totals.delivered++;
  const at=Date.parse(m.lastEventAt);
  if(Number.isFinite(at))recipients.set(m.sourceId,at);
 }
 for(const t of tickets){
  const delivered=recipients.get(t.userId);
  if(delivered===undefined||t.eventId!==eventId||t.ticketSource!=='stripe'||
     !['paid','checked_in'].includes(t.status)||!String(t.paymentId).startsWith('cs_live_')||
     !(Date.parse(t.issuedAt)>delivered)||payments.has(t.paymentId)||
     t.invitationId!=='community_'+sha256(eventId+'|'+t.userId).slice(0,32))continue;
  payments.add(t.paymentId);
  buyers.add(t.userId);
  totals.tickets++;
  if(Number.isSafeInteger(t.ticketPriceCents)&&t.ticketPriceCents>=0)totals.cents+=t.ticketPriceCents;
  else totals.missingPrices++;
 }
 totals.buyers=buyers.size;
 if(totals.delivered)totals.rate=+(100*buyers.size/totals.delivered).toFixed(1);
 return totals;
}
