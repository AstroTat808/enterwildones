import {LEGACY_EVENT,validAttendance} from './_community-policy.mjs';
import {buildLifetimeSpending} from './_people-report.mjs';

const timestamp=v=>{
  if(typeof v!=='number'&&typeof v!=='string'&&!(v instanceof Date))return null;
  if(typeof v==='string'&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(v))return null;
  const ms=typeof v==='number'?v:v instanceof Date?v.getTime():Date.parse(v);
  return Number.isFinite(ms)&&ms>=0&&ms<=8640000000000000?new Date(ms).toISOString():null;
};
const state=v=>String(v??'unknown').slice(0,80).replaceAll('_',' ');
const amount=r=>Number.isSafeInteger(r.amountTotal)&&r.amountTotal>=0&&/^[a-z]{3}$/i.test(r.currency||'')?{cents:r.amountTotal,currency:r.currency.toUpperCase()}:null;

// Timeline events are derived from persisted timestamps and stable IDs. The
// directory already verified source claims; unrelated/ambiguous accounts are
// never joined using contact details. Undated events are explicitly undated.
export function buildPeopleTimeline(entry,data={},events=[],options={}){
  const owners=new Set(entry.accounts.map(a=>a.id)),timeline=new Map();
  const eventById=new Map(events.map(e=>[e.eventId,e]));
  const verifiedAttendance=new Map();
  const name=id=>id===LEGACY_EVENT?'NOCTURNE 2026 (historical)':eventById.get(id)?.name||id||null;
  let exceptions=0;
  const add=(id,category,title,at,meta={})=>{
    const row={id,category,title,at:timestamp(at),...meta};
    if(!timeline.has(id))timeline.set(id,row);
    else if(JSON.stringify(timeline.get(id))!==JSON.stringify(row))exceptions++;
  };
  const addApp=(a,id,who,eventId,source)=>{
    const prefix=source+':'+eventId+':'+id,meta={event:name(eventId),source,record:id,account:who,status:state(a.status)};
    add(prefix+':submitted','Applications','Application submitted',a.createdAt,meta);
    if(a.status!=='pending'||a.reviewedAt||a.decidedAt)add(prefix+':decision','Applications','Application decision',a.reviewedAt||a.decidedAt,meta);
  };
  for(const a of entry.accounts){
    add('passport:'+a.id+':created','Passport','Passport created',a.createdAt,{account:a.id,source:'Passport',status:state(a.status)});
    if(a.login)add('passport:'+a.id+':activation','Passport','Activation recorded',a.login,{account:a.id,source:'Passport'});
  }
  for(const a of entry.requests){
    const m=entry.memberships.find(m=>m.sourceId===a.sourceId);
    addApp(a,a.sourceId,m?.userId??null,LEGACY_EVENT,'Historical archive');
  }
  for(const m of entry.memberships){
    const meta={event:name(LEGACY_EVENT),account:m.userId,source:'Verified import',record:m.sourceId};
    add('legacy:'+m.sourceId+':imported','Passport','Historical membership imported',m.importedAt,{...meta,status:state(m.status)});
    if(m.recognition){
      add('legacy:'+m.sourceId+':attendance','Attendance','Verified NOCTURNE attendance',m.recognition.checkedInAt,{...meta,record:m.ticketId,status:'verified'});
      if(options.evidence)verifiedAttendance.set(LEGACY_EVENT,m.recognition.checkedInAt);
    }
    else if(m.checkedInAt||m.attendance==='verified')add('legacy:'+m.sourceId+':attendance','Attendance','Historical attendance record — not currently verified',m.checkedInAt,{...meta,record:m.ticketId,status:state(m.status)});
    if(m.revokedAt)add('legacy:'+m.sourceId+':revoked','Passport','Historical membership revoked',m.revokedAt,meta);
  }
  const collections=['applications','invitations','tickets','payments','checkins'];
  const fields={applications:'applicationId',invitations:'invitationId',tickets:'ticketId',payments:'paymentId',checkins:'ticketId'};
  const references=new Map();
  for(const kind of collections)for(const {key,row:r} of data[kind]||[]){
    if(!r?.userId||!r.eventId||!r[fields[kind]]||key!==r.eventId+'/'+r[fields[kind]])continue;
    const ref=kind+'|'+key;
    if(!references.has(ref))references.set(ref,new Set());
    references.get(ref).add(r.userId);
  }
  const owned=(kind,key,r)=>{
    if(!r||!owners.has(r.userId))return false;
    // Ignore index/pointer blobs rather than reporting them as transactions.
    if(kind==='payments'&&/(?:checkout-latest|addon-latest)\//.test(key))return false;
    if(!r.eventId||!r[fields[kind]]||key!==r.eventId+'/'+r[fields[kind]]){exceptions++;return false;}
    const refs=[[kind,r[fields[kind]]],['applications',r.applicationId],['invitations',r.invitationId],['tickets',r.ticketId],['payments',r.paymentId]];
    if(refs.some(([type,id])=>id&&[...(references.get(type+'|'+r.eventId+'/'+id)||[])].some(owner=>owner!==r.userId))){exceptions++;return false;}
    return true;
  };
  const ownedPayments=[];
  for(const kind of collections)for(const {key,row:r} of data[kind]||[]){
    if(!owned(kind,key,r))continue;
    if(kind==='payments')ownedPayments.push({key,row:r});
    const id=r[fields[kind]],prefix=kind+':'+key;
    const meta={event:name(r.eventId),account:r.userId,record:id,source:'Current '+kind,status:state(r.status),...(kind==='payments'?{amount:amount(r),mode:r.livemode===false||r.sandboxReconciliationId||/^cs_test_/.test(id)?'sandbox':/^cs_live_/.test(id)?'live':'unverified'}:{})};
    if(kind==='applications'){addApp(r,id,r.userId,r.eventId,'Current applications');continue;}
    if(kind==='invitations'){
      add(prefix+':issued','Applications','Invitation issued',r.createdAt,meta);
      if(r.redeemedAt)add(prefix+':redeemed','Applications','Invitation redeemed',r.redeemedAt,meta);
      if(r.fulfilledAt)add(prefix+':fulfilled','Applications','Invitation fulfilled',r.fulfilledAt,meta);
      if(r.revokedAt)add(prefix+':revoked','Applications','Invitation revoked',r.revokedAt,meta);
    }
    if(kind==='tickets'){
      add(prefix+':issued','Purchases',r.ticketSource==='comp'?'Complimentary ticket issued':'Ticket issued',r.issuedAt||r.createdAt,{...meta,mode:r.ticketSource==='comp'?'complimentary':/^cs_test_/.test(r.paymentId||'')?'sandbox':/^cs_live_/.test(r.paymentId||'')?'live':'unverified'});
      // Ticket timestamps corroborate the separate check-in record; never show two attendance entries for one ticket.
      const matched=(data.checkins||[]).some(x=>x.key===key&&x.row.userId===r.userId&&x.row.checkedInAt===r.checkedInAt);
      if(r.checkedInAt&&!matched)add('checkins:'+key+':attendance','Attendance','Ticket check-in timestamp — not independently verified',r.checkedInAt,{...meta,status:'unverified'});
    }
    if(kind==='payments'){
      const paid=!!r.paidAt||r.status==='paid';
      if(r.createdAt)add(prefix+':checkout','Purchases','Checkout created',r.createdAt,meta);
      if(paid)add(prefix+':paid','Purchases',r.purchaseType==='addon'?'Add-on purchase recorded':'Purchase recorded',r.paidAt,meta);
      if((r.status!=='paid'&&!(r.status==='checkout_created'&&r.createdAt))||r.partialRefund){
        const label=r.partialRefund?'Payment partial refund recorded':'Payment status: '+state(r.status);
        add(prefix+':status','Purchases',label,r.updatedAt||r.refundedAt||r.disputedAt||null,{...meta,refundedCents:Number.isSafeInteger(r.amountRefunded)&&r.amountRefunded>=0?r.amountRefunded:null});
      }
    }
    if(kind==='checkins'){
      const event=eventById.get(r.eventId),ticket=(data.tickets||[]).find(x=>x.key===key)?.row;
      const verified=!!event&&validAttendance(event,ticket,[r],r.userId);
      if(options.evidence&&verified&&ticket.livemode!==false&&!ticket.sandboxReconciliationId&&r.livemode!==false&&!r.sandboxReconciliationId){
        const prior=verifiedAttendance.get(r.eventId);
        if(!prior||Date.parse(r.checkedInAt)>Date.parse(prior))verifiedAttendance.set(r.eventId,r.checkedInAt);
      }
      add(prefix+':attendance','Attendance',verified?'Verified realm attendance':'Check-in record — not independently verified',r.checkedInAt,{...meta,status:verified?'verified':'unverified'});
    }
  }
  // Include distinct persisted state transitions that may have been overwritten
  // by a later status. Never expose private free-text audit details.
  const auditKinds={
    'application.approved_and_invited':['applications','Applications','Application approved and invited'],
    'application.approved_invite_failed':['applications','Applications','Application approved · invitation failed'],
    'application.rejected':['applications','Applications','Application rejected'],
    'payment.partial_refund':['payments','Purchases','Payment partial refund'],
    'payment.duplicate_refunded':['payments','Purchases','Duplicate payment refunded'],
    'payment.dispute_won':['tickets','Purchases','Payment dispute resolved'],
    'addon.partial_refund':['payments','Purchases','Add-on partial refund'],
    'addon.duplicate_refunded':['tickets','Purchases','Duplicate add-on refunded'],
    'addon.dispute_won':['tickets','Purchases','Add-on dispute resolved'],
    'loyalty.claim_requested':['users','Rewards','Loyalty benefit claim requested'],
    'rewards.pickup_requested':['users','Rewards','Merchandise pickup requested']
  };
  const matchedSnapshots=new Set();
  for(const {key,row:r} of [...(data.audit||[])].sort((a,b)=>(timestamp(b.row.createdAt)||'').localeCompare(timestamp(a.row.createdAt)||''))){
    const action=auditKinds[r?.action];if(!action||!r.auditId||key!==(r.eventId||'platform')+'/'+r.auditId)continue;
    const [kind,category,title]=action;
    let account=null,record=r.targetId;
    if(kind==='users'&&r.targetType==='user'&&owners.has(r.targetId))account=r.targetId;
    else {
      const targetKind={application:'applications',invitation:'invitations',ticket:'tickets',payment:'payments'}[r.targetType];
      if(targetKind!==kind||!r.eventId)continue;
      const refs=references.get(kind+'|'+r.eventId+'/'+r.targetId);
      if(refs?.size===1&&owners.has([...refs][0]))account=[...refs][0];
    }
    if(!account)continue;
    const at=timestamp(r.createdAt);
    // A current snapshot and audit written seconds apart describe the same
    // transition; keep a single activity row while retaining older transitions.
    const same=at&&[...timeline.values()].find(x=>!matchedSnapshots.has(x.id)&&x.account===account&&x.record===record&&x.category===category&&x.at&&Math.abs(Date.parse(x.at)-Date.parse(at))<=10000&&(
      category==='Applications'&&x.title==='Application decision'&&(r.action==='application.rejected'?['rejected','declined'].includes(x.status):x.status==='approved')||
      /refund/i.test(title)&&/refund/i.test(x.title)||
      /dispute/i.test(title)&&/dispute/i.test(x.title)));
    if(same){matchedSnapshots.add(same.id);continue;}
    add('activity-audit:'+r.auditId,category,title,r.createdAt,{account,event:name(r.eventId),source:'Activity audit',record});
  }
  const aud=data.cycleAudit||[],ledgers=data.cycleRewards||[];
  for(const r of aud){
    if(!owners.has(r.user_id))continue;
    add('cycle-audit:'+r.audit_id,'Rewards','Master Cycle '+state(r.reward_type)+' · '+state(r.transition),r.created_at,{account:r.user_id,event:name(r.event_id),source:'Reward audit',record:r.cycle_id,status:state(r.transition)});
  }
  for(const r of ledgers){
    if(!owners.has(r.user_id))continue;
    const key='cycle:'+r.user_id+':'+r.cycle_id+':'+r.reward_type;
    const meta={account:r.user_id,event:name(r.event_id),source:'Reward ledger',record:r.cycle_id,status:state(r.state)};
    const has=transition=>aud.some(a=>a.user_id===r.user_id&&a.cycle_id===r.cycle_id&&a.reward_type===r.reward_type&&a.transition===transition);
    if(!has('earned'))add(key+':earned','Rewards','Master Cycle '+state(r.reward_type)+' earned',r.earned_at,meta);
    if(r.redeemed_at&&!has('redeemed')&&!has('endorsement_claimed'))add(key+':redeemed','Rewards','Master Cycle '+state(r.reward_type)+' redeemed',r.redeemed_at,meta);
  }
  for(const r of data.loyalty||[]){
    if(!owners.has(r.userId))continue;
    const key='loyalty:'+r.userId+':'+r.kind+':'+(r.eventId||'')+':'+(r.tier||'');
    const meta={account:r.userId,event:name(r.eventId),source:'Loyalty rewards',status:state(r.status)};
    add(key+':earned','Rewards',r.tier?r.tier+' milestone earned':r.label+' awarded',r.earned,meta);
    if(r.at)add(key+':claim','Rewards',r.label+' · '+state(r.status),r.at,meta);
  }
  const spending=Array.isArray(data.payments)&&owners.size?buildLifetimeSpending(options.realmIds?ownedPayments.filter(x=>options.realmIds.has(x.row.eventId)):ownedPayments,data.payments,entry.requests.length>0,{index:options.spendingIndex,evidence:options.evidence}):null;
  if(spending&&exceptions)spending.coverage='partial';
  return {events:[...timeline.values()].sort((a,b)=>(b.at||'').localeCompare(a.at||'')||a.id.localeCompare(b.id)),exceptions,spending,...(options.evidence?{verifiedAttendance:[...verifiedAttendance].map(([eventId,at])=>({eventId,at}))}:{})};
}

