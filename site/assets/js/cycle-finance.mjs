// Local planning only. No storage, accounting entries or payment mutations.
import { decimalUnits } from './aureva-profit.mjs';
const int=n=>Number.isSafeInteger(n)&&n>=0;
const validSigned=n=>Number.isSafeInteger(n);
const safeSum=values=>{const n=values.reduce((a,b)=>a+b,0);return validSigned(n)?n:null;};
export const BUDGET_FIELDS=[
  ['target','Original expense budget including fees'],
  ['incurred','Incurred event expenses (excluding processor fees)'],
  ['incurredFees','Processor fees already incurred'],
  ['production','Remaining production / talent / venue costs'],
  ['staff','Remaining staffing and security costs'],
  ['variable','Remaining guest / drink / fulfillment costs'],
  ['other','Remaining other / contingency costs'],
  ['futureReceipts','Additional projected gross receipts'],
  ['futureFees','Projected fees on additional receipts']
];
export function readRealmBudget(input){
  if(input?.confirmed!==true)return null;
  const parsed=Object.fromEntries(BUDGET_FIELDS.map(([k])=>[k,decimalUnits(input[k],{max:100000000})]));
  if(Object.values(parsed).some(v=>v===null))return null;
  return parsed;
}
export function readSharedBudget(input){
  if(input?.confirmed!==true)return null;
  const target=decimalUnits(input.target),incurred=decimalUnits(input.incurred,{max:100000000}),remaining=decimalUnits(input.remaining,{max:100000000});
  return target===null||incurred===null||remaining===null?null:{target,incurred,remaining};
}
export function realmResult(realm,budget){
  if(!int(realm?.recordedNetCents)||!budget||!BUDGET_FIELDS.every(([k])=>int(budget[k])))return null;
  const incurredCosts=safeSum([budget.incurred,budget.incurredFees]);
  const remainingCosts=safeSum([budget.production,budget.staff,budget.variable,budget.other,budget.futureFees]);
  if(incurredCosts===null||remainingCosts===null)return null;
  const totalCosts=safeSum([incurredCosts,remainingCosts]),projectedReceipts=safeSum([realm.recordedNetCents,budget.futureReceipts]);
  if(totalCosts===null||projectedReceipts===null)return null;
  const currentContribution=realm.recordedNetCents-incurredCosts,projectedProfit=projectedReceipts-totalCosts;
  if(!validSigned(currentContribution)||!validSigned(projectedProfit))return null;
  return {budgetCents:budget.target,actualVarianceCents:budget.target-incurredCosts,forecastVarianceCents:budget.target-totalCosts,incurredCosts,remainingCosts,totalCosts,projectedReceipts,currentContribution,projectedProfit,
    margin:projectedReceipts?Math.round(10000*projectedProfit/projectedReceipts)/100:null,
    additionalReceiptsToCoverBudget:Math.max(0,totalCosts-realm.recordedNetCents)};
}
export function cycleResult(realms,budgets,shared){
  if(!Array.isArray(realms)||realms.length!==4||new Set(realms.map(r=>r.eventId)).size!==4||!budgets||!shared||!int(shared.target)||!int(shared.incurred)||!int(shared.remaining))return null;
  const results=realms.map(r=>realmResult(r,budgets[r.eventId]));
  if(results.some(r=>!r))return null;
  const total=key=>safeSum(results.map(r=>r[key]));
  const receipts=total('projectedReceipts'),incurred=total('incurredCosts'),remaining=total('remainingCosts'),recorded=safeSum(realms.map(r=>r.recordedNetCents));
  if([receipts,incurred,remaining,recorded].some(x=>x===null))return null;
  const currentCosts=safeSum([incurred,shared.incurred]),remainingCosts=safeSum([remaining,shared.remaining]);
  if(currentCosts===null||remainingCosts===null)return null;
  const totalCosts=safeSum([currentCosts,remainingCosts]),overhead=safeSum([shared.incurred,shared.remaining]);
  if(totalCosts===null||overhead===null)return null;
  const projectedProfit=receipts-totalCosts,currentContribution=recorded-currentCosts;
  if(!validSigned(projectedProfit)||!validSigned(currentContribution))return null;
  const target=safeSum([...results.map(r=>r.budgetCents),shared.target]);
  if(target===null)return null;
  return {budgetCents:target,actualVarianceCents:target-currentCosts,forecastVarianceCents:target-totalCosts,recordedReceipts:recorded,projectedReceipts:receipts,currentCosts,remainingCosts,totalCosts,sharedOverhead:overhead,currentContribution,projectedProfit,margin:receipts?Math.round(10000*projectedProfit/receipts)/100:null};
}
export function validFinanceSnapshot(d){
  const ids=['aureva-2026','halora-2027','sunveil-2027','nocturne-2027'];
  const keys=['grossCents','unknownRefunds','admissionRevenueCents','addonRevenueCents','recordedNetCents','vipNetCents','vipUpgradeNetCents','refundedBundleAddonsCents','paymentRecords','recognizedPayments','paidAdmissionOrders','sandboxExcluded','pendingExcluded','reviewExcluded','settledInactive','duplicateRefunded'];
  if(d?.source!=='enterwildones-recorded-live-usd-payments'||d.cycleId!=='wild-ones-cycle-2026-2027'||d.currency!=='usd'||!Number.isFinite(Date.parse(d.generatedAt))||!Array.isArray(d.realms)||d.realms.length!==4||!d.totals)return false;
  const reconciles=r=>r.unknownRefunds>0?r.settledRefundCents===null:
    int(r.settledRefundCents)&&r.grossCents-r.settledRefundCents===r.recordedNetCents;
  return reconciles(d.totals)&&d.realms.every((r,i)=>r&&reconciles(r)&&r.eventId===ids[i]&&keys.every(k=>int(r[k]))&&r.recordedNetCents===r.admissionRevenueCents+r.addonRevenueCents&&r.vipNetCents<=r.recordedNetCents&&r.vipUpgradeNetCents<=r.vipNetCents)&&keys.every(k=>int(d.totals[k])&&safeSum(d.realms.map(r=>r[k]))===d.totals[k]);
}

// A local sensitivity analysis. Never add shares to the consolidated expenses.
export function splitScenario(realms,budgets,shared,amounts){
  const cycle=cycleResult(realms,budgets,shared);
  if(!cycle||realms.some(r=>r.unknownRefunds!==0||r.reviewExcluded!==0))return null;
  const shares=realms.map(r=>decimalUnits(amounts?.[r.eventId],{max:200000000}));
  if(shares.some(n=>n===null))return {total:cycle.sharedOverhead};
  const difference=cycle.sharedOverhead-safeSum(shares);
  if(difference!==0)return {total:cycle.sharedOverhead,difference};
  const results=realms.map((r,i)=>{
    const before=realmResult(r,budgets[r.eventId]).projectedProfit;
    return [r.eventId,{share:shares[i],profit:before-shares[i]}];
  });
  if(safeSum(results.map(([,r])=>r.profit))!==cycle.projectedProfit)return null;
  return {total:cycle.sharedOverhead,difference,byRealm:Object.fromEntries(results)};
}

// Compare gross non-voided bills, including fees, once. Payments settle bills.
export function compareBills(budget,row){
  if(!budget||!int(budget.budgetCents)||!int(budget.incurredCosts)||
     !int(row?.billCount)||row.billCount===0||!int(row.incurredCents)||
     !int(row.paidCents)||!int(row.outstandingCents)||!int(row.feeCents)||
     row.feeCents>row.incurredCents||row.paidCents+row.outstandingCents!==row.incurredCents)return null;
  return {remaining:budget.budgetCents-row.incurredCents,
    difference:budget.incurredCosts-row.incurredCents};
}
