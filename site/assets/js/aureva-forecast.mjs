// Integer-cent planning only; never used for checkout or reservations.
export function projectSellout(forecast,share){
  if(!forecast?.available||!Array.isArray(forecast.phases)||!Number.isSafeInteger(forecast.remaining)||forecast.remaining<0||!Number.isInteger(share)||share<0||share>100||!Number.isSafeInteger(forecast.currentNetCents)||forecast.currentNetCents<0)return [];
  return forecast.phases.map(p=>{
    const n=forecast.remaining,vip=Number((BigInt(n)*BigInt(share)+50n)/100n),ga=n-vip;
    const valid=Number.isSafeInteger(p.admissionPriceCents)&&p.admissionPriceCents>0&&(!vip||Number.isSafeInteger(p.vipPriceCents)&&p.vipPriceCents>=p.admissionPriceCents);
    const additional=valid?ga*p.admissionPriceCents+vip*(p.vipPriceCents??0):null;
    const total=additional===null?null:forecast.currentNetCents+additional;
    return {...p,ga,vip,additionalCents:Number.isSafeInteger(additional)?additional:null,totalReceiptsCents:Number.isSafeInteger(total)?total:null};
  });
}
