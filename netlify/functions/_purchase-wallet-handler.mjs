import { STORES,eventKey } from './_stores.mjs';
import { getEvent } from './_events.mjs';
import { json } from './_response.mjs';
import { validTicketId } from './_purchase-documents.mjs';
import { purchaseState } from './_purchase-records.mjs';
import { purchaseWalletModel } from './_purchase-wallet.mjs';
import { sameOrigin } from './_security.mjs';
export function createPurchaseWalletHandler({sessionFor,read,capabilities,apple,google,track=null,stateFor=purchaseState}){
 return async req=>{
  if(!['GET','POST'].includes(req.method))return json({error:'Method not allowed.'},405,{Allow:'GET, POST'});
  if(req.method==='POST'&&(!sameOrigin(req)||![new URL(req.url).origin,'https://enterwildones.com'].includes(req.headers.get('origin'))))return json({error:'Origin not allowed.'},403);
  try{
   const session=await sessionFor(req);
   if(!session)return json({error:'Passport sign-in required.'},401);
   const user=await read(STORES.users,session.userId);
   if(user?.userId!==session.userId||user.status!=='active'||user.email!==session.email)return json({error:'Passport sign-in required.'},401);
   let input;
   if(req.method==='GET')input=Object.fromEntries(new URL(req.url).searchParams);
   else {
    if(!req.headers.get('content-type')?.startsWith('application/json'))return json({error:'JSON required.'},415);
    try{const body=await req.text();if(body.length>1024)return json({error:'Invalid request.'},400);input=JSON.parse(body);}catch{return json({error:'Invalid request.'},400);}
   }
   const {eventId,ticketId,kind,receipt}=input||{},event=getEvent(eventId);
   if(!event||event.eventId!==eventId||!validTicketId(ticketId)||!['vip','receipt'].includes(kind)||(kind==='receipt'?!/^WO-[A-Z]{3}-[A-F0-9]{20}$/.test(receipt||''):receipt!=null))return json({error:'Document not found.'},404);
   const ticket=await read(STORES.tickets,eventKey(eventId,ticketId));
   if(ticket?.ticketId!==ticketId||ticket.eventId!==eventId||ticket.userId!==session.userId||ticket.sandboxReconciliationId)return json({error:'Document not found.'},404);
   const model=purchaseWalletModel(event,ticket,await stateFor(event,ticket,null,{read,liveOnly:true}),kind,receipt);
   if(!model)return json({error:'Document not available.'},404);
   const supported=capabilities();
   if(req.method==='GET'){
    if(!supported.apple)return json({error:'Apple Wallet not configured. Download the PDF instead.'},503);
    const update=track?await track('apple',{eventId,ticketId,userId:session.userId,kind,reference:receipt??null},model):null;
    const bytes=await apple(model,update?.token||null);
    return new Response(bytes,{headers:{'Content-Type':'application/vnd.apple.pkpass','Content-Disposition':'attachment; filename="'+model.id+'.pkpass"','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
   }
   if(!supported.google)return json({error:'Google Wallet not configured. Download the PDF instead.'},503);
   const identity={eventId,ticketId,userId:session.userId,kind,reference:receipt??null};
   if(track)await track('google',identity,model);
   const url=await google(model);
   if(track)await track('google',identity,model);
   return json({url});
  }catch{return json({error:'Wallet pass temporarily unavailable. Download the PDF instead.'},503);}
 };
}
