import {neon} from '@neondatabase/serverless';
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {allRecords} from './_passport-health.mjs';
import {STORES} from './_stores.mjs';
import {listEvents} from './_events.mjs';
import {rewardStore,tiers} from './_reward-rules.mjs';
import {wallet as readBenefitWallet,read} from './_benefits.mjs';
import {buildPeopleTimeline} from './_people-timeline.mjs';

// Read persisted evidence only: do not call rewardState/milestones,
// which can earn rewards, reserve benefits or write history.
export async function loadPeopleTimeline(entry,activity){
  if(!activity)throw Error('Activity inventory unavailable');
  const ids=entry.accounts.map(a=>a.id),events=listEvents({includeHidden:true});
  const data={...activity},missing=[];
  const readSource=async(name,operation)=>{try{data[name]=await operation();}catch{missing.push(name);}};
  if(ids.length){
    const readCycle=async(kind)=>{
      const url=env('DATABASE_URL');if(!url)throw Error('Reward database unavailable');
      const sql=neon(url);
      return kind==='audit'?sql`SELECT audit_id::text,user_id,cycle_id,reward_type,transition,event_id,created_at FROM wildones_cycle_reward_audit WHERE user_id=ANY(${ids}::text[])`:
      sql`SELECT user_id,cycle_id,reward_type,state,event_id,earned_at,redeemed_at FROM wildones_cycle_rewards WHERE user_id=ANY(${ids}::text[])`;
    };
    await Promise.all([
      readSource('payments',()=>allRecords(STORES.payments)),
      readSource('audit',()=>allRecords(STORES.audit)),
      readSource('cycleAudit',()=>readCycle('audit')),
      readSource('cycleRewards',()=>readCycle('ledger')),
      readSource('loyalty',async()=>{
        const store=blobStore(rewardStore);
        const groups=await Promise.all(ids.map(async userId=>{
          const [benefits,milestones]=await Promise.all([readBenefitWallet(store,userId,events),
            Promise.all(tiers.slice(1).map(tier=>read(store,'earned/'+encodeURIComponent(userId)+'/'+tier)))]);
          return [...benefits.map(x=>({...x,userId})),...milestones.filter(Boolean).map(x=>({userId,kind:'milestone',tier:x.tier,earned:x.earnedAt,status:'earned'}))];
        }));
        return groups.flat();
      })
    ]);
  }
  const result=buildPeopleTimeline(entry,data,events);
  return {...result,missing:missing.sort()};
}
