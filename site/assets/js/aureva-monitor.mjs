// Aggregate-only display. The admin page's authenticated snapshot is reused;
// no guest identifiers, email, financial totals or tokens are rendered here.
export function monitorFields(snapshot){
  const c=snapshot?.command,cap=snapshot?.capacity;
  if(!c||!cap)return [];
  const n=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  return [['Recorded arrivals',n(c.checkedIn)],['Verified admissions',n(c.eligibleAdmissions)],['Arrival rate',n(c.checkinRate)===null||c.checkinRate>100?null:c.checkinRate+'%'],['VIP arrivals',n(c.vipCheckedIn)],['Active VIP guests',n(c.activeVip)],['Available admissions',cap.ready===true?n(cap.remaining):null],['Drink credits redeemed',c.drinkTotalsReady===true?n(c.drinkCreditsRedeemed):null],['Drink credits remaining',c.drinkTotalsReady===true?n(c.drinkCreditsRemaining):null],['Active wristbands',c.drinkTotalsReady===true?n(c.wristbandsActivated):null],['Late-stay arrivals',n(c.lateStayCheckedIn)],['Active late-stay guests',n(c.lateStayActive)],['Ticket records needing review',n(c.reviewTickets)]];
}
export function monitorFresh(snapshot,receivedAt,now,maxAge=75000){
  return Boolean(snapshot?.command&&snapshot?.capacity&&Number.isFinite(receivedAt)&&Number.isFinite(now)&&now>=receivedAt&&now-receivedAt<=maxAge);
}

// A newly received response can still contain an old server snapshot.
export function currentSnapshot(snapshot,receivedAt,now,wallTime){
  const generated=Date.parse(snapshot?.generatedAt);
  return monitorFresh(snapshot,receivedAt,now)&&Number.isFinite(generated)&&
    Number.isFinite(wallTime)&&wallTime-generated<=75000&&generated-wallTime<=30000;
}

// Read-only live sales pulse. Ticket holds, complimentary admissions and
// sandbox records are never reported as verified active paid admissions.
export function salesPulse(snapshot,receivedAt,now,wallTime){
  const unavailable={fresh:false,timing:null,salesOpen:null,inventory:null,paid:null};
  if(snapshot?.eventId!=='aureva-2026'||!currentSnapshot(snapshot,receivedAt,now,wallTime))return unavailable;
  const timing=snapshot.eventTiming,start=Date.parse(timing?.startsAt),end=Date.parse(timing?.endsAt);
  let clock=null;
  if(timing?.timezone==='Pacific/Honolulu'&&Number.isFinite(start)&&Number.isFinite(end)&&end>start){
    const state=wallTime<start?'before':wallTime<end?'live':'ended';
    const seconds=state==='ended'?0:Math.ceil(((state==='before'?start:end)-wallTime)/1000);
    clock={state,startsAt:timing.startsAt,endsAt:timing.endsAt,parts:[Math.floor(seconds/86400),Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60]};
  }
  const result={...unavailable,fresh:true,timing:clock,salesOpen:typeof snapshot.salesOpen==='boolean'?snapshot.salesOpen:null};
  const c=snapshot.capacity,n=v=>Number.isSafeInteger(v)&&v>=0;
  if(c.ready!==true||!n(c.capacity)||c.capacity===0||c.databaseCapacity!==c.capacity||
    ![c.issued,c.held,c.remaining,c.occupiedTicketRecords,c.complimentaryOccupied,c.sandboxOccupied].every(n)||
    c.issued!==c.occupiedTicketRecords||c.issued+c.held+c.remaining!==c.capacity||
    c.complimentaryOccupied+c.sandboxOccupied>c.issued)return result;
  result.inventory={capacity:c.capacity,issued:c.issued,held:c.held,remaining:c.remaining};
  const rows=snapshot.tiers?.rows;
  if(snapshot.tiers?.unmatchedAdmissionOrders!==0||!Array.isArray(rows)||rows.length===0||
    !rows.every(row=>n(row?.activeAdmissions)))return result;
  const count=rows.reduce((sum,row)=>sum+row.activeAdmissions,0);
  const other=c.issued-c.complimentaryOccupied-c.sandboxOccupied-count;
  if(!n(count)||!n(other))return result;
  result.paid={count,capacity:c.capacity,complimentary:c.complimentaryOccupied,sandbox:c.sandboxOccupied,other};
  return result;
}

// Two mechanical, independent projections based on observed active paid
// admissions. They predict exhaustion of currently unheld inventory, NOT
// guaranteed sales, bank settlement or a change in the approved offer.
export function salesMomentum(snapshot,pulse){
  const result={revenue:null,velocity:null,projections:null,reason:'Current snapshot unavailable or expired.'};
  if(!pulse?.fresh)return result;
  const n=v=>Number.isSafeInteger(v)&&v>=0,r=snapshot?.revenue;
  if(r?.currency==='usd'&&[r.grossCents,r.admissionRevenueCents,r.addonRevenueCents,r.totalNetRevenueCents,r.unknownRefunds,r.reviewPayments].every(n)&&
     r.admissionRevenueCents+r.addonRevenueCents===r.totalNetRevenueCents&&r.totalNetRevenueCents<=r.grossCents){
    result.revenue={gross:r.grossCents,admissions:r.admissionRevenueCents,addons:r.addonRevenueCents,net:r.totalNetRevenueCents,unknownRefunds:r.unknownRefunds,review:r.reviewPayments};
  }
  const v=snapshot?.velocity,c=pulse.inventory,paid=pulse.paid;
  result.reason='Verified paid momentum unavailable; payment timestamps or inventory require review.';
  if(!paid||!c||v?.available!==true||![v.total,v.last24h,v.last7d].every(n)||v.total!==paid.count||v.last24h>v.last7d||v.last7d>v.total||
     typeof v.observed24h!=='boolean'||typeof v.observed7d!=='boolean'||v.observed7d&&!v.observed24h)return result;
  result.velocity={last24h:v.last24h,last7d:v.last7d,observed24h:v.observed24h,observed7d:v.observed7d};
  if(c.remaining===0){result.reason='No unheld admissions currently available; this does not establish a paid sellout.';return result;}
  if(pulse.salesOpen!==true){result.reason='Sales are locked or not verified open; sellout estimates paused.';return result;}
  const asOf=Date.parse(snapshot.generatedAt),start=Date.parse(pulse.timing?.startsAt);
  if(!Number.isFinite(asOf)||!Number.isFinite(start)||start<=asOf||pulse.timing?.state!=='before'){result.reason='Event deadline unavailable or already reached.';return result;}
  const day=86400000;
  const estimate=(count,days,observed,min)=>{
    if(!observed||count<min)return {state:'insufficient',at:null};
    const at=asOf+Math.ceil(c.remaining*days*day/count);
    if(!Number.isFinite(at)||at>start)return {state:'beyond',at:null};
    return {state:'estimated',at:new Date(at).toISOString()};
  };
  result.projections={recent:estimate(v.last24h,1,v.observed24h,3),baseline:estimate(v.last7d,7,v.observed7d,5)};
  result.reason='Estimates hold the observed pace and current unheld inventory constant, through event start. 24h requires a full observed day and 3 admissions; 7d requires a full observed week and 5. Holds, release prices, refunds and demand may change.';
  return result;
}
