import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getEvent} from '../netlify/functions/_events.mjs';
import {aurevaInvitation} from '../netlify/functions/_aureva-invitation.mjs';
const event=getEvent('aureva-2026');
const offer={scheduleComplete:true,name:'FIRST LIGHT RELEASE',phase:1,priceCents:5500,endsAt:'2027-01-10T10:00:00Z'};
test('AUREVA art, safe greeting, ticket price and Hawaii dates',()=>{
 const m=aurevaInvitation(event,offer,'Chris <test>');
 assert.match(m.html,/aureva-email.png/);
 assert.ok(!m.html.includes('Chris <test>'));
 for(const value of ['Saturday, January 23, 2027','7:00 PM','3:00 AM','21+','First Light: $55','January 9, 2027 at 11:59 PM HST','https://enterwildones.com/passport','opt out'])assert.ok(m.text.includes(value),value);
 assert.ok(!m.html.includes('token='));
});
test('switch prices without leaking old deadlines and reject missing schedules',()=>{
 const m=aurevaInvitation(event,{scheduleComplete:true,phase:3,name:'ZENITH',priceCents:7500},'Chris');
 assert.match(m.text,/ZENITH: \$75/);
 assert.doesNotMatch(m.text,/First Light|January 9/);
 assert.throws(()=>aurevaInvitation(event,null,'Chris'));
 assert.throws(()=>aurevaInvitation(event,{...offer,scheduleComplete:false},'Chris'));
});
