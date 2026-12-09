export function launchBlockers({releaseSha,certifiedSha,community,rewards,accountSecurity,salesOpen,launchReady,inventoryReady,capacity,remaining,emailReady,total,verified,exceptions,audience}){
 const out=[];
 if(!/^[a-f0-9]{40}$/.test(releaseSha||'')||releaseSha!==certifiedSha)out.push('Exact published release SHA has not been authorized.');
 if(!community||!rewards||!accountSecurity)out.push('Community, rewards and account security features are not fully enabled.');
 if(!salesOpen||!launchReady)out.push('AUREVA sales or mandatory launch readiness is closed.');
 if(!inventoryReady||capacity!==200||remaining<=0)out.push('Commissioned 200-admission inventory or available capacity could not be verified.');
 if(!emailReady)out.push('Email delivery is not configured.');
 if(!Number.isInteger(total)||total<1||verified!==total||exceptions!==0)out.push('Historical migration and identity reconciliation are incomplete.');
 if(!Number.isInteger(audience)||audience<1)out.push('No verified eligible campaign recipients.');
 return out;
}
export function completeBatchCoverage(batches,total,limit=25){
 if(!Array.isArray(batches)||!Number.isInteger(total)||total<1||batches.length!==Math.ceil(total/limit))return false;
 return batches.every((b,i)=>b.offset===i*limit&&b.count===Math.min(limit,total-i*limit)&&b.verified+b.exceptions===b.count);
}
