import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source=readFileSync(new URL('../site/assets/js/bar.js',import.meta.url),'utf8');
const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
const packageData={ok:true,guestName:'<img src=x onerror=alert(1)>',package:{creditsRemaining:6,wristbandActivatedAt:'2026-01-01',wristbandCode:'QA'}};
async function fixture(authenticated=true){
 const dom={},events={},posts=[],timers=new Map();
 const context={AbortController,navigator:{onLine:true},document:{querySelector:s=>dom[s.slice(1)]??={value:'',hidden:false,textContent:''}},addEventListener:(k,fn)=>events[k]=fn,
  location:{reload(){}},setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn},clearTimeout:fn=>timers.delete(fn),
  fetch:async(path,opts)=>{
   assert.equal(path,'/api/bar');
   if(!opts?.body)return authenticated?response({authenticated:true,event:{name:'QA'}}):response({authenticated:false},401);
   const body=JSON.parse(opts.body);posts.push(body);return context.reply(body,opts);
  },reply:()=>response(packageData)};
 context.window=context;
 await runInNewContext(source,context);
 dom.token.value='fixture';
 return {dom,context,posts,events,timers};
}
test('failed login is visible on the sign-in screen and can be retried',async()=>{
 const {dom,context}=await fixture(false);
 context.reply=()=>response({error:'Invalid bar password'},401);
 await dom.loginBtn.onclick();
 assert.equal(dom.loginStatus.textContent,'Invalid bar password');
 assert.equal(dom.loginBtn.disabled,false);
 context.reply=()=>Promise.reject(Error('offline'));
 await dom.loginBtn.onclick();
 assert.match(dom.loginStatus.textContent,/unavailable/);
 context.reply=()=>response({ok:true,event:{name:'QA'}});
 dom.password.value='fixture secret';
 await dom.loginBtn.onclick();
 assert.equal(dom.login.hidden,true);
 assert.equal(dom.password.value,'');
});
test('lookup uses text only; editing a token invalidates prior permission to redeem',async()=>{
 const {dom,posts}=await fixture();
 await dom.lookupBtn.onclick();
 assert.equal(dom.result.innerHTML,undefined);
 assert.match(dom.result.textContent,/<img src=x/);
 assert.equal(dom.controls.hidden,false);
 dom.token.value='another';dom.token.oninput();
 assert.equal(dom.controls.hidden,true);
 await dom.redeemBtn.onclick();
 assert.equal(posts.length,1);
});
test('redemption does not retry automatically when the network fails or response is lost',async()=>{
 const {dom,context,posts}=await fixture();
 await dom.lookupBtn.onclick();
 let reject;context.reply=()=>new Promise((_,fail)=>{reject=fail});
 const pending=dom.redeemBtn.onclick();
 await dom.redeemBtn.onclick();
 assert.equal(posts.filter(x=>x.action==='redeem').length,1);
 reject(Error('connection interrupted'));await pending;
 assert.match(dom.result.textContent,/REDEMPTION UNCONFIRMED/);
 assert.equal(dom.controls.hidden,true);
 assert.equal(dom.redeemBtn.disabled,true);
 assert.equal(dom.lookupBtn.disabled,false);
});
test('late response after offline invalidation cannot show green or enable redemption',async()=>{
 const {dom,context,events}=await fixture();
 let finish;context.reply=()=>new Promise(resolve=>finish=resolve);
 const loading=dom.lookupBtn.onclick();context.navigator.onLine=false;events.offline();
 finish(response(packageData));await loading;
 assert.match(dom.result.textContent,/offline/);
 assert.equal(dom.controls.hidden,true);
 assert.equal(dom.result.className,'result bad');
});
test('confirmed debit clears controls until another verified lookup; zero never becomes NaN',async()=>{
 const {dom,context,posts}=await fixture();
 await dom.lookupBtn.onclick();
 context.reply=()=>response({ok:true,result:'redeemed',creditsRemaining:0});
 await dom.redeemBtn.onclick();
 assert.match(dom.result.textContent,/CREDIT REDEEMED · 0 credits/);
 assert.equal(dom.controls.hidden,true);
 assert.equal(dom.redeemBtn.disabled,true);
 await dom.redeemBtn.onclick();
 assert.equal(posts.filter(x=>x.action==='redeem').length,1);
});
