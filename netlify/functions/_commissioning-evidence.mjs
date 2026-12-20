// Read every page of the exact-SHA release evidence. Incomplete, unstable,
// duplicated or excessive listings fail closed; no certification is inferred.
const PAGE_SIZE=100,MAX_RECORDS=1000;
export async function completeGithubListing(read,path,field){
  if(!['workflow_runs','check_runs','jobs'].includes(field))throw Error('Invalid release listing.');
  const rows=[],ids=new Set();let total=null;
  for(let page=1;page<=MAX_RECORDS/PAGE_SIZE;page++){
    const result=await read(path+(path.includes('?')?'&':'?')+'per_page='+PAGE_SIZE+'&page='+page);
    const n=result?.total_count,items=result?.[field];
    if(!Number.isSafeInteger(n)||n<0||n>MAX_RECORDS||!Array.isArray(items)||total!==null&&n!==total)throw Error('Incomplete or unstable release listing.');
    total=n;
    const expected=Math.min(PAGE_SIZE,Math.max(0,total-rows.length));
    if(items.length!==expected)throw Error('Incomplete release page.');
    for(const item of items){
      if(!Number.isSafeInteger(item?.id)||item.id<=0||ids.has(item.id))throw Error('Invalid or repeated release evidence ID.');
      ids.add(item.id);rows.push(item);
    }
    if(rows.length===total)return rows;
  }
  throw Error('Release listing exceeded verification limit.');
}
const SOURCES=Object.freeze({
  tickets:'SOURCE_TICKETS_UNAVAILABLE',payments:'SOURCE_PAYMENTS_UNAVAILABLE',
  invitations:'SOURCE_INVITATIONS_UNAVAILABLE',applications:'SOURCE_APPLICATIONS_UNAVAILABLE',
  entitlements:'SOURCE_ENTITLEMENTS_UNAVAILABLE',checkins:'SOURCE_CHECKINS_UNAVAILABLE',
  journals:'SOURCE_RECONCILIATION_JOURNAL_UNAVAILABLE',neon:'SOURCE_NEON_INVENTORY_UNAVAILABLE',
  stripe:'SOURCE_STRIPE_LIVE_SESSIONS_UNAVAILABLE'
});
export class CommissioningSourceError extends Error{
  constructor(codes,inventory){
    super('Commissioning source verification incomplete.');
    this.codes=codes;this.inventory=inventory;
  }
}
export async function completeCommissioningSources(readers){
  const names=Object.keys(SOURCES);
  const results=await Promise.allSettled(names.map(name=>Promise.resolve().then(()=>readers[name]())));
  const values={},failures=[];
  for(let i=0;i<names.length;i++){
    const name=names[i],r=results[i];
    if(r.status==='fulfilled'&&r.value!=null)values[name]=r.value;
    else failures.push(SOURCES[name]);
  }
  if(failures.length)throw new CommissioningSourceError(failures,values.neon?.inventory);
  return values;
}
export function incompleteCommissioningReport(eventId,error,now=Date.now()){
  const specific=error instanceof CommissioningSourceError;
  const codes=specific?error.codes:['SOURCE_VERIFICATION_UNAVAILABLE'];
  // Partial Neon counts are diagnostic only. No missing source may be treated
  // as a reconciled inventory, successful audit, settled order or launch GO.
  const i=specific?error.inventory:null;
  const inventory=i?{configured:i.configured===true,initialized:i.initialized===true,commissioned:i.commissioned===true,
    capacity:i.capacity??null,held:i.held??null,issued:i.issued??null,remaining:i.remaining??null,ready:false}:{ready:false};
  return {eventId,generatedAt:new Date(now).toISOString(),ready:false,orderVerified:false,operationalEvidence:false,auditReady:false,counts:{},inventory,sandboxTickets:[],sourceFailures:codes,findings:codes.map(code=>({code})),findingCount:codes.length};
}
