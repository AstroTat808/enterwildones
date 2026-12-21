import { readFile } from 'node:fs/promises';
import { PKPass } from 'passkit-generator';
import { readVerifiedPassportSession } from './_passport-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { appleWalletCertificates } from './_apple-wallet.mjs';
import { buildApplePurchasePass,googlePurchaseWalletConfig,issueGooglePurchasePass,purchaseWalletCapabilities } from './_purchase-wallet.mjs';
import { createPurchaseWalletHandler } from './_purchase-wallet-handler.mjs';
const ASSETS=['icon.png','icon@2x.png','icon@3x.png','logo.png','logo@2x.png','logo@3x.png'];
async function apple(doc){
 const assets=Object.fromEntries(await Promise.all(ASSETS.map(async name=>[name,await readFile(new URL('./wallet-assets/'+name,import.meta.url))])));
 const pass=new PKPass({...assets,'pass.json':Buffer.from(JSON.stringify(buildApplePurchasePass(doc)))},appleWalletCertificates());
 return pass.getAsBuffer();
}
export default createPurchaseWalletHandler({sessionFor:readVerifiedPassportSession,read:(store,key)=>blobStore(store).get(key,{type:'json'}),capabilities:purchaseWalletCapabilities,apple,google:doc=>issueGooglePurchasePass(googlePurchaseWalletConfig(),doc)});
export const config={path:'/api/passport/purchase-wallet'};
