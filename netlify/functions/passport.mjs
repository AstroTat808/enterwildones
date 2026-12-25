import {purchaseWalletCapabilities} from './_purchase-wallet.mjs';
import {purchaseState} from './_purchase-records.mjs';
import {receiptUrl,vipDocumentUrl,formatPurchaseMoney,formatPurchaseDate} from './_purchase-documents.mjs';
import {wallet} from './_benefits.mjs';
import {milestones,rewardStore} from './_reward-rules.mjs';
import {guestLoyalty,salePhase,currentRules} from './_champion-access.mjs';
import {recordVerifiedPassportLoad} from './_passport-login-evidence.mjs';
import {loginAddress} from './_passport-auth.mjs';
import {passwordsEnabled,credentialState} from './_password-store.mjs';
import {pilotStep} from './_passport-cohort.mjs';
import { rewardState,claimedEndorsement } from './_cycle-rewards.mjs';
import { aurevaVipUpgrade } from './_addons.mjs';
import { runtimeEvent } from './_sales-control.mjs';
import { waiverGate } from './_waiver-evidence.mjs';
import { googleWalletConfig } from './_google-wallet.mjs';
import { makeTicketToken } from './_ticket-token.mjs';
import { blobStore } from './_blob-store.mjs';
import { listEvents,toPublicEvent } from './_events.mjs';
import { checkoutAllowed } from './_checkout-access.mjs';
import { clearPassportCookie,readVerifiedPassportSession } from './_passport-auth.mjs';
import { json } from './_response.mjs';
import { STORES } from './_stores.mjs';
import { verifyAdminSession } from './_admin-auth.mjs';
import { parseCookies } from './_security.mjs';
import { communityEnabled,legacyFor,legacyRecognitionFor } from './_community.mjs';
import { membership,validAttendance } from './_community-policy.mjs';

async function userRecords(storeName,eventId,userId){const store=blobStore(storeName),listed=await store.list({prefix:`${eventId}/`}),out=[];for(const {key} of listed.blobs||[]){const value=await store.get(key,{type:'json'}).catch(()=>null);if(value?.eventId===eventId&&value?.userId===userId)out.push(value);}return out;}
export default async(req)=>{
  if(req.method==='DELETE')return json({ok:true},200,{'Set-Cookie':clearPassportCookie()});
  const session=await readVerifiedPassportSession(req);
  if(req.method!=='GET')return json({error:'Method not allowed.'},405);
  if(!session)return json({authenticated:false},401);
  const user=await blobStore(STORES.users).get(session.userId,{type:'json'}).catch(()=>null);
  if(!user||user.status!=='active'||user.email!==session.email)return json({authenticated:false},401);
  const realms=[];
  for(const originalEvent of listEvents({includeHidden:true})){
    const event=await runtimeEvent(originalEvent);
    const [applications,invitations,tickets,entitlements,checkins]=await Promise.all([
      userRecords(STORES.applications,event.eventId,user.userId),
      userRecords(STORES.invitations,event.eventId,user.userId),
      userRecords(STORES.tickets,event.eventId,user.userId),
      userRecords(STORES.entitlements,event.eventId,user.userId),
      userRecords(STORES.checkins,event.eventId,user.userId)
    ]);
    const historicalSandboxTickets=tickets.filter(t=>t.status==='void'&&t.sandboxReconciliationId).map(t=>({ticketId:t.ticketId,status:t.status,issuedAt:t.issuedAt,reconciledAt:t.sandboxReconciledAt}));
    const ticket=tickets.filter(t=>!(t.status==='void'&&t.sandboxReconciliationId)).sort((a,b)=>String(b.issuedAt||'').localeCompare(String(a.issuedAt||'')))[0]||null;
    const invitation=invitations.sort((a,b)=>String(b.redeemedAt||b.createdAt||'').localeCompare(String(a.redeemedAt||a.createdAt||'')))[0]||null;
    const application=applications[0]||null;
    const purchaseAvailable=Boolean(!ticket&&invitation&&invitation.status==='redeemed'&&Number(invitation.maxTickets||1)===1&&checkoutAllowed(event,invitation,user.email,application?.email));
    const waiverState=ticket&&['paid','checked_in'].includes(ticket.status)?await waiverGate(ticket).catch(()=>null):null;
    const documents=await Promise.all(tickets.filter(t=>!t.sandboxReconciliationId).map(async t=>({
      ticketId:t.ticketId,...await purchaseState(event,t,entitlements.filter(x=>x.ticketId===t.ticketId)).catch(()=>({receipts:[],vip:null}))
    })));
    const currentDocuments=documents.find(d=>d.ticketId===ticket?.ticketId);
    const receipts=documents.flatMap(d=>d.receipts.map(r=>({
      reference:r.ref,kind:r.kind,amount:formatPurchaseMoney(r.total,r.currency),state:r.state,
      purchasedAt:formatPurchaseDate(r.paidAt,event),url:receiptUrl(event.eventId,d.ticketId,r.ref)
    })));
    const nativeDocumentWallet=purchaseWalletCapabilities();
    realms.push({
      event:toPublicEvent(event),
      application,
      invitation:invitation?{invitationId:invitation.invitationId,status:invitation.status,redeemedAt:invitation.redeemedAt||null,maxTickets:invitation.maxTickets||1}:null,
      purchaseAvailable,
      commissioningAccess:Boolean(purchaseAvailable&&!event.ticketSalesOpen),
      ticket:ticket?{ticketId:ticket.ticketId,ticketUrl:['paid','checked_in'].includes(ticket.status)&&makeTicketToken(ticket)?`/ticket?token=${encodeURIComponent(makeTicketToken(ticket))}`:null,status:ticket.status,passType:ticket.passType||null,issuedAt:ticket.issuedAt,checkedInAt:ticket.checkedInAt,waiverSignedAt:ticket.waiverSignedAt}:null,
      vipUpgrade:aurevaVipUpgrade(event.eventId,ticket,entitlements.filter(x=>x.ticketId===ticket?.ticketId)),
      receipts,
      nativeDocumentWallet,
      vipDocumentUrl:currentDocuments?.vip?vipDocumentUrl(event.eventId,ticket.ticketId):null,
      historicalSandboxTickets,
      entitlements:entitlements.filter(x=>x.ticketId===ticket?.ticketId).map(x=>({addonType:x.addonType,status:x.status,purchasedAt:x.purchasedAt,creditsPurchased:x.creditsPurchased??null,creditsRedeemed:x.creditsRedeemed??null,creditsRemaining:x.creditsRemaining??null,departureTime:x.departureTime??null})),
      waiverSigned:Boolean(waiverState?.ready),
      participantWaiverSigned:Boolean(waiverState?.baseSigned),
      lateWaiverRequired:Boolean(waiverState?.lateRequired),
      lateWaiverSigned:Boolean(waiverState?.lateSigned),
      googleWalletAvailable:Boolean(googleWalletConfig(event.eventId)),
      checkedIn:Boolean(checkins.length),
      verifiedAttendance:tickets.some(t=>validAttendance(event,t,checkins,user.userId))
    });
  }
  const enabled=communityEnabled();
  // Recognition is independently read-only; disabled community access stays disabled.
  const legacy=enabled?await legacyFor(user.userId):await legacyFor(user.userId).catch(()=>null);
  const recognition=await legacyRecognitionFor(user,legacy).catch(()=>null);
  const member=enabled?membership(realms,legacy):null;
  if(member){for(const realm of realms){realm.cycleCompleted=member.realms.includes(realm.event.realm);realm.grandfathered=realm.event.realm==='night'&&member.grandfatheredNight&&!realm.verifiedAttendance;const endorsed=member.trusted?false:Boolean(await claimedEndorsement(user,realm.event));realm.memberAccess=(member.trusted||endorsed)&&!realm.ticket&&!realm.invitation&&realm.event.ticketSalesOpen&&Date.now()<Date.parse(realm.event.startsAt);if(realm.memberAccess)realm.purchaseAvailable=true;}}
  const benefits=await wallet(blobStore(rewardStore),user.userId,listEvents({includeHidden:true})).catch(()=>null);
  const policy=await currentRules().catch(()=>null);
  const reward=policy?await guestLoyalty(user,policy):null;
  const awards=await milestones(blobStore(rewardStore),user.userId,reward?.score.tier).catch(()=>null);
  for(const realm of realms){
    const window=salePhase(realm.event,Date.now(),policy);
    if(window.phase==='ordinary')continue;
    if(window.general)realm.saleWindow=window;
    if(window.phase!=='champion'||!reward?.eligible){
      realm.purchaseAvailable=false;
      realm.memberAccess=false;
    }
  }
  if(member)member.rewards=await rewardState(user,member);
  const completed=member?member.completed:realms.filter(r=>r.checkedIn).length;
  await pilotStep(user,"loaded");
  await recordVerifiedPassportLoad(user,session);
  const passwordEnabled=passwordsEnabled();
  const passwordSet=passwordEnabled?await credentialState(user.userId).then(state=>state.passwordSet).catch(()=>null):null;
  return json({authenticated:true,adminVipPreviewAvailable:verifyAdminSession(parseCookies(req).wildones_admin||''),emailSettings:true,passwordEnabled,passwordSet,passwordEnrollmentAvailable:passwordEnabled&&session.amr==='email'&&Boolean(session.enrollmentTokenId)&&Date.now()/1000-session.iat<=900,user:{userId:user.userId,email:(await loginAddress(user.userId))?.email||user.email,fullName:user.fullName,preferredName:user.preferredName},membership:member,legacyRecognition:recognition,benefits,awards,loyalty:reward?.score??null,cycle:{cycleId:realms[0]?.event?.cycleId||null,completed,total:realms.length,complete:member?member.complete:completed===realms.length},realms});
};
export const config={path:'/api/passport'};

