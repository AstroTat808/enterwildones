import { readVerifiedPassportSession } from './_passport-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { googlePurchaseWalletConfig,issueGooglePurchasePass,purchaseWalletCapabilities } from './_purchase-wallet.mjs';
import { createPurchaseWalletHandler } from './_purchase-wallet-handler.mjs';
import { refreshEnabled,walletRefreshRuntime,signApplePurchase } from './_purchase-wallet-runtime.mjs';

export default createPurchaseWalletHandler({sessionFor:readVerifiedPassportSession,
 read:(store,key)=>blobStore(store).get(key,{type:'json'}),capabilities:purchaseWalletCapabilities,
 apple:signApplePurchase,google:doc=>issueGooglePurchasePass(googlePurchaseWalletConfig(),doc),
 track:(provider,identity,doc)=>refreshEnabled()?walletRefreshRuntime().track(provider,identity,doc):null});
export const config={path:'/api/passport/purchase-wallet'};
