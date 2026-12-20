// The actual staff script runs against an isolated DOM, camera and network.
// No tickets, credentials, production endpoints or real timers are used.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../site/assets/js/check-in.js', import.meta.url), 'utf8');
const valid = {ok:true, result:'valid', ticketId:'practice', guestName:'Test Guest', checkedInAt:'2026-12-01T00:00:00Z'};
const response = (data, status=200) => ({ok:status===200, status, json:async () => data});

async function fixture() {
  const dom = {}, events = {}, timers = new Map(), readers = [], posts = [];
  class Reader {
    async start(_constraints, _options, decode) { readers.push(decode); }
    async stop() {}
    clear() {}
  }
  const context = {
    AbortController, Html5Qrcode:Reader, Html5QrcodeSupportedFormats:{QR_CODE:0},
    document:{querySelector:selector => dom[selector.slice(1)] ??= {
      value:'', hidden:false, textContent:'', setAttribute() {}
    }},
    navigator:{onLine:true, mediaDevices:{getUserMedia() {}}},
    addEventListener:(type, handler) => { events[type]=handler; },
    setTimeout:(fn, ms) => { timers.set(fn,ms); return fn; },
    clearTimeout:fn => timers.delete(fn),
    fetch:async (path, options) => {
      assert.equal(path,'/api/check-in');
      if (!options.body) return response({authenticated:true,event:{name:'AUREVA'}});
      posts.push({...JSON.parse(options.body),signal:options.signal});
      return context.reply();
    },
    reply:() => response(valid)
  };
  context.window = context;
  await runInNewContext(source,context);
  dom.scanMode.value='scan';
  const scan = (value='practice') => { dom.token.value=value; return dom.scanBtn.onclick(); };
  function tick(ms) {
    const clock = [...timers].find(([,delay])=>delay===ms);
    assert.ok(clock,'expected timer ' + ms);
    timers.delete(clock[0]);
    clock[0]();
  }
  function blocked() {
    assert.equal(dom.result.className,'result bad');
    assert.equal(dom.result.hidden,false);
    assert.match(dom.result.textContent,/DO NOT ADMIT/);
    assert.doesNotMatch(dom.result.textContent,/Test Guest/);
  }
  return {dom,events,readers,posts,context,scan,tick,blocked};
}

test('manual scan invalidates green synchronously, fails closed on network loss and recovers',async()=>{
  const {dom,context,posts,scan,blocked,tick}=await fixture();
  await scan();
  assert.equal(dom.result.className,'result ok');
  let reject;
  context.reply=()=>new Promise((_,fail)=>{reject=fail;});
  const pending=scan('next');
  assert.equal(dom.result.className,'result');
  assert.match(dom.result.textContent,/VERIFYING/);
  assert.doesNotMatch(dom.result.textContent,/Test Guest/);
  assert.equal(dom.scanBtn.disabled,true);
  await dom.scanBtn.onclick();
  reject(new TypeError('offline'));
  await pending;
  blocked();
  assert.equal(posts.length,2);
  assert.equal(dom.token.value,'next');
  assert.equal(dom.scanBtn.disabled,false);
  assert.equal(dom.cameraBtn.disabled,false);
  context.reply=()=>response(valid);
  await scan();
  assert.equal(dom.result.className,'result ok');
  tick(15000);
  assert.equal(dom.result.hidden,true);
  assert.equal(dom.result.textContent,'');
});

test('timeout, disconnect, edited credential, and mode change suppress late success',async()=>{
  for (const reason of ['timeout','offline','edit','mode']) {
    const {dom,events,context,posts,scan,tick,blocked}=await fixture();
    let finish;
    context.reply=()=>new Promise(resolve=>{finish=resolve;});
    const pending=scan();
    if(reason==='timeout') tick(10000);
    if(reason==='offline') events.offline();
    if(reason==='edit') { dom.token.value='new'; dom.token.oninput(); }
    if(reason==='mode') { dom.scanMode.value='late_stay'; dom.scanMode.onchange(); }
    blocked();
    assert.ok(posts[0].signal.aborted);
    assert.equal(dom.scanBtn.disabled,false);
    context.reply=()=>response({...valid,result:'already_used'});
    await scan('new');
    finish(response(valid));
    await pending;
    blocked();
    assert.match(dom.result.textContent,/ALREADY CHECKED IN/);
    assert.equal(posts.length,2);
  }
});

test('offline invalidates previous approval and prevents a new POST',async()=>{
  const {dom,events,context,posts,scan,blocked}=await fixture();
  await scan();
  context.navigator.onLine=false;
  events.offline();
  blocked();
  await scan();
  blocked();
  assert.equal(posts.length,1);
  assert.equal(dom.cameraBtn.disabled,false);
});

test('only complete affirmative responses for the selected mode allow a green result',async()=>{
  const {dom,context,posts,scan,blocked}=await fixture();
  for (const reply of [
    response(valid,503), response(null), response({ok:true,result:'valid'}),
    response({...valid,ok:false}),response({...valid,result:'already_used'}),
    response({...valid,result:'late_stay_valid'}),response({...valid,checkedInAt:null}),
    response({ok:false,result:'waiver_required',message:'WAIVER REQUIRED'},403),
    {ok:true,json:async()=>{throw new SyntaxError('invalid JSON');}}
  ]) {
    context.reply=()=>reply;
    await scan();
    blocked();
  }
  dom.scanMode.value='late_stay';
  context.reply=()=>response(valid);
  await scan();
  blocked();
  context.reply=()=>response({...valid,result:'late_stay_valid',checkedInAt:undefined});
  await scan();
  assert.equal(posts.at(-1).action,'late_stay');
  assert.equal(dom.result.className,'result ok');
  assert.match(dom.result.textContent,/VERIFY PHOTO ID/);
  dom.scanMode.onchange();
  assert.equal(dom.result.hidden,true);
});

test('camera callback is single use and the camera can reopen after failure',async()=>{
  const {dom,context,posts,readers,scan,blocked}=await fixture();
  await scan();
  await dom.cameraBtn.onclick();
  assert.equal(dom.result.hidden,true);
  context.reply=async()=>{throw new TypeError('connection lost');};
  await readers[0]('camera-1');
  blocked();
  assert.equal(dom.cameraBtn.disabled,false);
  assert.equal(dom.token.value,'camera-1');
  await dom.cameraBtn.onclick();
  await readers[0]('stale');
  context.reply=()=>response(valid);
  await readers[1]('camera-2');
  assert.deepEqual(posts.map(p=>p.token),['practice','camera-1','camera-2']);
  assert.equal(dom.result.className,'result ok');
  dom.token.oninput();
  assert.equal(dom.result.textContent,'');
});
test('VIP guidance accompanies successful admission only and clears on rejection',async()=>{
 const {dom,context,scan,blocked}=await fixture();
 context.reply=async()=>response({...valid,staffAlert:'VIP service · Meet host'});
 await scan();assert.match(dom.result.textContent,/Meet host/);
 context.reply=async()=>response({ok:false,result:'entry_hold',message:'CONTACT THE EVENT SUPERVISOR'},403);
 await scan('next');blocked();assert.doesNotMatch(dom.result.textContent,/Meet host/);
});
