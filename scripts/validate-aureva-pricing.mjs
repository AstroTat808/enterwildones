import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { requireEvent } from '../netlify/functions/_events.mjs';
import { ticketPricingSchedule, currentTicketOffer } from '../netlify/functions/_payments.mjs';
import publicPricing from '../netlify/functions/public-pricing.mjs';
const eventId='aureva-2026',event=requireEvent(eventId);
assert.equal(event.year,2027);
assert.equal(event.startsAt,'2027-01-23T19:00:00-10:00');
assert.equal(event.endsAt,'2027-01-24T03:00:00-10:00');
assert.equal(event.ticketSalesOpen,false,'Pricing changes must not open sales');
const prefix='WILDONES_AUREVA_2026_';
const values={
  TICKET_PHASE1_NAME:'FIRST LIGHT RELEASE',TICKET_PHASE1_PRICE_CENTS:'5500',TICKET_PHASE1_ENDS_AT:'2027-01-10T00:00:00-10:00',
  TICKET_PHASE2_NAME:'FULL RADIANCE',TICKET_PHASE2_PRICE_CENTS:'6500',TICKET_PHASE2_ENDS_AT:'2027-01-17T00:00:00-10:00',
  TICKET_PHASE3_NAME:'ZENITH',TICKET_PHASE3_PRICE_CENTS:'7500',TICKET_PRICE_CENTS:'',
  DRINK_PACKAGE_PRICE_CENTS:'7500',DRINK_PACKAGE_CREDITS:'6',LATE_STAY_PRICE_CENTS:'2500',LATE_STAY_DEPARTURE_TIME:'10:00 AM'
};
const old=new Map(Object.keys(values).map(k=>[prefix+k,process.env[prefix+k]]));
const set=(k,v)=>{process.env[prefix+k]=v};
const restore=()=>{for(const [k,v] of Object.entries(values))set(k,v)};
const offer=iso=>currentTicketOffer(eventId,Date.parse(iso));
const getPublic=async()=>{
  const r=await publicPricing(new Request('https://enterwildones.com/api/public/pricing?event=aureva'));
  assert.equal(r.status,200);return r.json();
};
try{
  restore();
  assert.equal(ticketPricingSchedule(eventId).complete,true);
  const boundaries=[
    ['2027-01-09T23:59:59.999-10:00',1,'FIRST LIGHT RELEASE',5500,6500],
    ['2027-01-10T00:00:00.000-10:00',2,'FULL RADIANCE',6500,7500],
    ['2027-01-16T23:59:59.999-10:00',2,'FULL RADIANCE',6500,7500],
    ['2027-01-17T00:00:00.000-10:00',3,'ZENITH',7500,null],
    ['2027-01-23T19:00:00.000-10:00',3,'ZENITH',7500,null]
  ];
  for(const [date,phase,name,price,next] of boundaries){
    const actual=offer(date);assert.ok(actual,date);
    assert.equal(actual.phase,phase,date);assert.equal(actual.name,name,date);
    assert.equal(actual.priceCents,price,date);assert.equal(actual.next?.priceCents??null,next,date);
    assert.equal(actual.priceCents+7500+2500,price+10000,date);
  }
  const valid=await getPublic();assert.deepEqual(valid.phases.map(x=>x.priceCents),[5500,6500,7500]);
  assert.equal(valid.scheduleComplete,true);assert.equal(valid.salesOpen,false);
  assert.equal(valid.addons.find(x=>x.addonType==='drink_package')?.priceCents,7500);
  assert.equal(valid.addons.find(x=>x.addonType==='drink_package')?.credits,6);
  assert.equal(valid.addons.find(x=>x.addonType==='late_stay')?.priceCents,2500);
  assert.equal(valid.addons.find(x=>x.addonType==='late_stay')?.departureTime,'10:00 AM');
  for(const [key,value] of [
    ['TICKET_PHASE1_PRICE_CENTS','3500'],['TICKET_PHASE2_PRICE_CENTS','7000'],
    ['TICKET_PHASE2_PRICE_CENTS','5500'],['TICKET_PHASE3_PRICE_CENTS','8500'],
    ['TICKET_PHASE3_PRICE_CENTS',''],['TICKET_PHASE3_NAME',''],
    ['TICKET_PHASE3_NAME','UNAPPROVED'],['TICKET_PHASE1_ENDS_AT','2026-10-16T00:00:00-10:00'],
    ['TICKET_PHASE2_ENDS_AT','2027-01-16T00:00:00-10:00'],['TICKET_PHASE2_ENDS_AT','']
  ]){
    restore();set(key,value);assert.equal(ticketPricingSchedule(eventId).complete,false,key);
    assert.equal(offer('2027-01-10T00:00:00-10:00'),null,key);
    const invalid=await getPublic();assert.equal(invalid.phases.length,0,key);
    assert.equal(invalid.current,null,key);assert.equal(invalid.salesOpen,false,key);
  }
  restore();for(const key of Object.keys(values).filter(x=>x.startsWith('TICKET_PHASE')))set(key,'');
  set('TICKET_PRICE_CENTS','7500');assert.equal(offer('2027-01-17T00:00:00-10:00'),null,'No unphased fallback');
  const markup=await readFile(new URL('../site/events/aureva.html',import.meta.url),'utf8');
  for(const item of ['<div class="release-price">$55</div>','<div class="release-price">$65</div>','<div class="release-price">$75</div>',
    'ENDS JAN 9 · 11:59 PM HST','JAN 10–16 · HST','BEGINS JAN 17 · 12:00 AM HST'])assert.ok(markup.includes(item),item);
  assert.ok(!markup.includes('TO BE REVEALED'));assert.ok(!markup.includes('<div class="release-price">$70</div>'));
  const client=await readFile(new URL('../site/assets/js/event.js',import.meta.url),'utf8');
  for(const token of ['phase1?.priceCents===5500','phase2?.priceCents===6500','phase3?.priceCents===7500','2027-01-17T00:00:00-10:00'])assert.ok(client.includes(token),token);
  const reminders=await readFile(new URL('../netlify/functions/aureva-email-scheduler.mjs',import.meta.url),'utf8');
  assert.ok(reminders.includes('ticketPricingSchedule(EVENT_ID).complete'));
  assert.ok(reminders.includes('$65 January 10–16, 2027 HST'));
  assert.ok(reminders.includes('$75 from January 17, 2027 HST'));
  assert.ok(!reminders.includes('$70 from January 10'));
  console.log('AUREVA $55/$65/$75 release boundaries, exact add-ons, stale-price rejection and public pricing: PASS');
}finally{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v}}
