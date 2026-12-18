export const WEIGHTS=Object.freeze({identity:25,migration:20,authentication:20,activation:15,financial:10,waivers:10});
export function healthScore(categories){
 const complete=Object.keys(WEIGHTS).every(k=>categories[k]?.complete===true&&Number.isInteger(categories[k].checked)&&Number.isInteger(categories[k].affected)&&categories[k].checked>=0&&categories[k].affected>=0&&categories[k].affected<=categories[k].checked);
 if(!complete)return null;
 return Math.round(Object.entries(WEIGHTS).reduce((score,[key,weight])=>{
  const {checked,affected}=categories[key];
  return score+weight*(checked?1-affected/checked:1);
 },0));
}
export function campaignState({outbox,delivery,activation,suppressed=false,ready=false,retry}){
 if(suppressed)return 'suppressed';
 if(activation)return 'activated';
 if(delivery?.status==='delivered')return 'delivered';
 if(delivery?.providerId){
  if(['bounced','complained','suppressed','failed'].includes(delivery.status))return 'failed';
  return delivery.status==='delivery_delayed'?'delayed':'accepted';
 }
 if(retry)return 'review';
 if(delivery?.status==='api_failed')return delivery.reason==='provider_429'?'retry_eligible':'review';
 if(outbox)return 'review';
 return ready?'eligible':'held';
}
export function duplicateGroups(rows,field){
 const groups=new Map();
 for(const row of rows){const value=row[field];if(!value)continue;const ids=groups.get(value)||new Set();ids.add(row.id);groups.set(value,ids);}
 return [...groups.values()].filter(ids=>ids.size>1).map(ids=>[...ids].sort());
}
