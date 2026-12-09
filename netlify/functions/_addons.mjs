import { env } from './_env.mjs';
import { requireEvent } from './_events.mjs';

function prefix(eventId){requireEvent(eventId);return `WILDONES_${String(eventId).toUpperCase().replace(/[^A-Z0-9]/g,'_')}`;}
function cents(value){const n=Number(value);return Number.isInteger(n)&&n>=50?n:null;}
function integer(value,min=1,max=100){const n=Number(value);return Number.isInteger(n)&&n>=min&&n<=max?n:null;}
export function addonCatalog(eventId){const p=prefix(eventId);const drinkPrice=cents(env(`${p}_DRINK_PACKAGE_PRICE_CENTS`));const drinkCredits=integer(env(`${p}_DRINK_PACKAGE_CREDITS`),1,24);const latePrice=cents(env(`${p}_LATE_STAY_PRICE_CENTS`));const lateDeparture=String(env(`${p}_LATE_STAY_DEPARTURE_TIME`)||'').trim();const aureva=eventId==='aureva-2026';const correctDeparture=!aureva||lateDeparture==='10:00 AM';return [
  {addonType:'drink_package',name:'Drink Package',enabled:Boolean(drinkPrice&&drinkCredits),priceCents:drinkPrice,credits:drinkCredits,description:drinkCredits?`${drinkCredits} prepaid drink credits for the registered ticket holder.`:'Prepaid drink credits.'},
  {addonType:'late_stay',name:'Late Checkout / Car Camping',enabled:Boolean(latePrice&&lateDeparture&&correctDeparture),priceCents:latePrice,departureTime:lateDeparture,description:lateDeparture?(aureva?`Remain after AUREVA ends at 3:00 AM on Sunday, January 24, 2027, until ${lateDeparture} HST. Each person staying after 3:00 AM needs their own add-on.`:`Remain after the event until ${lateDeparture}. Each person staying late needs their own add-on.`):'Late-stay access.'}
];}
export function getAddon(eventId,addonType){return addonCatalog(eventId).find(x=>x.addonType===String(addonType||''))||null;}
export function publicAddon(addon){if(!addon)return null;return{addonType:addon.addonType,name:addon.name,enabled:addon.enabled,priceCents:addon.priceCents,credits:addon.credits||null,departureTime:addon.departureTime||null,description:addon.description};}

// VIP is a presentation of one admission plus the two existing entitlements,
// never another admission product, independent capacity or client-set price.
export function aurevaVipOffer(eventId, admissionPriceCents, catalog = null) {
  if (eventId !== 'aureva-2026' || !Number.isSafeInteger(admissionPriceCents) || admissionPriceCents < 50) return null;
  const items = catalog || addonCatalog(eventId);
  const drink = items.find(x => x.addonType === 'drink_package');
  const late = items.find(x => x.addonType === 'late_stay');
  if (!drink?.enabled || !late?.enabled || ![drink.priceCents, late.priceCents].every(n => Number.isSafeInteger(n) && n >= 50)) return null;
  const priceCents = admissionPriceCents + drink.priceCents + late.priceCents;
  if (!Number.isSafeInteger(priceCents)) return null;
  return { name: 'AUREVA VIP Pass', priceCents, admissionPriceCents, addonTypes: ['drink_package', 'late_stay'], drinkCredits: drink.credits, departureTime: late.departureTime };
}

export function isAurevaVipBundle(eventId, items = []) {
  return eventId === 'aureva-2026' && Array.isArray(items) && ['drink_package', 'late_stay'].every(type => items.some(item => item?.addonType === type));
}

// Upgrade only buys missing entitlements, never a second admission or a
// difference between the original and current admission release. Preserve
// historical refunded/disputed/unknown records for administrator review.
export function aurevaVipUpgrade(eventId, ticket, records, catalog = null, now = Date.now()) {
  if (eventId !== 'aureva-2026' || ticket?.eventId !== eventId || !['paid','checked_in'].includes(ticket.status) || !Array.isArray(records)) return null;
  const types = ['drink_package', 'late_stay'];
  const relevant = records.filter(r => r && types.includes(r.addonType));
  if (relevant.some(r => r.eventId !== eventId || r.ticketId !== ticket.ticketId || r.userId !== ticket.userId) || new Set(relevant.map(r=>r.addonType)).size !== relevant.length) return { state:'protected', priceCents:null, missing:[] };
  const active = relevant.filter(r=>r.status==='active');
  const missing = types.filter(type=>!active.some(r=>r.addonType===type));
  if (!missing.length) return { state:'complete', priceCents:0, missing:[] };
  if (relevant.some(r=>r.status!=='active')) return { state:'protected', priceCents:null, missing:[] };
  if (now >= Date.parse(requireEvent(eventId).endsAt)) return { state:'unavailable', priceCents:null, missing:[] };
  const items = catalog || addonCatalog(eventId);
  const selected = missing.map(type=>items.find(item=>item.addonType===type));
  if (selected.some(item=>!item?.enabled || !Number.isSafeInteger(item.priceCents) || item.priceCents<50)) return { state:'unavailable', priceCents:null, missing:[] };
  return { state:'available', priceCents:selected.reduce((sum,item)=>sum+item.priceCents,0), missing:selected.map(publicAddon) };
}
