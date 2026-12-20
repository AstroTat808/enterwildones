export const tiers=['Emerging','Engaged','Regular','Champion'];
export const defaults={Engaged:20,Regular:50,Champion:75,hours:24,access:'Champion',email:false,benefits:{}};
export const rewardStore='wildones-loyalty-v1';
export const policyKey='settings';
export function rules(raw){
 if(raw==null)return defaults;
 const {Engaged,Regular,Champion,hours,access,email,benefits}=raw;
 if(![Engaged,Regular,Champion,hours].every(Number.isInteger)||
    !(0<Engaged&&Engaged<Regular&&Regular<Champion&&Champion<=100)||
    hours<1||hours>168||!tiers.slice(1).includes(access)||typeof email!=='boolean'||
    !benefits||typeof benefits!=='object'||Array.isArray(benefits))throw Error('Invalid reward settings');
 const clean={};
 for(const tier of tiers.slice(1)){
  const value=benefits[tier]??'';
  if(typeof value!=='string'||value.length>180||/[\x00-\x1f]/.test(value))throw Error('Invalid benefit');
  if(value.trim())clean[tier]=value.trim();
 }
 return {Engaged,Regular,Champion,hours,access,email,benefits:clean};
}
export async function loadRules(store){
 return rules(await store.get(policyKey,{type:'json',consistency:'strong'}));
}
export function level(score,policy=defaults){
 const tier=tiers.slice(1).reverse().find(t=>score>=policy[t])||tiers[0];
 const next=tiers[tiers.indexOf(tier)+1];
 return {tier,next:next?{tier:next,points:policy[next]-score}:null,benefit:policy.benefits[tier]||'',presale:score>=policy[policy.access]};
}
// A create-only award survives refunds, inactivity and later threshold changes.
export async function milestones(store,id,tier,now=Date.now()){
 const key='earned/'+encodeURIComponent(id)+'/';
 const unlocked=tiers.slice(1,tiers.indexOf(tier)+1);
 const records=await Promise.all(tiers.slice(1).map(async name=>{
  const path=key+name;
  const read=()=>store.get(path,{type:'json',consistency:'strong'});
  let row=await read();
  if(!row&&unlocked.includes(name)){
   const award={tier:name,earnedAt:now};
   row=(await store.setJSON(path,award,{onlyIfNew:true}))?.modified?award:await read();
   if(!row)throw Error('Award unavailable');
  }
  return row;
 }));
 return records.filter(Boolean);
}

// Seed existing tiers silently, then announce only a new high-water mark.
export async function tierNotice(store,id,tier){
 const key='baseline/'+encodeURIComponent(id);
 const baseline=await store.get(key,{type:'json',consistency:'strong'});
 if(!baseline){
  await store.setJSON(key,{tier},{onlyIfNew:true});
  return null;
 }
 if(tiers.indexOf(tier)<=tiers.indexOf(baseline.tier))return null;
 return {id:'tier/'+tier,subject:'You reached '+tier+' status',copy:'Your Wild Ones Passport has reached '+tier+'. Check your Passport for current benefits.'};
}
