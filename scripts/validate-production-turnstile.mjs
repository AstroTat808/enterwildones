import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
