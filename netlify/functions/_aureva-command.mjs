import { AUREVA,refundHistory,drinkDetails } from './_aureva-insights.mjs';
import { canonicalPayments,netPaidCents,reviewRequired,paymentRevenueSummary,isLivePayment } from './_vip-reporting.mjs';
import { aurevaVipOffer,isAurevaVipBundle } from './_addons.mjs';
import { isVipUpgradePayment } from './_bundled-addons.mjs';

const ACTIVE=new Set(['paid','checked_in']);
const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
const test=p=>/^cs_test_/.test(String(p?.paymentId||''));
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
const group=(rows,key)=>{const map=new Map();for(const r of rows){if(!map.has(r[key]))map.set(r[key],[]);map.get(r[key]).push(r);}return map;};
const same=(p,t)=>p?.eventId===AUREVA&&p.ticketId===t.ticketId&&p.userId===t.userId;
const paid=p=>p?.status==='paid'&&isLivePayment(p)&&!reviewRequired(p)&&netPaidCents(p)>0;
function supports(p,ent){
  if(p.purchaseType==='addon'&&p.addonType===ent.addonType)return p.amountTotal===ent.priceCents;
  return Array.isArray(p.selectedAddons)&&p.selectedAddons.some(x=>x.addonType===ent.addonType&&x.priceCents===ent.priceCents&&
    (ent.addonType==='drink_package'?x.credits===ent.creditsPurchased:x.departureTime===ent.departureTime));
}
export function commandView({tickets=[],payments=[],entitlements=[],applications=[],ledgers=[],ledgerAvailable=false,roster=[]}){
  if([tickets,payments,entitlements,applications,ledgers].some(rows=>rows.some(r=>r?.eventId!==AUREVA)))throw new Error('Cross-realm command records.');
  const live=canonicalPayments(payments),byPayment=new Map(live.map(p=>[p.paymentId,p])),appMap=new Map(applications.map(a=>[a.applicationId,a])),byTicket=group(entitlements,'ticketId'),byLedger=group(ledgers,'ticketId');
  const active=tickets.filter(t=>t.eventId===AUREVA&&ACTIVE.has(t.status)&&!test(t)),byUser=group(active,'userId'),reviews=new Set(),guests=[],drinks=[],late=[],vipIds=new Set(roster.filter(r=>r.vipStatus==='active').map(r=>r.ticketId));
  const ledgerIssues=new Set();
  let ledgerReview=0;
  for(const t of active){
    const admission=byPayment.get(t.paymentId);
    if(!t.userId||byUser.get(t.userId)?.length!==1||(!(t.ticketSource==='comp'&&!t.paymentId)&&!(same(admission,t)&&paid(admission)&&admission.purchaseType==='admission'))){reviews.add(t.ticketId);if((byTicket.get(t.ticketId)||[]).some(x=>x.addonType==='drink_package'&&x.status==='active'))ledgerIssues.add(t.ticketId);continue;}
    const stamp=date(t.checkedInAt),checked=t.status==='checked_in'&&Boolean(stamp);
    if((t.status==='checked_in')!==Boolean(stamp)||Boolean(t.checkedInAt)&&!stamp)reviews.add(t.ticketId);
    const app=appMap.get(t.applicationId),guestName=app?.userId===t.userId?String(app.preferredName||app.fullName||'Guest').slice(0,120):'Identity unavailable';
    const guest={ticketId:t.ticketId,guestName,checkedIn:checked,checkedInAt:checked?stamp:null,vip:vipIds.has(t.ticketId)};guests.push(guest);
    const ents=byTicket.get(t.ticketId)||[];
    for(const type of ['drink_package','late_stay']){
      const found=ents.filter(x=>x.addonType===type);
      if(!found.length)continue;
      if(found.length!==1){reviews.add(t.ticketId);if(type==='drink_package')ledgerReview++;continue;}
      const ent=found[0];if(ent.status!=='active'){if(['disputed','refund_review','refund_pending'].includes(ent.status))reviews.add(t.ticketId);continue;}
      const p=byPayment.get(ent.paymentId);
      const refunded=p?.partialRefunds?.some(item=>item.status==='succeeded'&&item.addonType===type);
      if(refunded||!same(ent,t)||!same(p,t)||!paid(p)||!supports(p,ent)){reviews.add(t.ticketId);if(type==='drink_package')ledgerReview++;continue;}
      if(type==='late_stay'){
        if(!ent.departureTime){reviews.add(t.ticketId);continue;}
        late.push({...guest,departureTime:String(ent.departureTime).slice(0,40)});
      }else{
        const rows=byLedger.get(t.ticketId)||[],ledger=rows.length===1?rows[0]:null;
        const details=drinkDetails(ent,ledger,ledgerAvailable);
        if(!details?.ledgerVerified){ledgerReview++;reviews.add(t.ticketId);continue;}
        drinks.push({...guest,creditsPurchased:details.creditsPurchased,creditsRedeemed:details.creditsRedeemed,creditsRemaining:details.creditsRemaining,wristbandActivated:details.wristbandActivated,updatedAt:date(ledger.updatedAt)});
      }
    }
  }
  const ids=new Set(active.map(t=>t.ticketId));
  const orphanBenefits=entitlements.filter(x=>x.eventId===AUREVA&&x.status==='active'&&!test(x)&&!ids.has(x.ticketId)).length;
  ledgerReview+=ledgerIssues.size+entitlements.filter(x=>x.eventId===AUREVA&&x.addonType==='drink_package'&&x.status==='active'&&!test(x)&&!ids.has(x.ticketId)).length;
  const totalsReady=ledgerAvailable&&ledgerReview===0;
  const checked=guests.filter(x=>x.checkedIn),vipGuests=guests.filter(x=>x.vip);
  // A missing ledger blocks a drink total, not a paid VIP credential count.
  const recent=(rows,key)=>rows.filter(x=>x[key]).sort((a,b)=>Date.parse(b[key])-Date.parse(a[key])).slice(0,12);
  return {eligibleAdmissions:guests.length,checkedIn:checked.length,notCheckedIn:guests.length-checked.length,checkinRate:guests.length?Math.round(100*checked.length/guests.length):null,
    activeVip:vipGuests.length,vipCheckedIn:vipGuests.filter(x=>x.checkedIn).length,
    lateStayGuests:late.sort((a,b)=>a.guestName.localeCompare(b.guestName)),lateStayActive:late.length,lateStayCheckedIn:late.filter(x=>x.checkedIn).length,
    verifiedDrinkPackages:drinks.length,drinkLedgerReview:ledgerReview,drinkTotalsReady:totalsReady,
    wristbandsActivated:totalsReady?drinks.filter(x=>x.wristbandActivated).length:null,
    drinkCreditsPurchased:totalsReady?sum(drinks,'creditsPurchased'):null,drinkCreditsRedeemed:totalsReady?sum(drinks,'creditsRedeemed'):null,drinkCreditsRemaining:totalsReady?sum(drinks,'creditsRemaining'):null,
    reviewTickets:reviews.size,orphanBenefits,recentCheckins:recent(checked,'checkedInAt'),recentDrinkActivity:recent(drinks,'updatedAt')};
}
export function forecastView({capacity,offer,schedule,catalog,revenue,endsAt,now=Date.now()}){
  const unavailable=reason=>({available:false,reason,remaining:null,phases:[],currentNetCents:null,held:capacity?.held??null});
  if(!capacity?.ready||!safeInt(capacity.held)||!safeInt(capacity.remaining))return unavailable('Remaining admissions are not verified.');
  if(!Number.isFinite(Date.parse(endsAt))||now>=Date.parse(endsAt))return unavailable('The event has ended or its date is unavailable.');
  if(!schedule?.complete||!schedule.approvedAureva||!Array.isArray(schedule.phases)||!offer||!safeInt(offer.phase)||!safeInt(revenue?.totalNetRevenueCents))return unavailable('Approved release pricing or current receipts are unavailable.');
  const phases=schedule.phases.filter(p=>p.phase>=offer.phase&&safeInt(p.priceCents)&&p.priceCents>0).map(p=>({phase:p.phase,name:p.name,admissionPriceCents:p.priceCents,vipPriceCents:aurevaVipOffer(AUREVA,p.priceCents,catalog)?.priceCents??null,startsAt:p.startsAt||null,endsAt:p.endsAt||null}));
  if(!phases.length||phases[0].phase!==offer.phase||phases[0].admissionPriceCents!==offer.priceCents)return unavailable('Current release does not reconcile with the approved schedule.');
  return {available:true,reason:null,remaining:capacity.remaining,held:capacity.held,currentNetCents:revenue.totalNetRevenueCents,phases};
}
export function financeRows(payments,tickets){
  if([...payments,...tickets].some(row=>row?.eventId!==AUREVA))throw new Error('Cross-realm reconciliation.');
  canonicalPayments(payments); // Reject alternate sessions claiming the same intent.
  const byTicket=new Map(tickets.map(t=>[t.ticketId,t])),seen=new Set(),out=[];
  for(const p of payments){
    if(test(p))continue;
    if(!p.paymentId||seen.has(p.paymentId))throw new Error('Noncanonical financial export record.');
    seen.add(p.paymentId);
    const liveSession=/^cs_live_[A-Za-z0-9_]+$/.test(String(p.paymentId));
    const confirmed=isLivePayment(p),recognized=confirmed&&p.status==='paid'&&!reviewRequired(p);
    const hist=confirmed?refundHistory(p):null;
    const incompleteRefund=p.status==='refunded'&&hist?.settledRefundCents!==p.amountTotal;
    const sums=confirmed?paymentRevenueSummary([p]):{admissionRevenueCents:0,addonRevenueCents:0,refundedBundleAddonsCents:0};
    const ticket=byTicket.get(p.ticketId),matched=Boolean(ticket&&same(p,ticket)&&(p.purchaseType==='addon'||ticket.paymentId===p.paymentId));
    const category=isVipUpgradePayment(p)?'VIP upgrade':p.purchaseType==='addon'?'Individual add-on':isAurevaVipBundle(AUREVA,p.selectedAddons)?'VIP admission':'Admission';
    out.push({paymentId:liveSession?p.paymentId:null,providerIntent:/^pi_[A-Za-z0-9_]+$/.test(String(p.stripePaymentIntentId||''))?p.stripePaymentIntentId:null,ticketId:p.ticketId||null,
      category,tier:p.ticketTierName||null,status:p.status||null,currency:p.currency||null,matched,
      disposition:!liveSession?'unrecognized_session_review':confirmed?(reviewRequired(p)?'payment_review':recognized?'included':'settled_inactive'):(p.status==='duplicate_refunded'?'duplicate_refunded_excluded':'unconfirmed_review'),
      originalMinorUnits:safeInt(p.amountTotal)?p.amountTotal:null,originalCents:p.currency==='usd'&&safeInt(p.amountTotal)?p.amountTotal:null,settledRefundCents:incompleteRefund?null:hist?.settledRefundCents??null,refundUncertain:incompleteRefund||(hist?.refundAmountUncertain??true),
      itemRefundCents:sums.refundedBundleAddonsCents,admissionNetCents:sums.admissionRevenueCents,addonNetCents:sums.addonRevenueCents,
      netCents:sums.admissionRevenueCents+sums.addonRevenueCents,refundItems:hist?.refundItems||[],refundId:hist?.refundId||(/^re_[A-Za-z0-9_]+$/.test(String(p.refundId||''))?p.refundId:null),paidAt:date(p.paidAt),updatedAt:date(p.updatedAt)});
  }
  return out;
}
// Spreadsheet formula injection defense: quote every field; prefix formula-like
// cells even when hidden behind whitespace, Unicode format chars or controls.
export function csvCell(value){
  let s=value===null||value===undefined?'':String(value);
  s=s.replace(/\u0000/g,'');
  if(/^[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}
export function encodeCsv(headers,rows){return '\uFEFF'+[headers,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';}
const dollars=c=>safeInt(c)?String(BigInt(c)/100n)+'.'+String(c%100).padStart(2,'0'):null;
export function rosterCsv(snapshot){
  const header=['snapshot_utc','ticket_id','guest_name','email','vip_status','source','release','admission_status','checked_in','drink_status','ledger_verified','credits_purchased','credits_redeemed','credits_remaining','wristband_activated','late_stay_status','departure_hst','ledger_review','recorded_payment_and_refund_history_json'];
  return encodeCsv(header,snapshot.roster.map(r=>[snapshot.generatedAt,r.ticketId,r.guestName,r.email,r.vipStatus,r.source,r.release,r.ticketStatus,r.checkedIn,r.drink?.status,r.drink?.ledgerVerified,r.drink?.creditsPurchased,r.drink?.creditsRedeemed,r.drink?.creditsRemaining,r.drink?.wristbandActivated,r.lateStay?.status,r.lateStay?.departureTime,r.ledgerNeedsReview,JSON.stringify(r.payments)]));
}
export function financeCsv(snapshot,rows){
  const headers=['snapshot_utc','payment_id','payment_intent_id','ticket_id','order_type','original_release','payment_status','currency','ticket_identity_matched','reporting_disposition','original_order_minor_units','original_order_usd','recorded_settled_refunds_usd','refund_amount_uncertain','settled_item_refunds_usd','admission_net_usd','addon_net_usd','reported_net_usd','refund_id','item_refunds_json','paid_utc','updated_utc'];
  for(const [field,total] of [['netCents','totalNetRevenueCents'],['admissionNetCents','admissionRevenueCents'],['addonNetCents','addonRevenueCents']]){
    const amount=sum(rows,field);
    if(!safeInt(amount)||amount!==snapshot.revenue[total])throw new Error('Export does not reconcile to snapshot.');
  }
  return encodeCsv(headers,rows.map(r=>[snapshot.generatedAt,r.paymentId,r.providerIntent,r.ticketId,r.category,r.tier,r.status,r.currency,r.matched,r.disposition,r.originalMinorUnits,dollars(r.originalCents),dollars(r.settledRefundCents),r.refundUncertain,dollars(r.itemRefundCents),dollars(r.admissionNetCents),dollars(r.addonNetCents),dollars(r.netCents),r.refundId,JSON.stringify(r.refundItems),r.paidAt,r.updatedAt]));
}
export function csvResponse(csv,kind,generatedAt){
  const day=new Date(generatedAt).toISOString().slice(0,10);
  return new Response(csv,{status:200,headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="aureva-'+kind+'-'+day+'.csv"','Cache-Control':'no-store, private, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
}
