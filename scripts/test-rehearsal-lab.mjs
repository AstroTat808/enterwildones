import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const model=readFileSync(new URL('../site/assets/js/rehearsal-lab-model.js',import.meta.url),'utf8');
const context={};runInNewContext(model,context);
const fixture='a'.repeat(32),token='EWOQA1-'+fixture;
const fresh=()=>context.EwoRehearsalLab.create(fixture,()=> '2026-12-17T00:00:00Z');
test('failed and cancelled checkout never unlock a credential',()=>{
  const m=fresh();for(const outcome of ['failed','cancelled']){m.checkout(outcome);m.waiver('participant');assert.equal(m.ready(),false);assert.equal(m.scan('scan',token).status,403);}
});
test('synthetic QR is locked until all required waivers are completed',()=>{
  const m=fresh();m.checkout('paid',true);m.waiver('late');assert(!m.ready());m.waiver('participant');assert(!m.ready());m.waiver('late');assert(m.ready());
});
test('rejects real credentials and duplicates; late-stay requires admission and simulated ID',()=>{
  const m=fresh();m.checkout('paid',true);m.waiver('participant');m.waiver('late');
  assert.equal(m.scan('scan','WLD-AUR-TKT-0123456789ABCDEF').status,403);
  assert.equal(m.scan('late_stay',token,true).status,403);
  assert.equal(m.scan('scan',token).data.result,'valid');
  assert.equal(m.scan('scan',token).data.result,'already_used');
  assert.equal(m.scan('late_stay',token,false).status,403);
  assert.equal(m.scan('late_stay',token,true).data.result,'late_stay_valid');
  assert.equal(m.scan('late_stay',token,true).data.result,'already_used');
});
test('partial synthetic refunds preserve admission and other entitlement; used admission blocked',()=>{
  const m=fresh();m.checkout('paid',true);m.refund('drink');assert.equal(m.snapshot().payment,'paid');assert.equal(m.snapshot().drink,false);assert.equal(m.snapshot().late,true);
  m.waiver('participant');m.waiver('late');m.scan('scan',token);assert.match(m.refund('admission'),/blocked/);
});
test('full simulated refund disables QR and never creates live state',()=>{
  const m=fresh();m.checkout('paid');m.waiver('participant');assert(m.ready());m.refund('admission');assert(!m.ready());assert.equal(m.scan('scan',token).status,403);assert.equal(m.evidence().synthetic,true);assert.equal(m.evidence().notCertification,true);
});
test('independent fixtures and reset cannot affect other sessions',()=>{
  const a=fresh(),b=fresh();a.checkout('paid');a.waiver('participant');a.scan('scan',token);assert(!b.ready());a.reset();assert(!a.ready());assert.throws(()=>context.EwoRehearsalLab.create('live-ticket'));
});
test('production isolation is enforced at both transport and page boundaries',()=>{
  const page=readFileSync(new URL('../netlify/functions/admin-rehearsal-lab.mjs',import.meta.url),'utf8');
  const client=readFileSync(new URL('../site/assets/js/rehearsal-lab.js',import.meta.url),'utf8');
  assert.match(page,/verifyAdminSession/);assert.match(page,/connect-src 'none'/);assert.match(page,/request.method !== 'GET'/);
  assert.doesNotMatch(page,/from ['"].*(?:_payments|_admission-inventory|_stores|_stripe|_blob-store)/);
  assert.match(client,/window\.fetch=async/);assert.match(client,/if\(path!=='\/api\/check-in'\)throw/);
  assert.doesNotMatch(client,/nativeFetch|fetch\(/);assert.match(page,/assets\/js\/check-in\.js/);
});

test('actual lab page rejects unauthenticated, non-production and mutation requests',async()=>{
  const {registerHooks}=await import('node:module');
  registerHooks({resolve(spec,ctx,next){
    if(spec==='qrcode')return {url:'data:text/javascript,'+encodeURIComponent("export default {toDataURL:async()=> 'data:image/png;base64,AA=='}"),shortCircuit:true};
    return next(spec,ctx);
  }});
  const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
  const {default:handler}=await import('../netlify/functions/admin-rehearsal-lab.mjs');
  const original=process.env.WILDONES_ADMIN_SESSION_SECRET,prior=globalThis.Netlify;
  process.env.WILDONES_ADMIN_SESSION_SECRET='local-fixture-only-secret';
  globalThis.Netlify={context:{deploy:{context:'production'}}};
  try{
    const url='https://enterwildones.com/admin/rehearsal-lab',headers={cookie:'wildones_admin='+createAdminSession()};
    assert.equal((await handler(new Request(url))).status,401);
    assert.equal((await handler(new Request(url,{headers,method:'POST'}))).status,405);
    assert.equal((await handler(new Request(url+'?fixture=%3Cscript%3E',{headers}))).status,400);
    const res=await handler(new Request(url+'?fixture='+fixture,{headers}));
    assert.equal(res.status,200);assert.match(res.headers.get('content-security-policy'),/connect-src 'none'/);assert.match(res.headers.get('permissions-policy'),/camera=\(self\)/);
    const html=await res.text();assert.match(html,/REHEARSAL ONLY/);assert.match(html,new RegExp(token));assert.match(html,/aria-current="page">No-Charge Rehearsal Lab/);
    globalThis.Netlify.context.deploy.context='deploy-preview';
    assert.equal((await handler(new Request(url,{headers}))).status,403);
  }finally{
    if(original===undefined)delete process.env.WILDONES_ADMIN_SESSION_SECRET;else process.env.WILDONES_ADMIN_SESSION_SECRET=original;
    globalThis.Netlify=prior;
  }
});

test('real staff client runs through local transport without any production request',async()=>{
  const source=readFileSync(new URL('../site/assets/js/check-in.js',import.meta.url),'utf8');
  const adapter=readFileSync(new URL('../site/assets/js/rehearsal-lab.js',import.meta.url),'utf8');
  const dom={},events={};
  const get=id=>dom[id]??={value:'',checked:false,hidden:false,textContent:'',setAttribute(){},dispatchEvent(event){this['on'+event.type]?.();},focus(){}};
  const env={
    document:{body:{dataset:{fixture}},getElementById:get,querySelector:s=>get(s.slice(1))},
    Response,AbortController,Event,Date,navigator:{onLine:true},setTimeout:()=>0,clearTimeout:()=>{},addEventListener:(n,f)=>(events[n]??=[]).push(f),
    fetch:()=>{throw Error('No real network must be called')}
  };
  env.window=env;runInNewContext(model,env);runInNewContext(adapter,env);
  await runInNewContext(source,env);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  await settle();assert.equal(dom.gate.hidden,false);
  dom.paid.onclick();dom.participant.onclick();dom.scanMode.value='scan';
  dom.copyToken.onclick();await dom.scanBtn.onclick();assert.match(dom.result.textContent,/VALID - CHECKED IN/);
  dom.copyToken.onclick();await dom.scanBtn.onclick();assert.match(dom.result.textContent,/ALREADY CHECKED IN/);
  dom.reset.onclick();dom.paid.onclick();dom.participant.onclick();dom.networkFault.checked=true;dom.networkFault.onchange();
  dom.copyToken.onclick();await dom.scanBtn.onclick();assert.match(dom.result.textContent,/DO NOT ADMIT/);
  dom.networkFault.checked=false;dom.networkFault.onchange();dom.copyToken.onclick();await dom.scanBtn.onclick();assert.match(dom.result.textContent,/VALID - CHECKED IN/);
  await assert.rejects(env.fetch('/api/admin/readiness'),/Network disabled/);
});
