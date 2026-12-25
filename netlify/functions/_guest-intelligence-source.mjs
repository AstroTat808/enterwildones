import {neon} from '@neondatabase/serverless';
import {env} from './_env.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {rewardStore} from './_reward-rules.mjs';
import {listEvents} from './_events.mjs';
import {buildGuestIntelligence} from './_guest-intelligence.mjs';

async function boundedRecords(name,prefix=''){
  const store=blobStore(name),out=[];
  for await(const page of store.list({prefix,paginate:true})){
    if(out.length+page.blobs.length>15000)throw Error('Analysis source exceeds safety limit');
    for(let i=0;i<page.blobs.length;i+=12){
      const batch=await Promise.all(page.blobs.slice(i,i+12).map(async({key})=>{
        const row=await store.get(key,{type:'json',consistency:'strong'});
        if(!row||typeof row!=='object')throw Error('Source record unavailable');
        return {key,row};
      }));
      out.push(...batch);
    }
  }
  return out;
}
export async function loadGuestIntelligence(model,activity){
  if(!activity)throw Error('Activity inventory unavailable');
  const data={...activity},missing=[];
  let collectibles=null;
  const read=async(key,fn)=>{try{data[key]=await fn()}catch{missing.push(key==='milestones'?'loyalty':key);}};
  await Promise.all([
    read('payments',()=>boundedRecords(STORES.payments)),
    read('milestones',()=>boundedRecords(rewardStore,'earned/')),
    (async()=>{
      if(env('WILDONES_FOUNDING_NUMBERING_ENABLED')!=='true'){missing.push('numbering not commissioned');return;}
      try{
        const url=env('DATABASE_URL');if(!url)throw Error('Collectible registry unavailable');
        const sql=neon(url);
        const rows=await sql`SELECT source_hash,collectible_number::text AS number FROM wildones_founding_collectible_numbers ORDER BY collectible_number LIMIT 1501`;
        if(rows.length>1500)throw Error('Registry exceeds analysis limit');
        collectibles=rows;
      }catch{missing.push('collectible numbers');}
    })()
  ]);
  return buildGuestIntelligence(model,data,listEvents({includeHidden:true}),{missing:missing.sort(),collectibles});
}
