import { refreshEnabled,walletRefreshRuntime } from './_purchase-wallet-runtime.mjs';
import { applePurchaseWalletConfigured } from './_purchase-wallet.mjs';
export default async req=>{
 if(!refreshEnabled()||!applePurchaseWalletConfigured()||new URL(req.url).origin!=='https://enterwildones.com')
  return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
 try{return await walletRefreshRuntime().appleHandler(req);}
 catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});}
};
export const config={path:'/api/wallet/purchase-updates/v1/*'};
