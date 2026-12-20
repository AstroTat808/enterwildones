// All amounts use integer US cents; rates use integer basis points.
// This is a scenario calculator, never an accounting entry or checkout price.
const isInt=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export function decimalUnits(value,{max=100000000}={}){
  const s=String(value??'').trim();

  if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(s))return null;
  const [whole='',fraction='']=s.split('.');
  const units=Number(whole||'0')*100+Number((fraction+'00').slice(0,2));
  return isInt(units,0,max)?units:null;
}
export function buildBudget(input){
  const fixedKeys=['talent','production','venue','admin','other'];
  if(input?.confirmed!==true)return null;
  const required=(k,max=100000000)=>decimalUnits(input[k],{max});
  const fixed=fixedKeys.map(k=>required(k));
  const countText=String(input.staffCount??'').trim();
  const staffCount=/^\d+$/.test(countText)?Number(countText):null;
  const staffHours=decimalUnits(input.staffHours,{max:100000});
  const staffRate=decimalUnits(input.staffRate,{max:1000000});
  const staffExtra=required('staffExtra');
  const existing=required('existing'),perGuest=required('perGuest',1000000),perVip=required('perVip',1000000),existingFees=required('existingFees'),feeBps=required('feePercent',10000),feeFlat=required('feeFlat',10000);
  if(!input.confirmed||[...fixed,staffHours,staffRate,staffExtra,existing,perGuest,perVip,existingFees,feeBps,feeFlat].some(v=>v===null)||!isInt(staffCount,0,1000))return null;
  // Reject silently incomplete nonzero headcount/rate/hour combinations.
  if((staffCount||staffHours||staffRate)&&!(staffCount&&staffHours&&staffRate))return null;
  const fixedCents=fixed.reduce((a,b)=>a+b,0);
  const staffingCents=Math.round(staffCount*staffHours*staffRate/100)+staffExtra;
  const baseCostsCents=fixedCents+staffingCents+existing+existingFees;
  if(!Number.isSafeInteger(baseCostsCents))return null;
  return {fixedCents,staffingCents,existingCostsCents:existing,existingFeesCents:existingFees,baseCostsCents,perGuestCents:perGuest,perVipCents:perVip,feeBps,feeFlatCents:feeFlat};
}
export function profitScenarios(forecast,share,budget){
  if(forecast?.available!==true||!isInt(forecast.remaining,0,200)||!isInt(share,0,100)||!isInt(forecast.currentNetCents,0,Number.MAX_SAFE_INTEGER)||!budget||!Array.isArray(forecast.phases))return [];
  const budgetKeys=['fixedCents','staffingCents','existingCostsCents','existingFeesCents','baseCostsCents','perGuestCents','perVipCents','feeBps','feeFlatCents'];
  if(!budgetKeys.every(k=>isInt(budget[k],0,Number.MAX_SAFE_INTEGER))||budget.feeBps>10000)return [];
  if(budget.baseCostsCents!==budget.fixedCents+budget.staffingCents+budget.existingCostsCents+budget.existingFeesCents)return [];
  const n=forecast.remaining;
  return forecast.phases.map(p=>{
    if(!isInt(p.admissionPriceCents,1,100000000)||share>0&&!isInt(p.vipPriceCents,p.admissionPriceCents,100000000))return null;
    const priceVip=share?p.vipPriceCents:p.admissionPriceCents;
    const fee=price=>Math.round(price*budget.feeBps/10000)+budget.feeFlatCents;
    const at=quantity=>{
      const vip=Math.round(quantity*share/100),ga=quantity-vip;
      const futureReceiptsCents=ga*p.admissionPriceCents+vip*priceVip;
      const futureFeesCents=ga*fee(p.admissionPriceCents)+vip*fee(priceVip);
      const futureVariableCents=quantity*budget.perGuestCents+vip*budget.perVipCents;
      const totalReceiptsCents=forecast.currentNetCents+futureReceiptsCents,totalCostsCents=budget.baseCostsCents+futureFeesCents+futureVariableCents;
      const profitCents=totalReceiptsCents-totalCostsCents;
      if(![futureReceiptsCents,futureFeesCents,futureVariableCents,totalReceiptsCents,totalCostsCents,profitCents].every(Number.isSafeInteger))return null;
      return {quantity,ga,vip,futureReceiptsCents,futureFeesCents,futureVariableCents,totalReceiptsCents,totalCostsCents,profitCents};
    };
    const sellout=at(n),current=at(0);if(!sellout||!current)return null;
    // Whole guest counts, rounded VIP mix and exact per-checkout fees. Search
    // bounded inventory rather than divide by an average that may be negative.
    let firstBreakEven=null,stableBreakEven=null,profitableTail=true;
    for(let i=n;i>=0;i--){const result=at(i);if(!result)return null;if(result.profitCents>=0){firstBreakEven=result;if(profitableTail)stableBreakEven=result;}else profitableTail=false;}
    return {...p,...sellout,currentProfitCents:current.profitCents,breakEven:firstBreakEven,stableBreakEven,marginPercent:sellout.totalReceiptsCents>0?margin(sellout.profitCents,sellout.totalReceiptsCents):null};
  }).filter(Boolean);
}

// Round displayed margins to basis points without scaling cents beyond safe integers.
function margin(profit,receipts){
  const denominator=BigInt(receipts);
  const bps=(BigInt(Math.abs(profit))*10000n+denominator/2n)/denominator;
  return bps>BigInt(Number.MAX_SAFE_INTEGER)?null:Math.sign(profit)*Number(bps)/100;
}
