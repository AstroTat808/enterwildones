import { env } from './_env.mjs';
import { clean, clientIp } from './_response.mjs';

// Explicit, temporary QA exception. Never trust arbitrary netlify.app hosts or
// use Origin / forwarded headers to choose where a Passport token is emailed.
const WALLET_PREVIEW_ORIGIN='https://deploy-preview-104--enterwildones-staging.netlify.app';
const WALLET_PREVIEW_HOST=new URL(WALLET_PREVIEW_ORIGIN).hostname;
export function trustedWalletPreviewOrigin(req,context=globalThis.Netlify?.context){
  if(context?.deploy?.context!=='deploy-preview'||context?.site?.name!=='enterwildones-staging')return '';
  try{return new URL(req.url).origin===WALLET_PREVIEW_ORIGIN?WALLET_PREVIEW_ORIGIN:'';}catch{return '';}
}
function hosts(){
  const h=new Set(['enterwildones.com','www.enterwildones.com']);
  for(const value of [env('WILDONES_SITE_URL'),env('URL'),env('DEPLOY_PRIME_URL')]){
    if(value)try{const host=new URL(value).hostname;if(host!==WALLET_PREVIEW_HOST)h.add(host);}catch{}
  }
  return h;
}
export async function verifyTurnstile(req,token,action='access_request',context=globalThis.Netlify?.context){
  const secret=clean(env('WILDONES_TURNSTILE_SECRET_KEY'),500);
  const siteKey=clean(env('WILDONES_TURNSTILE_SITE_KEY'),500);
  if(!secret||!siteKey)return{ok:false,error:'Bot protection is temporarily unavailable.'};
  const responseToken=clean(token,4096);
  if(!responseToken)return{ok:false,error:'Complete the security check and try again.'};
  const previewOrigin=trustedWalletPreviewOrigin(req,context);
  let requestHost='';
  try{requestHost=new URL(req.url).hostname;}catch{}
  if(requestHost===WALLET_PREVIEW_HOST&&!previewOrigin)return{ok:false,error:'The security check came from an unexpected host.'};
  let response;
  try{response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({secret,response:responseToken,remoteip:clientIp(req)}),signal:AbortSignal.timeout(10000)});}
  catch{return{ok:false,error:'The security check could not be verified.'};}
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.success!==true)return{ok:false,error:'The security check could not be verified.'};
  if(previewOrigin){
    if(result.action!==action)return{ok:false,error:'The security check was invalid.'};
    if(result.hostname!==WALLET_PREVIEW_HOST)return{ok:false,error:'The security check came from an unexpected host.'};
    return{ok:true,previewOrigin};
  }
  // Existing production policy is unchanged; preview tokens cannot be reused there.
  if(result.action&&result.action!==action)return{ok:false,error:'The security check was invalid.'};
  if(result.hostname&&!hosts().has(result.hostname))return{ok:false,error:'The security check came from an unexpected host.'};
  return{ok:true};
}
