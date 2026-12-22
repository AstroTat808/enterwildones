// Wallet reference passes are not admission credentials. Receipt data remains
// authoritative in the signed-in Passport; Wallet only contains a snapshot.
import { createHash, createPrivateKey } from 'node:crypto';
import { env } from './_env.mjs';
import { appleWalletCertificates } from './_apple-wallet.mjs';
import { formatPurchaseMoney, formatPurchaseDate, receiptUrl, vipDocumentUrl } from './_purchase-documents.mjs';
const ORIGIN='https://enterwildones.com';
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,40);
const validClass=(issuer,id)=>typeof id==='string'&&id.startsWith(issuer+'.')&&/^[A-Za-z0-9_.-]+$/.test(id);
export function applePurchaseWalletConfigured(){
  return Boolean(env('WILDONES_APPLE_PASS_TYPE_ID')&&env('WILDONES_APPLE_TEAM_ID')&&appleWalletCertificates());
}
export function googlePurchaseWalletConfig(){
  if(env('WILDONES_GOOGLE_WALLET_ENABLED')!=='true')return null;
  const issuer=env('WILDONES_GOOGLE_WALLET_ISSUER_ID'),email=env('WILDONES_GOOGLE_WALLET_SERVICE_EMAIL');
  const classId=env('WILDONES_GOOGLE_WALLET_DOCUMENT_CLASS');
  if(!/^\d+$/.test(issuer)||!email.endsWith('.gserviceaccount.com')||!validClass(issuer,classId))return null;
  try{
    const key=createPrivateKey(env('WILDONES_GOOGLE_WALLET_PRIVATE_KEY').replaceAll('\\n','\n'));
    return key.asymmetricKeyType==='rsa'?{issuer,email,key,classId}:null;
  }catch{return null;}
}
export function purchaseWalletCapabilities(){return {apple:applePurchaseWalletConfigured(),google:Boolean(googlePurchaseWalletConfig())};}
export function purchaseWalletModel(event,ticket,state,kind,reference){
  if(!event||!ticket||ticket.eventId!==event.eventId||ticket.sandboxReconciliationId)return null;
  const vip=kind==='vip';
  const receipt=kind==='receipt'?state.receipts.find(r=>r.ref===reference&&r.ticketId===ticket.ticketId&&r.test===false):null;
  if(vip?(!state.vip||state.vip.ticketId!==ticket.ticketId||state.vip.test!==false):!receipt)return null;
  const label=vip?'VIP reference pass':'Payment receipt';
  const id='document-'+hash(event.eventId+'|'+ticket.ticketId+'|'+(vip?'vip':receipt.ref));
  const path=vip?vipDocumentUrl(event.eventId,ticket.ticketId):receiptUrl(event.eventId,ticket.ticketId,receipt.ref);
  const note=vip?'Keepsake only — not valid for admission. Open Passport for current verified benefits and the waiver-protected admission QR.':'Payment reference — not valid for admission. Sign in for the current itemized PDF and payment status.';
  return {id,label,eventName:event.name,slug:event.slug,reference:vip?ticket.ticketId:receipt.ref,
    status:vip?'VIP benefits active':receipt.state,benefits:vip?(state.vip.benefits||[]):[],netAmount:vip||receipt.net===null?null:formatPurchaseMoney(receipt.net,receipt.currency),
    originalAmount:vip?null:formatPurchaseMoney(receipt.total,receipt.currency),date:vip?formatPurchaseDate(event.startsAt,event,false):formatPurchaseDate(receipt.paidAt,event,false),
    background:vip?'#c5a15f':event.theme.background,foreground:vip?'#171006':event.theme.foreground,
    accent:vip?'#221708':event.theme.accent,link:ORIGIN+path,note};
}
const rgb=h=>'rgb('+[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)).join(', ')+')';
export function buildApplePurchasePass(doc,update=null){
  return {formatVersion:1,passTypeIdentifier:env('WILDONES_APPLE_PASS_TYPE_ID'),teamIdentifier:env('WILDONES_APPLE_TEAM_ID'),
    organizationName:'Wild Ones LLC',...(update?{webServiceURL:ORIGIN+'/api/wallet/purchase-updates',authenticationToken:update}:{}),...(doc.inactive?{voided:true}:{}),description:doc.eventName+' '+doc.label,serialNumber:doc.id,groupingIdentifier:'purchase-documents-'+doc.slug,
    logoText:doc.eventName,foregroundColor:rgb(doc.foreground),backgroundColor:rgb(doc.background),labelColor:rgb(doc.accent),sharingProhibited:true,
    generic:{primaryFields:[{key:'title',label:'NOT FOR ADMISSION',value:doc.label}],
      secondaryFields:[{key:'status',label:'CURRENT STATUS',value:doc.status},{key:'date',label:'DATE',value:doc.date},...(doc.originalAmount?[{key:'amount',label:'ORIGINAL AMOUNT',value:doc.originalAmount}]:[])],
      auxiliaryFields:[{key:'reference',label:'REFERENCE',value:doc.reference}],
      backFields:[...(doc.netAmount?[{key:'net',label:'Verified net payment',value:doc.netAmount}]:[]),...(doc.benefits?.length?[{key:'benefits',label:'Verified VIP benefits',value:doc.benefits.join(' · ')}]:[]),{key:'pdf',label:'Current PDF in Passport',value:doc.link,attributedValue:'<a href="'+doc.link.replaceAll('&','&amp;')+'">Sign in and download PDF</a>'},{key:'passport',label:'Passport sign-in',value:ORIGIN+'/passport',attributedValue:'<a href="'+ORIGIN+'/passport">Open Passport</a>'},{key:'notice',label:'About this pass',value:doc.note}]}};
}
const localized=value=>({defaultValue:{language:'en-US',value}});
export function buildGooglePurchaseObject(config,doc){
  return {id:config.issuer+'.'+doc.id,classId:config.classId,state:doc.inactive?'INACTIVE':'ACTIVE',
    cardTitle:localized('Wild Ones · '+doc.eventName),header:localized(doc.label),subheader:localized('NOT FOR ADMISSION'),
    hexBackgroundColor:doc.background,
    logo:{sourceUri:{uri:ORIGIN+'/assets/images/realms/'+doc.slug+'-email.png'},contentDescription:localized(doc.eventName)},
    textModulesData:[{id:'status',header:'Current status',body:doc.status},{id:'details',header:'Verified details',body:doc.benefits?.length?doc.benefits.join(' · '):doc.netAmount?'Net payment: '+doc.netAmount:'Open Passport for details'},{id:'reference',header:'Reference',body:doc.reference},{id:'snapshot',header:doc.originalAmount?'Original amount · '+doc.originalAmount:doc.date,body:doc.note}],
    linksModuleData:{uris:[{id:'pdf',uri:doc.link,description:'Current PDF (sign-in required)'},{id:'passport',uri:ORIGIN+'/passport',description:'Open Passport'}]}};
}
async function googlePurchaseRequest(config,doc,fetcher){
  // Load the existing signing implementation only on explicit Google issuance.
  const {signGoogleJwt}=await import('./_google-wallet.mjs');
  const now=Math.floor(Date.now()/1000),tokenUrl='https://oauth2.googleapis.com/token';
  const assertion=signGoogleJwt(config,{iss:config.email,scope:'https://www.googleapis.com/auth/wallet_object.issuer',aud:tokenUrl,iat:now,exp:now+3600});
  const auth=await fetcher(tokenUrl,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(8000)});
  if(!auth.ok)throw Error('Wallet authorization unavailable');
  const {access_token:token}=await auth.json();
  if(typeof token!=='string'||!token)throw Error('Wallet authorization unavailable');
  const object=buildGooglePurchaseObject(config,doc),endpoint='https://walletobjects.googleapis.com/walletobjects/v1/genericObject';
  const send=(url,method)=>fetcher(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(object),signal:AbortSignal.timeout(8000)});
  return {object,endpoint,send,now,signGoogleJwt};
}
export async function issueGooglePurchasePass(config,doc,{fetcher=fetch}={}){
  const {object,endpoint,send,now,signGoogleJwt}=await googlePurchaseRequest(config,doc,fetcher);
  let response=await send(endpoint,'POST');if(response.status===409)response=await send(endpoint+'/'+encodeURIComponent(object.id),'PATCH');
  if(!response.ok)throw Error('Wallet pass unavailable');
  return 'https://pay.google.com/gp/v/save/'+signGoogleJwt(config,{iss:config.email,aud:'google',typ:'savetowallet',iat:now,origins:[ORIGIN],payload:{genericObjects:[{id:object.id}]}});
}

// Existing opted-in objects only: a refresh never creates a pass or save link.
export async function patchGooglePurchasePass(config,doc,{fetcher=fetch}={}){
  const {object,endpoint,send}=await googlePurchaseRequest(config,doc,fetcher);
  const response=await send(endpoint+'/'+encodeURIComponent(object.id),'PATCH');
  if(!response.ok)throw Error('Wallet refresh unavailable');
}
