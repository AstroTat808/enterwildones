import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchVipPricing} from '../netlify/functions/_launch-vip-pricing.mjs';
const event='aureva-2026',phases=[{phase:1,name:'FIRST LIGHT RELEASE',priceCents:5500,endsAt:'2027-01-10T10:00:00Z'},{phase:2,name:'FULL RADIANCE',priceCents:6500,endsAt:'2027-01-17T10:00:00Z'},{phase:3,name:'ZENITH',priceCents:7500,endsAt:null}],schedule={complete:true,phases};
const catalog=[{addonType:'drink_package',enabled:true,priceCents:7500,credits:6},{addonType:'late_stay',enabled:true,priceCents:2500,departureTime:'10:00 AM'}];
for(const phase of phases){
 const v=launchVipPricing(event,schedule,phase,catalog);
 assert.equal(v.configured,true);assert.equal(v.current.phase,phase.phase);assert.equal(v.current.priceCents,phase.priceCents+10000);assert.deepEqual(v.phases.map(p=>p.priceCents),[15500,16500,17500]);assert.deepEqual(v.phases.map(p=>p.releaseName),phases.map(p=>p.name));assert.equal(v.current.drinkCredits,6);assert.equal(v.current.departureTime,'10:00 AM');
}
for(const [s,o,c] of [[{...schedule,complete:false},phases[0],catalog],[schedule,null,catalog],[schedule,{...phases[0],priceCents:1},catalog],[schedule,phases[0],catalog.slice(0,1)],[schedule,phases[0],[{...catalog[0],priceCents:100},catalog[1]]],[schedule,phases[0],[{...catalog[0],credits:5},catalog[1]]],[schedule,phases[0],[catalog[0],{...catalog[1],departureTime:'9:00 AM'}]],[schedule,phases[0],[catalog[0],{...catalog[1],priceCents:3000}]]]){
 const v=launchVipPricing(event,s,o,c);assert.equal(v.configured,false);assert.equal(v.current,null);assert.deepEqual(v.phases,[]);
}
assert.equal(launchVipPricing('halora-2027',schedule,phases[0],catalog).applicable,false);
const server=await readFile(new URL('../netlify/functions/admin-readiness.mjs',import.meta.url),'utf8');
assert.ok(server.includes('(!vip.applicable || vip.configured)'));assert.ok(server.includes("id==='pricing-approved'&&status==='passed'"));assert.ok(server.includes('AUREVA VIP pricing configuration'));
const markup=await readFile(new URL('../site/admin-launch.html',import.meta.url),'utf8');
const js=await readFile(new URL('../site/assets/js/admin-command.js',import.meta.url),'utf8');
for(const id of ['vipPricingSection','vipPricingGrid','vipPricingNote']){assert.ok(markup.includes('id="'+id+'"'));assert.ok(js.includes('#'+id));}
assert.ok(js.includes('money(phase.priceCents)'));assert.ok(js.includes('CURRENT VIP PRICE'));assert.ok(js.includes('vip?.configured'));
console.log('PASS: all three derived VIP releases, current selection, exact approved benefits, fail-closed incomplete configuration, realm isolation, and owner-approval protection.');
