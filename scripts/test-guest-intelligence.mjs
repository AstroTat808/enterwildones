import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureFoundingNumber,foundingSourceHash,formatFoundingNumber,isFoundingNumber} from '../netlify/functions/_founding-number.mjs';
import {buildFoundingApplePass,buildFoundingGoogleObject} from '../netlify/functions/_founding-membership.mjs';
import {buildGuestIntelligence,intelligenceCSV,nextRealmPropensity} from '../netlify/functions/_guest-intelligence.mjs';
import {LEGACY_EVENT} from '../netlify/functions/_community-policy.mjs';
const recognition={founding:true,eventId:LEGACY_EVENT,checkedInAt:'2026-09-07T02:00:00Z'};
const NOW=Date.parse('2027-02-15T00:00:00Z');
const events=[
 {eventId:'aureva-2026',realm:'light',name:'AUREVA',visibility:'public',startsAt:'2027-01-24T05:00:00Z',endsAt:'2027-01-24T13:00:00Z'},
 {eventId:'halora-2027',realm:'balance',name:'HALORA',visibility:'public',startsAt:'2027-03-20T20:00:00Z',endsAt:'2027-03-21T13:00:00Z'},
 {eventId:'sunveil-2027',realm:'fire',name:'SUNVEIL',visibility:'public',startsAt:'2027-06-01T00:00:00Z',endsAt:'2027-06-02T00:00:00Z'},
 {eventId:'nocturne-2027',realm:'night',name:'NOCTURNE',visibility:'public',startsAt:'2027-09-01T00:00:00Z',endsAt:'2027-09-02T00:00:00Z'}
];
const entry=(id,fields={})=>({key:'passport:'+id,name:'Guest '+id,accounts:[{id,status:'active'}],requests:[],memberships:[],...fields});
const payment=(id,userId,eventId='aureva-2026',fields={})=>({key:eventId+'/'+id,row:{eventId,userId,paymentId:id,stripePaymentIntentId:'pi_'+id,status:'paid',
  purchaseType:'admission',currency:'usd',amountTotal:10000,paidAt:'2027-01-01T00:00:00Z',...fields}});
const empty=()=>({applications:[],invitations:[],tickets:[],checkins:[],payments:[],milestones:[]});

test('collectible registry is source-stable, race-safe and non-guessable via session input',async()=>{
  const records=new Map();let sequence=0;
  const sql=async(strings,...args)=>{
    const template=strings.join('?'),key=args[0];
    assert.match(key,/^[a-f0-9]{64}$/);assert.equal(args.length,1);
    if(template.startsWith('SELECT'))return records.has(key)?[{number:records.get(key)}]:[];
    assert.match(template,/ON CONFLICT \(source_hash\) DO NOTHING/);
    await new Promise(r=>setImmediate(r));
    if(records.has(key))return [];
    const n=String(++sequence);records.set(key,n);return [{number:n}];
  };
  const a={sourceId:'synthetic-source-1',recognition},b={sourceId:'synthetic-source-2',recognition};
  const numbers=await Promise.all([ensureFoundingNumber(sql,a),ensureFoundingNumber(sql,a),ensureFoundingNumber(sql,b)]);
  assert.equal(numbers[0],numbers[1]);assert.notEqual(numbers[0],numbers[2]);
  assert.equal(await ensureFoundingNumber(sql,a),numbers[0]);assert.equal(records.size,2);
  await assert.rejects(ensureFoundingNumber(sql,{...a,recognition:null}));
  assert.equal(records.size,2);assert.equal(formatFoundingNumber('10000'),'FWO-10000');
  assert.equal(isFoundingNumber('FWO-0001'),true);
  for(const invalid of ['FWO-0000','FWO-00001','FWO-9999999999999999999','FWO-x'])assert.equal(isFoundingNumber(invalid),false);
});
test('collectible native credentials retain stable prior IDs and remain non-admission',()=>{
  const input={userId:'synthetic',recognition,passTypeIdentifier:'pass.fixture',teamIdentifier:'FIXTURE'};
  const prior=buildFoundingApplePass(input),apple=buildFoundingApplePass({...input,collectibleNumber:'FWO-0042'});
  const google=buildFoundingGoogleObject({issuer:'123',classId:'123.founding'},{...input,collectibleNumber:'FWO-0042'});
  assert.equal(apple.serialNumber,prior.serialNumber);assert.equal(google.id,'123.'+prior.serialNumber);
  assert.ok(apple.generic.secondaryFields.some(x=>x.value==='FWO-0042'));
  assert.ok(google.textModulesData.some(x=>x.body==='FWO-0042'));
  for(const v of [apple,google]){assert.equal(v.barcode,undefined);assert.equal(v.barcodes,undefined);assert.equal(v.eventTicket,undefined);assert.equal(v.validTimeInterval,undefined);}
  assert.throws(()=>buildFoundingApplePass({...input,collectibleNumber:'FWO-0000'}));
});
test('intelligence counts verified live net, historical attendance, distinct realms and earned milestones only',()=>{
  const model={rows:[entry('a',{name:'=Synthetic A',requests:[{sourceId:'s1',status:'approved'}],memberships:[{sourceId:'s1',userId:'a',recognition}]}),entry('b'),entry('c'),entry('d',{sharedContact:true}),entry('e',{accounts:[{id:'e',status:'suspended'}]}),entry('f'),{key:'request:s2',name:'Archive',accounts:[],requests:[],memberships:[]}]};
  const d=empty();
  const paid=payment('cs_live_a','a','aureva-2026',{partialRefund:true,settledRefundCents:2000,amountRefunded:2000});
  d.payments=[paid,paid,payment('cs_live_b','b','halora-2027',{amountTotal:15000}),
    payment('cs_test_c','c'),payment('cs_live_d','d'),payment('cs_live_e','e'),
    payment('cs_live_f','f','aureva-2026',{status:'disputed'}),payment('cs_live_unknown','a','unknown',{amountTotal:900000})];
  const checkedInAt='2027-01-24T06:00:00Z';
  const ticket={eventId:'aureva-2026',userId:'a',ticketId:'t1',status:'checked_in',paymentId:'cs_live_a',checkedInAt};
  d.tickets=[{key:'aureva-2026/t1',row:ticket},{key:'aureva-2026/t2',row:{...ticket,ticketId:'t2',userId:'c',paymentId:'cs_test_c'}}];
  d.checkins=[{key:'aureva-2026/t1',row:{eventId:ticket.eventId,userId:'a',ticketId:'t1',checkedInAt}},
    {key:'aureva-2026/t2',row:{eventId:ticket.eventId,userId:'c',ticketId:'t2',checkedInAt}}];
  d.milestones=[{key:'earned/a/Champion',row:{tier:'Champion',earnedAt:Date.parse('2027-01-25T00:00:00Z')}},
    {key:'earned/b/Regular',row:{tier:'Regular',earnedAt:Date.parse('2027-01-25T00:00:00Z')}},
    {key:'earned/c/Champion',row:{tier:'Champion',earnedAt:Date.parse('2028-01-01T00:00:00Z')}}];
  const report=buildGuestIntelligence(model,d,events,{now:NOW,collectibles:[{source_hash:foundingSourceHash('s1'),number:'42'}]});
  const get=id=>report.rows.find(r=>r.key==='passport:'+id),a=get('a'),b=get('b'),c=get('c'),f=get('f');
  assert.equal(report.summary.recordedNetCents,23000);assert.equal(report.summary.excluded,2);assert.equal(report.summary.archiveOnly,1);
  assert.equal(a.netCents,8000);assert.equal(a.grossCents,10000);assert.equal(a.refundCents,2000);assert.equal(a.historicalPaymentsUnavailable,true);
  assert.deepEqual(new Set(a.realms),new Set(['light','night']));assert.equal(a.attendance,2);assert.deepEqual(a.collectibleNumbers,['FWO-0042']);
  assert.equal(a.loyaltyTier,'Champion');assert.ok(a.recognition.includes('Top 10 loyalty & attendance'));assert.ok(a.propensity.score>0);
  assert.equal(a.propensity.repeatOrderScenarioCents,8000);assert.equal(a.propensity.conditionalLifetimeCents,16000);
  assert.equal(report.nextRealm.name,'HALORA');assert.equal(b.alreadyHasNextRealm,true);assert.equal(b.propensity,null);
  assert.equal(c.netCents,null);assert.equal(c.attendance,0);assert.equal(c.loyaltyTier,null);assert.equal(c.propensity,null);
  assert.equal(f.reviewRequired,1);assert.equal(f.propensity,null);assert.equal(report.rosters.spending.length,2);
  assert.ok(intelligenceCSV(report).includes('"\'=Synthetic A"'));
  assert.ok(!intelligenceCSV(report).includes('Guest d'));
});
test('recognition caps both rosters at ten and ties remain deterministic',()=>{
  const model={rows:Array.from({length:12},(_,i)=>entry('g'+i))},d=empty();
  for(let i=0;i<12;i++){
    d.payments.push(payment('cs_live_g'+i,'g'+i,'aureva-2026',{amountTotal:10000+i}));
    d.milestones.push({key:'earned/g'+i+'/Champion',row:{tier:'Champion',earnedAt:NOW-1000}});
  }
  const result=buildGuestIntelligence(model,d,events,{now:NOW});
  assert.equal(result.rosters.spending.length,10);assert.equal(result.rosters.loyalty.length,10);
  assert.equal(result.rosters.spending[0].key,'passport:g11');
  assert.deepEqual(buildGuestIntelligence({rows:[...model.rows].reverse()},d,events,{now:NOW}).rosters,result.rosters);
  const missing=buildGuestIntelligence(model,{...d,payments:undefined,milestones:undefined},events,{now:NOW,missing:['payments','loyalty']});
  assert.equal(missing.summary.recordedNetCents,null);assert.deepEqual(missing.rosters.spending,[]);assert.deepEqual(missing.rosters.loyalty,[]);
  assert.ok(missing.rows.every(r=>r.propensity===null&&!r.recognition.length&&r.netCents===null));
});
test('forecast does not fabricate value for historical-only or missing activity',()=>{
  assert.equal(nextRealmPropensity({receipts:[],attendance:[],tierIndex:0},NOW),null);
  const result=nextRealmPropensity({receipts:[],attendance:[{eventId:LEGACY_EVENT,at:recognition.checkedInAt}],tierIndex:0},NOW);
  assert.ok(result.score>0);assert.equal(result.repeatOrderScenarioCents,null);assert.equal(result.confidence,'limited');
  assert.equal(nextRealmPropensity({receipts:[{status:'paid',netCents:10000,paidAt:'2099-01-01T00:00:00Z'}],attendance:[],tierIndex:0},NOW),null);
});
