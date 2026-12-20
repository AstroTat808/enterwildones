import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildProfiles,lifetimeValue,filterProfiles,socialProfile,csvCell,exportCsv} from '../netlify/functions/_user-management-model.mjs';
const wrap=(row,key)=>({key,row});
const hash=s=>createHash('sha256').update(s).digest('hex');
const event={eventId:'aureva',name:'AUREVA',startsAt:'2027-01-23T19:00:00-10:00',endsAt:'2027-01-24T03:00:00-10:00'};
const historic={eventId:'nocturne-2026-09-06',name:'NOCTURNE 2026'};
const future={eventId:'nocturne-2027',name:'NOCTURNE 2027',slug:'nocturne'};
const payment=(id,extra={})=>({paymentId:id,status:'paid',currency:'usd',amountTotal:15500,...extra});
test('only live settled net value, no double refund, unresolved amounts flagged',()=>{
 assert.deepEqual(lifetimeValue([
  payment('cs_live_1',{partialRefunds:[{status:'succeeded',amount:7500,refundId:'re_1'}],amountRefunded:7500}),
  payment('cs_test_2'),payment('cs_live_3',{status:'refunded'}),payment('cs_live_4',{status:'refund_pending'}),
  payment('cs_live_5',{partialRefunds:[{status:'pending',amount:2500}]}),
  payment('cs_live_6',{currency:'eur'}),payment('cs_live_7',{partialRefund:true}),
  payment('cs_live_8',{amountTotal:2500}),payment('cs_live_8',{amountTotal:2500}),
 ]),{cents:10500,unresolved:5});
});
test('Instagram data never creates arbitrary or executable links',()=>{
 assert.equal(socialProfile('@wild.ones').url,'https://www.instagram.com/wild.ones/');
 assert.equal(socialProfile('https://instagram.com/wild.ones/?igsh=abc').label,'@wild.ones');
 for(const value of ['javascript:alert(1)','https://instagram.com.evil.example/abc','https://instagram.com/p/abc','https://someone@instagram.com/abc','<img onerror=alert(1)>'])assert.equal(socialProfile(value).url,null);
 assert.equal(socialProfile(''),null);
});
test('profile uses explicit verified record links, preserves duplicates and archive boundaries',()=>{
 const records={users:[wrap({userId:'a',fullName:'Ada',email:'a@example.test',phone:'8085551000',status:'active'},'a'),wrap({userId:'b',fullName:'Ben',email:'b@example.test',phone:'8085551000',status:'active'},'b')],
 addresses:[wrap({email:'login@example.test'},'a')],
 applications:[wrap({applicationId:'app1',userId:'a',eventId:event.eventId,instagram:'@ada'},'aureva/app1')],
 tickets:[wrap({ticketId:'t1',applicationId:'app1',userId:'a',eventId:event.eventId,status:'checked_in',paymentId:'cs_live_1',checkedInAt:'2027-01-23T19:30:00-10:00'},'aureva/t1'),wrap({ticketId:'conflict',applicationId:'app1',userId:'b',eventId:event.eventId},'conflict')],
 checkins:[wrap({ticketId:'t1',eventId:event.eventId,userId:'a',checkedInAt:'2027-01-23T19:30:00-10:00'},'t1')],
 payments:[wrap(payment('cs_live_1',{ticketId:'t1',eventId:event.eventId,userId:'a'}),'p1')],
 archive:{records:[{sourceId:'linked',email:'a@example.test',instagram:'past_ada'},{sourceId:'unlinked',email:'a@example.test',instagram:'not_ada'}]},
 members:[wrap({id:'a',source:hash('linked')},'member/a')],
 legacy:[wrap({userId:'a',sourceEvent:historic.eventId,attendance:'verified',ticketId:'legacy1',checkedInAt:'2026-09-06T16:00:00-10:00'},'member/a')]};
 const {profiles,unlinkedHistorical,ambiguous}=buildProfiles(records,[event,historic,future]);
 const [a,b]=profiles;
 assert.equal(a.email,'login@example.test');assert.deepEqual(a.duplicates,['b']);assert.deepEqual(b.duplicates,['a']);
 assert.equal(a.value.cents,15500);assert.equal(b.value.cents,0);assert.equal(b.tickets.length,0);
 assert.deepEqual(a.social.map(s=>s.label),['@ada','@past_ada']);assert.equal(unlinkedHistorical,1);assert.equal(ambiguous,1);
 assert.equal(a.realms[0].attended,true);assert.equal(a.realms[1].attended,true);assert.equal(a.realms[2].attended,false);
 assert.deepEqual(filterProfiles(profiles,{q:'past_ada',min:'100',realm:'aureva',activity:'attended'}).map(p=>p.id),['a']);
 assert.deepEqual(filterProfiles(profiles,{duplicate:'yes',social:'no'}).map(p=>p.id),['b']);
 assert.ok(exportCsv([a]).includes('155.00'));assert.ok(!exportCsv([a]).includes('not_ada'));
});
test('CSV formula injection, line breaks and quotes neutralized',()=>{
 for(const v of ['=1+1','+1','-1','@ada','  =foo','\tfoo'])assert.ok(csvCell(v).startsWith('"\''));
 assert.equal(csvCell('a,"b"'),'"a,""b"""');
});
import {eligible,tags,unsubscribeToken,verifyToken} from '../netlify/functions/_crm-policy.mjs';
test('CRM excludes shared, suppressed, withdrawn and unverified recipients',()=>{
 const p={status:'active',email:'guest@example.test',duplicates:[],applications:[{email:'guest@example.test',marketingOptIn:true}],history:[],crm:{tags:['founding']}};
 assert.deepEqual(eligible([p],[p],new Set()),[p]);
 assert.equal(eligible([p],[p,p],new Set()).length,0);
 assert.equal(eligible([p],[p],new Set([hash(p.email)])).length,0);
 assert.equal(eligible([{...p,history:[{marketingOptIn:false}]}],[p],new Set()).length,0);
 assert.equal(eligible([{...p,applications:[]}],[p],new Set()).length,0);
 assert.deepEqual(tags('VIP, vip, Founding'),['vip','founding']);
 assert.throws(()=>tags('<unsafe>'));
 const token=unsubscribeToken('fixture',hash(p.email));assert.ok(verifyToken('fixture',token));assert.ok(!verifyToken('changed',token));
});
import {trend,birthday,nextMessage,gateFlags} from '../netlify/functions/_crm-engagement.mjs';
test('HST trends count distinct guests and live orders, including partial refunds',()=>{
 const at='2027-02-01T02:00:00Z',order={...payment('cs_live_x'),paidAt:at,amountRefunded:7500};
 const p={createdAt:at,applications:[{createdAt:at}],history:[],legacy:[],tickets:[],payments:[order,order,{...payment('cs_test_1'),paidAt:at}]};
 const rows=trend([p],[],Date.parse('2027-02-05'));
 assert.equal(rows.length,6);
 assert.deepEqual(rows[4],{month:'2027-01',growth:1,revenue:8000,engaged:1});
});
test('HST birthdays, existing invitation and expired checkout timing',()=>{
 const now=Date.parse('2027-02-28T19:00Z'),event={eventId:'e',ticketSalesOpen:true,startsAt:'2027-03-12'};
 const guest={status:'active',staff:{birthday:birthday('02-29')},tickets:[],payments:[],invitations:[{eventId:'e',invitationId:'i',status:'active'}]};
 assert.throws(()=>birthday('04-31'));
 const run=(p,flags)=>nextMessage(p,[event],now,flags);
 assert.equal(run(guest,{birthday:true}).kind,'birthday');
 assert.equal(run(guest,{}),null);
 assert.equal(run(guest,{invitation:true}).kind,'invitation');
 assert.equal(run({...guest,staff:{blocked:true}},{invitation:true}),null);
 const order={eventId:'e',paymentId:'cs_live_abc',purchaseType:'admission',invitationId:'i',status:'checkout_created',expiresAt:'2027-02-28T16:00Z'};
 guest.payments=[order];assert.equal(run(guest,{checkout:true}).kind,'checkout');
 guest.tickets=[{eventId:'e',status:'paid'}];assert.equal(run(guest,{checkout:true}),null);
 guest.tickets=[];order.status='paid';assert.equal(run(guest,{checkout:true}),null);
});
test('gate response omits private profile and audit details',()=>{
 assert.deepEqual(gateFlags({vip:true,alert:'Check with host',birthday:'02-28',blocked:false,history:['private']}),{vip:true,alert:'Check with host',blocked:false});
 assert.equal(gateFlags({blocked:true}).blocked,true);assert.throws(()=>gateFlags({blocked:'yes'}));
});
import {loyalty,design,render,scheduleTime} from '../netlify/functions/_crm-studio.mjs';
test('loyalty uses capped net dollars, verified participation and recent activity',()=>{
 const p={value:{cents:90000},payments:[payment('cs_live_demo',{paidAt:'2027-01-01'})],realms:Array(6).fill({attended:true}),tickets:[],legacy:[]};
 assert.equal(loyalty(p,[],Date.parse('2027-01-13')).score,100);
 assert.equal(loyalty({...p,value:{cents:0},payments:[],realms:[]},[],Date.now()).score,0);
 assert.equal(loyalty({...p,payments:[],realms:[]},[],Date.now()).tier,'Engaged');
});
test('campaign renderer escapes personalization, restricts buttons and honors HST',()=>{
 const doc=design(JSON.stringify({theme:'violet',blocks:[{type:'heading',text:'Aloha {{name}}'},{type:'passport',text:'Open'}]}));
 const out=render(doc,'<img src=x>','Hawaii','https://example.org');
 assert.ok(!out.html.includes('<img'));assert.match(out.html,/&lt;img/);assert.match(out.html,/enterwildones.com\/passport/);assert.match(out.html,/Unsubscribe/);
 assert.throws(()=>design('{"theme":"gold","blocks":[{"type":"javascript","text":"x"}]}'));
 assert.equal(scheduleTime('2027-01-01T09:00',0),Date.parse('2027-01-01T19:00Z'));
 assert.throws(()=>scheduleTime('2027-02-30T10:00',0));
 assert.throws(()=>scheduleTime('2027-02-01T10:00',Date.parse('2027-03-01')));
});
test('realm emails carry the realm in both parts and keep guest names escaped',()=>{
 for(const theme of ['aureva','halora','sunveil','nocturne']){
  const doc=design(JSON.stringify({theme,blocks:[{type:'heading',text:'Hello {{name}}'},{type:'passport',text:'Access'}]}));
  const {html,message}=render(doc,'<Kai>','Address','https://example.org/out');
  for(const part of [html,message])assert.ok(part.includes(theme.toUpperCase()+' · Realm'));
  assert.ok(html.includes('&lt;Kai&gt;')&&html.includes('Unsubscribe'));
 }
});
test('checkout pointers do not count as duplicate canonical payments',()=>{
 const row={...payment('cs_live_1'),userId:'abc',eventId:'e'};
 const {profiles:[profile]}=buildProfiles({users:[wrap({userId:'abc'},'abc')],payments:[wrap(row,'e/cs_live_1'),wrap(row,'e/checkout-latest/inv')]},[]);
 assert.deepEqual(profile.value,{cents:15500,unresolved:0});
});

import {defaults,rules,level,milestones,tierNotice} from '../netlify/functions/_reward-rules.mjs';
test('benefits follow configured cutoffs, lifetime gold survives tier changes',async()=>{
 const db=new Map(),store={get:async k=>db.get(k),setJSON:async(k,v,options)=>{
  assert.equal(options.onlyIfNew,true);
  if(db.has(k))return {modified:false};
  db.set(k,v);return {modified:true};
 }};
 const policy=rules({...defaults,Champion:91,access:'Regular',benefits:{Regular:'Reserved entry lane'}});
 assert.deepEqual(level(70,policy),{tier:'Regular',next:{tier:'Champion',points:21},benefit:'Reserved entry lane',presale:true});
 assert.equal(level(49,policy).presale,false);
 assert.equal(level(91,policy).tier,'Champion');
 assert.equal(await tierNotice(store,'guest','Regular'),null);
 assert.equal((await tierNotice(store,'guest','Champion')).id,'tier/Champion');
 await Promise.all([milestones(store,'guest','Champion',123),milestones(store,'guest','Champion',124)]);
 assert.equal((await milestones(store,'guest','Emerging',555)).at(-1).earnedAt,123);
 assert.equal((await milestones(store,'guest','Champion',666)).at(-1).earnedAt,123);
 assert.deepEqual(await milestones(store,'other','Emerging'),[]);
 assert.equal(defaults.email,false);
});

import {leaderboard,plan,wallet,batchKey,claimKey,reserveClaim} from '../netlify/functions/_benefits.mjs';
test('verified realm coverage outranks spend, Night counts once, restricted accounts excluded',async()=>{
 const cycleId='wild-ones-cycle-2026-2027',events=['light','balance','fire','night'].map(realm=>({realm,cycleId,eventId:realm,startsAt:'2099-01-01',endsAt:'2099-01-02'}));
 const profile=(id,score,n)=>({id,status:'active',duplicates:[],tickets:[],loyalty:{score},realms:events.slice(0,n).map(e=>({id:e.eventId,attended:true}))});
 const first=profile('all',60,4);first.realms.push({id:historic.eventId,attended:true});
 const s={events,profiles:[profile('high',99,1),first,{...profile('held',100,4),staff:{blocked:true}},profile('zero',100,0)]};
 assert.deepEqual(leaderboard(s,cycleId).map(p=>[p.id,p.count]),[['all',4],['high',1]]);
 const {batch,version}=plan(s,events[0],'merch',1,2,'Realm pin');
 assert.deepEqual(batch.winners,['all']);
 assert.notEqual(version,plan(s,events[0],'merch',1,2,'Tee').version);
 assert.throws(()=>plan(s,events[0],'merch',0,1,'Tee'));
 const db=new Map([[batchKey('light','merch'),batch]]);
 const store={get:async k=>db.get(k),setJSON:async(k,v,opts)=>{assert.ok(opts.onlyIfNew);if(db.has(k))return {modified:false};db.set(k,v);return {modified:true}}};
 assert.equal((await wallet(store,'all',events))[0].status,'available');
 assert.equal((await wallet(store,'high',events)).length,0);
 assert.equal(await reserveClaim(store,'light','merch','high',1),false);
 const results=await Promise.all([1,2].map(t=>reserveClaim(store,'light','merch','all',t)));
 assert.equal(results.filter(Boolean).length,1);
 db.set(claimKey('light','merch','all'),{status:'redeemed'});
 assert.equal((await wallet(store,'all',events))[0].status,'redeemed');
});
