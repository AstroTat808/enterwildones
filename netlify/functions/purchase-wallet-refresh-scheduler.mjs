import { refreshEnabled,walletRefreshRuntime } from './_purchase-wallet-runtime.mjs';
import { applePurchaseWalletConfigured,googlePurchaseWalletConfig } from './_purchase-wallet.mjs';
export default async()=>{
 if(!refreshEnabled())return Response.json({enabled:false});
 try{
   const result=await walletRefreshRuntime().sweep({limit:4,appleEnabled:applePurchaseWalletConfigured(),googleEnabled:Boolean(googlePurchaseWalletConfig())});
   // Report counts, never device tokens, user IDs or purchase details.
   return Response.json({enabled:true,...result},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({enabled:true,error:'wallet_refresh_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
};
export const config={schedule:'*/15 * * * *'};
