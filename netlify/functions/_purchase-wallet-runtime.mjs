import { readFile } from 'node:fs/promises';
import { connect } from 'node:http2';
import { PKPass } from 'passkit-generator';
import { env } from './_env.mjs';
import { blobStore } from './_blob-store.mjs';
import { appleWalletCertificates } from './_apple-wallet.mjs';
import { buildApplePurchasePass,applePurchaseWalletConfigured,googlePurchaseWalletConfig,patchGooglePurchasePass } from './_purchase-wallet.mjs';
import { createWalletRefresh,REFRESH_STORE } from './_purchase-wallet-refresh.mjs';

const ASSETS=['icon.png','icon@2x.png','icon@3x.png','logo.png','logo@2x.png','logo@3x.png'];
export async function signApplePurchase(doc,token=null){
 const assets=Object.fromEntries(await Promise.all(ASSETS.map(async n=>[n,await readFile(new URL('./wallet-assets/'+n,import.meta.url))])));
 const pass=new PKPass({...assets,'pass.json':Buffer.from(JSON.stringify(buildApplePurchasePass(doc,token)))},appleWalletCertificates());
 return pass.getAsBuffer();
}

// Only published production may register or update passes. Never use preview
// or staging credentials, even if configuration was copied by mistake.
export const refreshEnabled=()=>globalThis.Netlify?.context?.deploy?.context==='production'&&globalThis.Netlify?.context?.deploy?.published===true&&env('WILDONES_PURCHASE_WALLET_REFRESH_ENABLED')==='true';
function pushApple(pushToken,passType){
 const certs=appleWalletCertificates();
 if(!certs||!applePurchaseWalletConfigured())return Promise.reject(Error('Apple signing unavailable'));
 // Wallet update push uses the existing Pass Type ID certificate, a device
 // token supplied by Wallet, and an empty JSON payload. No customer data.
 return new Promise((resolve,reject)=>{
   let client,timer,done=false;
   const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);client?.destroy();error?reject(Error('Apple update unavailable')):resolve(result);};
   try{
     client=connect('https://api.push.apple.com',{cert:certs.signerCert,key:certs.signerKey,passphrase:certs.signerKeyPassphrase,ALPNProtocols:['h2']});
     timer=setTimeout(()=>finish(true),5000);
     client.on('error',()=>finish(true));
     const stream=client.request({':method':'POST',':path':'/3/device/'+pushToken,'apns-topic':passType,'apns-priority':'10','content-type':'application/json'});
     let status,body='';
     stream.setEncoding('utf8');stream.on('response',h=>{status=h[':status'];});stream.on('data',x=>{if(body.length<1024)body+=x;});
     stream.on('error',()=>finish(true));
     stream.on('end',()=>{
       let reason;try{reason=JSON.parse(body).reason;}catch{}
       if(status===200)finish(false,'accepted');
       else if(status===410||(status===400&&reason==='BadDeviceToken'))finish(false,'invalid');
       else finish(true);
     });
     stream.end('{}');
   }catch{finish(true);}
 });
}
export function walletRefreshRuntime(){
 const passType=env('WILDONES_APPLE_PASS_TYPE_ID'),google=googlePurchaseWalletConfig();
 return createWalletRefresh({store:blobStore(REFRESH_STORE),read:(store,key)=>blobStore(store).get(key,{type:'json'}),passType,
   googleIdentity:google?google.issuer+'|'+google.classId:null,signApple:signApplePurchase,
   sendApple:token=>pushApple(token,passType),
   patchGoogle:doc=>{if(!google)throw Error('Google Wallet unavailable');return patchGooglePurchasePass(google,doc);}});
}
