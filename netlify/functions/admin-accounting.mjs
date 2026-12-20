import {isAdmin} from './_admin-auth.mjs';
import {sameOrigin} from './_security.mjs';
import {json} from './_response.mjs';
import {LedgerError,boundedBody,normalize,transaction,applyOperation,readSummary,readList,readBill,readDocument} from './_cycle-accounting.mjs';
const headers={'Cache-Control':'no-store, private, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export async function handleLedger(req,commissioned=false){
 if(!isAdmin(req))return json({error:'Unauthorized.'},401,headers);
 if(!['GET','POST'].includes(req.method))return json({error:'Method not allowed.'},405,headers);
 if(globalThis.Netlify?.context?.deploy?.context!=='production'||new URL(req.url).origin!=='https://enterwildones.com')
   return json({error:'Production only.'},403,headers);
 if(commissioned!==true)return json({error:'Accounting is locked. Migration 008 and access controls require separate approval and verification.',locked:true},503,headers);
 try{
   if(req.method==='POST'){
     if(req.headers.get('origin')!=='https://enterwildones.com'||!sameOrigin(req))return json({error:'Origin not allowed.'},403,headers);
     const op=normalize(await boundedBody(req));
     return json(await transaction(false,c=>applyOperation(c,op)),200,headers);
   }
   const url=new URL(req.url),documentId=url.searchParams.get('documentId'),billId=url.searchParams.get('billId');
   if(documentId){const d=await transaction(true,c=>readDocument(c,documentId));return new Response(d.contents,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+d.filename+'"','Content-Security-Policy':"default-src 'none'; sandbox"}});}
   if(billId)return json(await transaction(true,c=>readBill(c,billId)),200,headers);
   return json(await transaction(true,c=>url.searchParams.get('view')==='summary'?readSummary(c):readList(c,url)),200,headers);
 }catch(err){
   if(err instanceof LedgerError)return json({error:err.message},err.status,headers);
   if(err.code==='42P01'||err.code==='42703')return json({error:'Accounting migration 008 must be applied and verified before use.'},503,headers);
   console.error('Accounting operation could not be verified.');
   return json({error:'Accounting operation unavailable. Retry the same request before recording another payment.'},503,headers);
 }
};
// The Netlify context is never forwarded as a commissioning flag.
export default req=>handleLedger(req,false);
export const config={path:'/api/admin/accounting'};
