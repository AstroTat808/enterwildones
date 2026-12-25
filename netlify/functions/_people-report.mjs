// Read-only, recorded USD receipts. Never infer amounts from ticket prices,
// attendance, checkout attempts, loyalty awards or the historical archive.
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const session=/^cs_live_[A-Za-z0-9_]+$/,intent=/^pi_[A-Za-z0-9_]+$/;
const pending=new Set(['checkout_created','checkout_preparing','checkout_rejected','expired','cancelled','canceled']);
const canonical=({key,row:r})=>r?.eventId&&r.paymentId&&key===r.eventId+'/'+r.paymentId;
const push=(map,id,key)=>{if(!id)return;if(!map.has(id))map.set(id,new Set());map.get(id).add(key);};
const shared=(map,id)=>Boolean(id&&map.get(id)?.size>1);
const refundIds=r=>[r.refundId,...(Array.isArray(r.partialRefunds)?r.partialRefunds.map(x=>x?.refundId):[])].filter(Boolean);
export function indexSpendingEvidence(all){
  const ids=new Map(),intents=new Map(),refunds=new Map(),snapshots=new Map();
  for(const x of all||[]){
    if(!canonical(x))continue;
    const {key,row:r}=x,signature=JSON.stringify(r);
    push(ids,r.paymentId,key);push(intents,r.stripePaymentIntentId,key);
    for(const id of refundIds(r))push(refunds,id,key);
    push(snapshots,key,signature);
  }
  return {ids,intents,refunds,snapshots};
}
export function buildLifetimeSpending(owned,all,hasHistorical=false,{index=null,evidence=false}={}){
  const out={currency:'USD',grossCents:0,settledRefundCents:0,netCents:0,paidOrders:0,fullyRefundedOrders:0,
    excludedSandbox:0,excludedPending:0,excludedDuplicateRefunds:0,reviewRequired:0,historicalPaymentsUnavailable:hasHistorical};
  const {ids,intents,refunds,snapshots}=index??indexSpendingEvidence(all);
  const receipts=[];
  const seen=new Set();
  for(const {key,row:r} of owned||[]){
    if(seen.has(key))continue;
    seen.add(key);
    if(/^cs_test_/.test(r.paymentId||'')||r.livemode===false||r.sandboxReconciliationId){out.excludedSandbox++;continue;}
    if(!canonical({key,row:r})||!session.test(r.paymentId)||shared(ids,r.paymentId)||shared(intents,r.stripePaymentIntentId)||
       shared(snapshots,key)||refundIds(r).some(id=>shared(refunds,id))){out.reviewRequired++;continue;}
    if(pending.has(r.status)&&!r.paidAt){out.excludedPending++;continue;}
    if(r.status==='duplicate_refunded'){out.excludedDuplicateRefunds++;continue;}
    if(!intent.test(r.stripePaymentIntentId||'')||r.currency!=='usd'||!['admission','addon'].includes(r.purchaseType)||
       !cents(r.amountTotal)||r.amountTotal===0||!['paid','refunded'].includes(r.status)||
       (r.unallocatedRefund&&r.status!=='refunded')||
       (r.partialRefunds!=null&&!Array.isArray(r.partialRefunds))){out.reviewRequired++;continue;}
    const itemRefunds=new Map();let invalid=false;
    for(const item of r.partialRefunds||[]){
      if(item?.status==='succeeded'){
        if(!item.refundId||!cents(item.amount)||(itemRefunds.has(item.refundId)&&itemRefunds.get(item.refundId)!==item.amount)){invalid=true;break;}
        itemRefunds.set(item.refundId,item.amount);
      }else if(!['failed','canceled','cancelled'].includes(item?.status)){invalid=true;break;}
    }
    const itemTotal=[...itemRefunds.values()].reduce((sum,n)=>sum+n,0);
    const settled=r.settledRefundCents;
    if(invalid||!cents(itemTotal)||(settled!=null&&!cents(settled))||
       (r.amountRefunded!=null&&!cents(r.amountRefunded))||
       (r.partialRefund&&settled==null&&!itemRefunds.size)||
       (settled!=null&&settled<itemTotal)||
       (r.amountRefunded!=null&&r.amountRefunded>Math.max(settled??0,itemTotal))){out.reviewRequired++;continue;}
    const refunded=Math.max(settled??0,itemTotal);
    if(refunded>r.amountTotal||(r.status==='refunded'&&refunded!==r.amountTotal)){out.reviewRequired++;continue;}
    if(!cents(out.grossCents+r.amountTotal)||!cents(out.settledRefundCents+refunded))throw Error('Invalid spending aggregate');
    out.grossCents+=r.amountTotal;out.settledRefundCents+=refunded;
    if(r.status==='paid')out.paidOrders++;else out.fullyRefundedOrders++;
    if(evidence)receipts.push({eventId:r.eventId,purchaseType:r.purchaseType,paidAt:r.paidAt??null,netCents:r.amountTotal-refunded,status:r.status});
  }
  out.netCents=out.grossCents-out.settledRefundCents;
  out.coverage=out.reviewRequired||hasHistorical?'partial':'recorded-only';
  if(evidence)out.receipts=receipts;
  return out;
}

// Spreadsheet formula injection protection applies even inside quoted CSV cells.
const cell=v=>{
  let s=String(v??'').replace(/\u0000/g,'');
  if(/^[\s]*[=+\-@]|^[\t\r\n]/u.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
export function guestHistoryCSV(entry,result,now=new Date().toISOString()){
  const s=result.spending;
  const rows=[['Record type','Timestamp UTC','Category','Description','Realm','Status','Mode','Currency','Amount (cents)','Refund (cents)','Net (cents)','Source','Record','Passport']];
  const meta=(title,value)=>rows.push(['Report',now,'Coverage',title,null,value]);
  meta('Guest',entry.name);
  meta('Coverage','Recorded data only; not a Stripe settlement statement. Historical payments are not available in the NOCTURNE import.');
  meta('Unavailable sources',(result.missing||[]).join(', ')||'None reported');
  meta('Report scope','Only the selected People record and its explicitly linked Passport identities.');
  meta('Conflicting/invalid activity records withheld',result.exceptions||0);
  if(s){
    rows.push(['Summary',now,'Spending','Verified recorded live USD receipts',null,s.coverage,'live',s.currency,s.grossCents,s.settledRefundCents,s.netCents]);
    for(const k of ['paidOrders','fullyRefundedOrders','excludedSandbox','excludedPending','excludedDuplicateRefunds','reviewRequired'])meta(k,s[k]);
  }else meta('Spending','Payment evidence unavailable; no total calculated.');
  for(const e of result.events)rows.push(['Activity',e.at,e.category,e.title,e.event,e.status,e.mode,e.amount?.currency,e.amount?.cents,e.refundedCents,null,e.source,e.record,e.account]);
  return '\ufeff'+rows.map(r=>Array.from({length:14},(_,i)=>cell(r[i])).join(',')).join('\r\n')+'\r\n';
}
