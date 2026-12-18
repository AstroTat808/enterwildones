import {scanHealth,saveDailyHealth} from './_passport-health.mjs';
export default async()=>{
 if(globalThis.Netlify?.context?.deploy?.context!=='production')return new Response('Production only',{status:403});
 try{await saveDailyHealth(await scanHealth());return new Response('Passport health snapshot recorded');}
 catch{return new Response('Health scan unavailable',{status:503});}
};
export const config={schedule:'0 18 * * *'};
