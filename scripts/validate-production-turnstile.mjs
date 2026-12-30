import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { verifyTurnstile } from '../netlify/functions/_turnstile.mjs';

const production = 'https://enterwildones.com';
const foreign = 'https://untrusted.example';
const request = (origin,headers={}) => new Request(origin+'/api/passport/request',{method:'POST',headers});
process.env.WILDONES_TURNSTILE_SECRET_KEY = 'fixture-secret';
process.env.WILDONES_TURNSTILE_SITE_KEY = 'fixture-sitekey';
// Deployment metadata and misconfigured URLs must not extend production trust.
process.env.WILDONES_SITE_URL = foreign;
process.env.URL = foreign;
process.env.DEPLOY_PRIME_URL = foreign;
const realFetch = globalThis.fetch;
let calls = 0;
let result = {success:true,hostname:'enterwildones.com',action:'passport_login'};
let status = 200;
globalThis.fetch = async (url,options) => {
  calls++;
  assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(options.body.get('secret'),'fixture-secret');
  assert.equal(options.body.get('response'),'fixture-token');
  return Response.json(result,{status});
};
const check = (req=request(production),action='passport_login') => verifyTurnstile(req,'fixture-token',action);
try {
  for (const action of ['passport_login','access_request','public_ticket']) {
    result = {success:true,hostname:'enterwildones.com',action};
    assert.deepEqual(await check(request(production),action),{ok:true});
  }
  result = {success:true,hostname:'www.enterwildones.com',action:'passport_login'};
  assert.deepEqual(await check(request('https://www.enterwildones.com')),{ok:true});
  const before = calls;
  for (const origin of [foreign,'http://enterwildones.com','https://enterwildones.com:8443','https://deploy-preview-104--example.netlify.app']) {
    assert.equal((await check(request(origin,{origin:production,'x-forwarded-host':'enterwildones.com'}))).ok,false);
  }
  assert.equal(calls,before,'Untrusted request origins must not invoke Siteverify');
  for (const invalid of [
    {success:false,hostname:'enterwildones.com',action:'passport_login'},
    {success:true,hostname:'untrusted.example',action:'passport_login'},
    {success:true,hostname:'enterwildones.com',action:'other'},
    {success:true,hostname:'enterwildones.com'},
    {success:true,action:'passport_login'},
    {success:true,hostname:'deploy-preview-104--example.netlify.app',action:'passport_login'}
  ]) {
    result=invalid;
    assert.equal((await check()).ok,false);
  }
  result={success:true,hostname:'enterwildones.com',action:'passport_login'};
  status=503;
  assert.equal((await check()).ok,false);
  status=200;
  assert.equal((await verifyTurnstile(request(production),'','passport_login')).ok,false);
  const source=await readFile(new URL('../netlify/functions/passport-request.mjs',import.meta.url),'utf8');
  assert.ok(source.includes("site!=='https://enterwildones.com'"));
  assert.ok(source.includes('await send(user.email,token)'));
  assert.ok(!source.includes('previewOrigin'));
  console.log('Production Turnstile: trusted origins, action and hostname verification, foreign-deploy rejection and canonical Passport email links passed.');
} finally { globalThis.fetch=realFetch; }


// Exercise the actual public ticket client against a delayed layout fixture.
// A dynamically loaded stylesheet can finish well after two animation frames.
const publicTicketSource = await readFile(new URL('../site/assets/js/public-tickets.js',import.meta.url),'utf8');
async function publicTicketLayout({viewport,initialWidth,finalWidth,delayed=false,salesOpen=true,expected}) {
  let width=initialWidth;
  const renders=[],requests=[],listeners=new Map();
  const controls=[{disabled:false},{disabled:false}];
  const status={textContent:''};
  const generic={textContent:'',classList:{add(){}}};
  const form={querySelectorAll:()=>controls,addEventListener(){}};
  const host={getBoundingClientRect:()=>({width})};
  const document={
    readyState:delayed?'interactive':'complete',
    documentElement:{clientWidth:viewport},
    querySelector:selector=>({
      '#public-ticket-form':form,'#status':status,'#public-turnstile-widget':host,
      '[data-realm-chip]':null
    })[selector] ?? (selector==='[data-realm-chip]'?null:generic)
  };
  const window={
    turnstile:{render:(selector,options)=>{renders.push({selector,...options});return 1;}},
    addEventListener:(name,callback)=>listeners.set(name,callback)
  };
  const completion=runInNewContext(publicTicketSource,{
    document,window,URLSearchParams,location:{search:'',pathname:'/public-tickets/sunveil'},
    requestAnimationFrame:callback=>queueMicrotask(callback),setTimeout,
    fetch:async (url,options)=>{
      requests.push({url,method:options?.method??'GET'});
      return {ok:true,json:async()=>({event:{accessMode:'public',name:'SUNVEIL',realm:'fire',minimumAge:21,ticketSalesOpen:salesOpen},turnstileSiteKey:'fixture-sitekey',applicationsReady:true})};
    }
  });
  if(delayed){
    // Allow all initial render work (including RAF callbacks) to run while
    // the geometry is still provisional, then deliver the window load.
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(renders.length,0,'Never choose an irreversible Turnstile size before layout styles finish');
    width=finalWidth;document.readyState='complete';listeners.get('load')?.();
  }
  await completion;
  assert.deepEqual(requests,[{url:'/api/app-config?event=sunveil',method:'GET'}]);
  if(!salesOpen){
    assert.equal(renders.length,0);
    assert.ok(controls.every(control=>control.disabled));
    assert.match(status.textContent,/not open yet/);
    return;
  }
  assert.equal(renders.length,1);
  assert.equal(renders[0].selector,'#public-turnstile-widget');
  assert.equal(renders[0].size,expected);
  assert.equal(renders[0].sitekey,'fixture-sitekey');
  assert.equal(renders[0].action,'public_ticket');
  assert.equal(renders[0].theme,'dark');
}
await publicTicketLayout({viewport:390,initialWidth:260,finalWidth:316,delayed:true,expected:'normal'});
await publicTicketLayout({viewport:320,initialWidth:246,finalWidth:246,delayed:true,expected:'compact'});
await publicTicketLayout({viewport:430,initialWidth:356,finalWidth:356,expected:'normal'});
await publicTicketLayout({viewport:390,initialWidth:260,finalWidth:316,delayed:true,salesOpen:false});
console.log('Public ticket Turnstile: delayed normal/compact geometry, already-loaded layout, preserved action and closed sales passed.');
