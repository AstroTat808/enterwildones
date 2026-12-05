import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { verifyTurnstile,trustedWalletPreviewOrigin } from '../netlify/functions/_turnstile.mjs';
const origin='https://deploy-preview-104--enterwildones-staging.netlify.app',host=new URL(origin).hostname;
const production='https://enterwildones.com';
const ctx={deploy:{context:'deploy-preview'},site:{name:'enterwildones-staging'}};
const prod={deploy:{context:'production'},site:{name:'enterwildones'}};
const wrongSite={...ctx,site:{name:'unrelated-site'}};
const request=(o,headers={})=>new Request(o+'/api/passport/request',{method:'POST',headers});
const action='passport_login';
process.env.WILDONES_TURNSTILE_SECRET_KEY='fixture-secret';
process.env.WILDONES_TURNSTILE_SITE_KEY='fixture-sitekey';
process.env.WILDONES_SITE_URL=production;
delete process.env.URL;delete process.env.DEPLOY_PRIME_URL;
const realFetch=globalThis.fetch;
let result={success:true,hostname:host,action};
let calls=0;
globalThis.fetch=async(url,options)=>{
  calls++;
  assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(options.body.get('secret'),'fixture-secret');
  assert.equal(options.body.get('response'),'fixture-token');
  return Response.json(result);
};
try{
  assert.equal(trustedWalletPreviewOrigin(request(origin),ctx),origin);
  assert.equal(trustedWalletPreviewOrigin(request(origin),prod),'');
  assert.equal(trustedWalletPreviewOrigin(request(origin),wrongSite),'');
  assert.equal(trustedWalletPreviewOrigin(request('https://unrelated.netlify.app',{origin,'x-forwarded-host':host}),ctx),'');
  const check=(req,context=ctx)=>verifyTurnstile(req,'fixture-token',action,context);
  assert.deepEqual(await check(request(origin)),{ok:true,previewOrigin:origin});
  for(const invalid of [{success:false,hostname:host,action},{success:true,hostname:'unrelated.netlify.app',action},{success:true,hostname:'enterwildones.com',action},{success:true,hostname:host,action:'other'},{success:true,hostname:host},{success:true,action}]){
    result=invalid;assert.equal((await check(request(origin))).ok,false,JSON.stringify(invalid));
  }
  result={success:true,hostname:host,action};
  assert.equal((await check(request(origin),prod)).ok,false);
  assert.equal((await check(request(origin),wrongSite)).ok,false);
  assert.equal((await check(request(production),prod)).ok,false);
  process.env.DEPLOY_PRIME_URL=origin;
  assert.equal((await check(request(production),prod)).ok,false,'Preview host must not be accepted in production through env');
  assert.equal((await check(request('https://unrelated.netlify.app',{origin,'x-forwarded-host':host}),ctx)).ok,false);
  result={success:true,hostname:'enterwildones.com',action};
  assert.deepEqual(await check(request(production),prod),{ok:true});
  assert.ok(calls>0,'Siteverify required');
  const source=await readFile(new URL('../netlify/functions/passport-request.mjs',import.meta.url),'utf8');
  assert.ok(source.includes('await send(user.email,token,turnstile.previewOrigin)'));
  assert.ok(source.includes("previewOrigin||env('WILDONES_SITE_URL')"));
  console.log('Wallet preview Turnstile: exact staging host, trusted deploy/site, verified action, rejection of foreign and production replay, and safe email origin wiring passed.');
}finally{globalThis.fetch=realFetch;}
