import {addonCatalog,aurevaVipOffer} from './_addons.mjs';

// Read the same catalog used by public pricing and checkout. A VIP pass
// consumes one admission and includes both existing add-ons; no separate
// price variable, product inventory or fee is introduced here.
export function launchVipPricing(eventId,schedule,offer,catalog=addonCatalog(eventId)){
  if(eventId!=='aureva-2026')return {applicable:false,configured:false,current:null,phases:[]};
  const phases=Array.isArray(schedule?.phases)?schedule.phases:[];
  const eligible=Boolean(schedule?.complete&&offer&&phases.length===3&&phases.every((p,i)=>p.phase===i+1&&Number.isSafeInteger(p.priceCents)&&p.priceCents>0&&p.priceCents!==100));
  const drink=catalog.find(x=>x.addonType==='drink_package'),late=catalog.find(x=>x.addonType==='late_stay');
  const approvedComponents=drink?.enabled&&drink.priceCents===7500&&drink.credits===6&&late?.enabled&&late.priceCents===2500&&late.departureTime==='10:00 AM';
  const current=eligible&&approvedComponents?aurevaVipOffer(eventId,offer.priceCents,catalog):null;
  const priced=eligible&&approvedComponents?phases.map(p=>{
    const vip=aurevaVipOffer(eventId,p.priceCents,catalog);
    return vip?{phase:p.phase,releaseName:p.name,startsAt:p.startsAt,endsAt:p.endsAt,...vip}:null;
  }):[];
  const configured=Boolean(current&&priced.length===3&&priced.every(Boolean)&&priced.some(p=>p.phase===offer.phase&&p.priceCents===current.priceCents));
  return {applicable:true,configured,current:configured?{...current,phase:offer.phase,releaseName:offer.name,endsAt:offer.endsAt}:null,phases:configured?priced:[],reason:configured?null:'Verify the three approved admission releases, $75 drink package (6 credits), and $25 late checkout (10:00 AM HST).'};
}
