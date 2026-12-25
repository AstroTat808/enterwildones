import {createHash} from 'node:crypto';
import {LEGACY_EVENT,REALMS,walletFounding} from './_community-policy.mjs';
import {buildPeopleTimeline} from './_people-timeline.mjs';
import {indexSpendingEvidence} from './_people-report.mjs';
import {formatFoundingNumber,foundingSourceHash} from './_founding-number.mjs';

const tiers=['Engaged','Regular','Champion'];
const stamp=v=>typeof v==='number'?v:Date.parse(v??'');
const DAY=86400000;
const hash=v=>createHash('sha256').update(v).digest('hex');
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const sortBy=(rows,metric)=>[...rows].sort((a,b)=>metric(b)-metric(a)||hash(a.key).localeCompare(hash(b.key)));
const top=(rows,metric)=>sortBy(rows.filter(r=>metric(r)>0),metric).slice(0,10).map((r,i)=>({key:r.key,name:r.name,rank:i+1}));
const finiteDate=(v,now)=>Number.isFinite(stamp(v))&&stamp(v)>=0&&stamp(v)<=now;
const safeAdd=(a,b)=>{if(!integer(a)||!integer(b)||!integer(a+b))throw Error('Invalid spending total');return a+b;};

// Advisory forecasting, not a fitted conversion probability. Inputs are only
// documented activity; missing history is not encoded as a zero purchase.
export function nextRealmPropensity({receipts,attendance,tierIndex},now){
  const actual=receipts.filter(r=>r.status==='paid'&&r.netCents>0&&finiteDate(r.paidAt,now));
  const visits=attendance.filter(r=>finiteDate(r.at,now));
  const admissionRealms=new Set(actual.filter(r=>r.purchaseType==='admission').map(r=>r.eventId)).size;
  const last=Math.max(-1,...actual.map(r=>stamp(r.paidAt)),...visits.map(r=>stamp(r.at)));
  if(last<0&&tierIndex===0)return null;
  const days=last<0?null:Math.max(0,Math.floor((now-last)/DAY));
  const recency=days===null?0:Math.max(0,1-days/365);
  const net=actual.reduce((s,r)=>safeAdd(s,r.netCents),0);
  const score=Math.round(35*recency+25*Math.min(1,admissionRealms/4)+25*Math.min(1,visits.length/4)+15*Math.min(1,tierIndex/3));
  // A conditional repeat-order scenario, not an expected value. Add-ons are
  // included only as individually recorded paid orders, never guessed prices.
  const orderScenario=actual.length?Math.round(net/actual.length):null;
  return {score,daysSinceActivity:days,priorPaidAdmissionEvents:admissionRealms,priorVerifiedVisits:visits.length,
    repeatOrderScenarioCents:orderScenario,confidence:'limited',method:'recency-frequency-attendance-milestone-v1'};
}

export function buildGuestIntelligence(model,data,events,{now=Date.now(),missing=[],collectibles=null}={}){
  if(!Number.isFinite(now))throw Error('Invalid analysis timestamp');
  const realmEvents=events.filter(e=>REALMS.includes(e.realm)&&e.visibility==='public'&&e.eventId);
  const realmIds=new Set([LEGACY_EVENT,...realmEvents.map(e=>e.eventId)]);
  const eventMap=new Map(realmEvents.map(e=>[e.eventId,e.realm]));eventMap.set(LEGACY_EVENT,'night');
  const next=realmEvents.filter(e=>stamp(e.startsAt)>now&&e.status!=='cancelled'&&e.status!=='canceled')
    .sort((a,b)=>stamp(a.startsAt)-stamp(b.startsAt))[0]??null;
  const paymentsAvailable=Array.isArray(data.payments)&&!missing.includes('payments');
  const loyaltyAvailable=Array.isArray(data.milestones)&&!missing.includes('loyalty');
  const activity=['applications','invitations','tickets','checkins'];
  if(activity.some(k=>!Array.isArray(data[k])))throw Error('Activity evidence unavailable');
  const work=activity.reduce((s,k)=>s+data[k].length,0)+(data.payments?.length||0);
  if(model.rows.length>1500||work*model.rows.length>3_000_000)throw Error('Analysis exceeds bounded on-demand scope');
  const spendingIndex=paymentsAvailable?indexSpendingEvidence(data.payments):null;
  const milestoneMap=new Map(),badMilestones=new Set();
  for(const {key,row} of data.milestones||[]){
    const parts=key.split('/');
    let id;try{id=decodeURIComponent(parts[1]||'');}catch{continue;}
    if(parts.length!==3||parts[0]!=='earned'||!id||!tiers.includes(parts[2])||key!=='earned/'+encodeURIComponent(id)+'/'+parts[2])continue;
    if(row?.tier!==parts[2]||!finiteDate(row.earnedAt,now)){badMilestones.add(id);continue;}
    milestoneMap.set(id,Math.max(milestoneMap.get(id)||0,tiers.indexOf(row.tier)+1));
  }
  const numbers=new Map(),numberValues=new Set();
  for(const {source_hash,number} of collectibles||[]){
    if(!/^[0-9a-f]{64}$/.test(source_hash)||numbers.has(source_hash))throw Error('Invalid collectible registry');
    const formatted=formatFoundingNumber(number);
    if(numberValues.has(formatted))throw Error('Duplicate collectible number');
    numbers.set(source_hash,formatted);numberValues.add(formatted);
  }
  const rows=[];let excluded=0,archiveOnly=0,uncertain=0;
  for(const entry of model.rows){
    if(!entry.accounts.length){archiveOnly++;continue;}
    if(entry.review||entry.sharedContact||entry.accounts.some(a=>a.status!=='active')){excluded++;continue;}
    const result=buildPeopleTimeline(entry,{...data,payments:paymentsAvailable?data.payments:undefined},realmEvents,{evidence:true,realmIds,spendingIndex});
    const contextReview=!!result.exceptions;
    const s=result.spending;
    const ids=new Set(entry.accounts.map(a=>a.id));
    const attendance=result.verifiedAttendance.filter(a=>realmIds.has(a.eventId)&&finiteDate(a.at,now));
    const distinctRealms=[...new Set(attendance.map(a=>eventMap.get(a.eventId)))];
    const tierKnown=loyaltyAvailable&&![...ids].some(id=>badMilestones.has(id));
    const tierIndex=tierKnown?Math.max(0,...[...ids].map(id=>milestoneMap.get(id)||0)):null;
    const founders=entry.memberships.filter(m=>walletFounding(m.recognition));
    const founderNumbers=collectibles===null?null:founders.map(m=>numbers.get(foundingSourceHash(m.sourceId))||null);
    const ownedNext=!!next&&(
      (data.tickets||[]).some(({key,row:t})=>ids.has(t.userId)&&t.eventId===next.eventId&&key===t.eventId+'/'+t.ticketId&&['paid','checked_in'].includes(t.status)&&
        !t.sandboxReconciliationId&&t.livemode!==false&&(t.ticketSource==='comp'||/^cs_live_/.test(t.paymentId||'')))||
      (s?.receipts||[]).some(r=>r.eventId===next.eventId&&r.purchaseType==='admission'&&r.status==='paid'&&r.netCents>0));
    const eligible=!contextReview&&(!s||s.reviewRequired===0)&&tierKnown;
    if(contextReview||s?.reviewRequired||!tierKnown)uncertain++;
    const propensity=next&&eligible&&paymentsAvailable&&!ownedNext?nextRealmPropensity({receipts:s.receipts,attendance,tierIndex},now):null;
    const recorded=s&&(s.paidOrders+s.fullyRefundedOrders)>0;
    if(propensity&&recorded&&propensity.repeatOrderScenarioCents!==null)propensity.conditionalLifetimeCents=safeAdd(s.netCents,propensity.repeatOrderScenarioCents);
    rows.push({key:entry.key,name:entry.name,founding:founders.length>0,collectibleNumbers:founderNumbers,
      grossCents:recorded?s.grossCents:null,refundCents:recorded?s.settledRefundCents:null,netCents:recorded?s.netCents:null,
      paidOrders:s?.paidOrders??null,spendingCoverage:s?.coverage??'unavailable',historicalPaymentsUnavailable:!!s?.historicalPaymentsUnavailable,
      reviewRequired:(s?.reviewRequired||0)+result.exceptions,attendance:attendance.length,realms:distinctRealms,
      loyaltyTier:tierIndex===null?null:tierIndex?tiers[tierIndex-1]:'No recorded earned milestone',
      tierIndex,loyaltyReview:!tierKnown,activityReview:contextReview,
      alreadyHasNextRealm:ownedNext,propensity});
  }
  const safeRows=rows.filter(r=>!r.activityReview);
  const spend=paymentsAvailable?top(safeRows.filter(r=>r.reviewRequired===0),r=>r.netCents??0):[];
  const loyal=loyaltyAvailable?top(safeRows.filter(r=>!r.loyaltyReview&&(r.tierIndex>0||r.attendance>0)),r=>r.tierIndex*10000+r.attendance):[];
  const visits=top(safeRows,r=>r.attendance);
  // These automatically recalculated rosters are private recognition candidates,
  // never public awards, messages, money, discounts or reward grants.
  const badges=new Map();
  for(const [roster,title] of [[spend,'Top 10 recorded spending'],[loyal,'Top 10 loyalty & attendance']])
    for(const r of roster){if(!badges.has(r.key))badges.set(r.key,[]);badges.get(r.key).push(title);}
  for(const r of rows)r.recognition=badges.get(r.key)||[];
  const total=paymentsAvailable?rows.reduce((sum,r)=>safeAdd(sum,r.netCents??0),0):null;
  return {generatedAt:new Date(now).toISOString(),nextRealm:next?{id:next.eventId,name:next.name,startsAt:next.startsAt}:null,
    summary:{included:rows.length,excluded,archiveOnly,uncertain,recordedNetCents:total,
      recordedSpenders:rows.filter(r=>r.netCents!==null).length,
      historicalPaymentGaps:rows.filter(r=>r.historicalPaymentsUnavailable).length,
      verifiedVisits:rows.reduce((n,r)=>n+r.attendance,0),
      founding:rows.filter(r=>r.founding).length,
      numberedFounders:collectibles===null?null:rows.reduce((n,r)=>n+(r.collectibleNumbers?.filter(Boolean).length||0),0)},
    missing,rosters:{spending:spend,loyalty:loyal,attendance:visits},rows:sortBy(rows,r=>r.netCents??-1)};
}

const csvCell=v=>{let t=String(v??'').replace(/\u0000/g,'');if(/^[\s]*[=+\-@]|^[\t\r\n]/u.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
export function intelligenceCSV(report){
  const rows=[['Guest','People key','Recorded net (USD cents)','Recorded gross (USD cents)','Settled refunds (USD cents)','Coverage','Verified visits','Realms','Earned loyalty milestone','Founding','Collectible numbers','Recognition candidates','Next realm','Already ticketed','Relative propensity (not probability)','Conditional repeat order (USD cents)','Conditional lifetime after one repeat order (USD cents)','Historical payments unavailable','Review required','Snapshot UTC']];
  for(const r of report.rows)rows.push([r.name,r.key,r.netCents,r.grossCents,r.refundCents,r.spendingCoverage,r.attendance,r.realms.join('; '),r.loyaltyTier,r.founding,
    r.collectibleNumbers?.filter(Boolean).join('; '),r.recognition.join('; '),report.nextRealm?.name,r.alreadyHasNextRealm,r.propensity?.score,r.propensity?.repeatOrderScenarioCents,r.propensity?.conditionalLifetimeCents,r.historicalPaymentsUnavailable,r.reviewRequired,report.generatedAt]);
  return '\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
