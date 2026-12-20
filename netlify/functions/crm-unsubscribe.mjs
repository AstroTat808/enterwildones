import {verifyToken} from './_crm-policy.mjs';
import {blobStore} from './_blob-store.mjs';
import {env} from './_env.mjs';
export default async req=>{
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'"};
 const page=(body,status=200)=>new Response('<meta name="viewport" content="width=device-width,initial-scale=1"><h1>Wild Ones</h1>'+body,{headers,status});
 const url=new URL(req.url),token=url.searchParams.get('token')||'';
 if(url.origin!=='https://enterwildones.com'||globalThis.Netlify?.context?.deploy?.context!=='production'||!verifyToken(env('WILDONES_ADMIN_SESSION_SECRET'),token))return page('Invalid unsubscribe link.',400);
 if(req.method==='GET')return page('<form method="post"><button>Unsubscribe from Wild Ones marketing emails</button></form>');
 if(req.method!=='POST')return page('Method unavailable.',405);
 try{await blobStore('wildones-crm-optouts').setJSON(token.slice(0,64),{at:new Date().toISOString()});return page('Unsubscribed. Ticket and account emails are unaffected.');}
 catch{return page('Could not save your preference. Please try again.',503)}
};
export const config={path:'/unsubscribe/wildones'};
