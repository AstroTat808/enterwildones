import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../netlify/functions/_stores.mjs';
import {invitationReport} from '../netlify/functions/_invitation-report.mjs';
const eventId='aureva-2026';
const mail={eventId,kind:'cohort_aureva',sourceId:'u',providerId:'p',status:'delivered',lastEventAt:'2026-12-18T12:00:00Z'};
const ticket={eventId,userId:'u',ticketSource:'stripe',status:'checked_in',paymentId:'cs_live_a',ticketPriceCents:5500,issuedAt:'2026-12-19',invitationId:'community_'+sha256(eventId+'|u').slice(0,32)};
const run=(messages,tickets)=>invitationReport(eventId,['u','v'],messages,tickets);
test('count a paid admission once and ignore bundle amount',()=>{
 const r=run([mail,{...mail,sourceId:'v',providerId:'v'}],[{...ticket,amountTotal:15500},ticket]);
 assert.deepEqual(r,{accepted:2,delivered:2,failed:0,buyers:1,tickets:1,cents:5500,missingPrices:0,rate:50});
});
test('ignore earlier sales, unrelated orders, refunds, test mode and comps',()=>{
 for(const change of [{issuedAt:'2026-12-17'},{invitationId:'other'},{paymentId:'cs_test_a'},{ticketSource:'comp'},{status:'refunded'},{userId:'x'},{eventId:'other'}])
  assert.equal(run([mail],[{...ticket,...change}]).tickets,0);
});
test('never infer delivery or missing prices',()=>{
 const r=run([{...mail,status:'bounced'},{...mail,kind:'cohort_activation'}],[ticket]);
 assert.equal(r.failed,1);assert.equal(r.rate,null);assert.equal(r.buyers,0);
 assert.equal(run([mail],[{...ticket,ticketPriceCents:null}]).missingPrices,1);
});
