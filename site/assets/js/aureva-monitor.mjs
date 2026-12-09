// Aggregate-only display. The admin page's authenticated snapshot is reused;
// no guest identifiers, email, financial totals or tokens are rendered here.
export function monitorFields(snapshot){
  const c=snapshot?.command,cap=snapshot?.capacity;
  if(!c||!cap)return [];
  const n=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  return [['Recorded arrivals',n(c.checkedIn)],['Verified admissions',n(c.eligibleAdmissions)],['Arrival rate',n(c.checkinRate)===null?null:c.checkinRate+'%'],['VIP arrivals',n(c.vipCheckedIn)],['Active VIP guests',n(c.activeVip)],['Available admissions',cap.ready?n(cap.remaining):null],['Drink credits redeemed',c.drinkTotalsReady?n(c.drinkCreditsRedeemed):null],['Drink credits remaining',c.drinkTotalsReady?n(c.drinkCreditsRemaining):null],['Active wristbands',c.drinkTotalsReady?n(c.wristbandsActivated):null],['Late-stay arrivals',n(c.lateStayCheckedIn)],['Active late-stay guests',n(c.lateStayActive)],['Ticket records needing review',n(c.reviewTickets)]];
}
export function monitorFresh(snapshot,receivedAt,now,maxAge=75000){
  return Boolean(snapshot?.command&&snapshot?.capacity&&Number.isFinite(receivedAt)&&Number.isFinite(now)&&now>=receivedAt&&now-receivedAt<=maxAge);
}
