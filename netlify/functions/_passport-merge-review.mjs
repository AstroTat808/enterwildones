import {neon} from '@neondatabase/serverless';
import {env} from './_env.mjs';
import {loginAddress,loginUser} from './_passport-auth.mjs';
import {accountAllowed} from './_password-store.mjs';
import {allRecords} from './_passport-health.mjs';
import {STORES,sha256,normalizedEmail} from './_stores.mjs';
import {LEGACY_STORE} from './_community.mjs';
import {cohort,get} from './_passport-cohort.mjs';
// A consumed token alone is not proof of successful authentication. Require
// a successful email_login recorded after the current login address was set.
export async function verifiedRecentLogin(user,sql=neon(env('DATABASE_URL'))){
 if(!user||!await accountAllowed(user))return false;
 const address=await loginAddress(user.userId);
 const active=address?.email||user.email;
 if((await loginUser(active))?.userId!==user.userId)return false;
 const since=new Date(Math.max(Date.now()-86400000,Date.parse(address?.changedAt||0)||0)).toISOString();
 const rows=await sql`SELECT count(*)::int AS count FROM wildones_passport_security_history WHERE user_id=${user.userId} AND action='email_login' AND outcome='success' AND created_at>=${since}::timestamptz`;
 return Number(rows[0]?.count)>0;
}
export async function reviewMerge(primaryEmail,secondaryEmail){
 const emails=[primaryEmail,secondaryEmail].map(normalizedEmail);
 if(emails.some(e=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(e)||e.length>254)||emails[0]===emails[1])throw Error('Two distinct verified login addresses required');
 const users=await Promise.all(emails.map(loginUser));
 if(users.some(u=>!u)||users[0].userId===users[1].userId)throw Error('Two distinct existing identities required');
 const ids=users.map(u=>u.userId);
 const sources={applications:STORES.applications,invitations:STORES.invitations,tickets:STORES.tickets,payments:STORES.payments,
  waivers:STORES.waivers,waiverHistory:STORES.waiverHistory,checkins:STORES.checkins,entitlements:STORES.entitlements,
  legacy:LEGACY_STORE,cohort:'wildones-request-cohort-v1'};
 const results=await Promise.all(Object.entries(sources).map(async([name,store])=>{
  try{const records=await allRecords(store,['legacy','cohort'].includes(name)?'member/':'');
   const matches=ids.map(id=>records.filter(({key,row})=>row.userId===id||(name==='cohort'&&row.id===id)||(name==='legacy'&&key==='member/'+id)).length);
   return [name,{complete:true,primary:matches[0],secondary:matches[1]}];
  }catch{return [name,{complete:false,primary:null,secondary:null}];}
 }));
 const counts=Object.fromEntries(results);
 const proof=await Promise.all(users.map(u=>verifiedRecentLogin(u).catch(()=>false)));
 const pilot=await get(cohort(),'pilot');
 const sameName=users[0].fullName?.trim().toLowerCase()===users[1].fullName?.trim().toLowerCase();
 const blockers=[];
 if(!proof.every(Boolean))blockers.push('Both accounts must complete a fresh genuine email sign-in within 24 hours.');
 if(!sameName)blockers.push('Names differ; resolve ownership separately.');
 if(Object.values(counts).some(x=>!x.complete))blockers.push('Some record sources could not be inspected.');
 if(pilot&&(pilot.id!==ids[0]||pilot.secondary!==ids[1]))blockers.push('A different protected grouping already exists.');
 const existingGroup=pilot?.id===ids[0]&&pilot?.secondary===ids[1];
 // Never transfer admissions, legal evidence, rewards, or authentication rights
 // based on this report. The existing pilot can group display records only.
 return {primary:ids[0],secondary:ids[1],proof:{primary:proof[0],secondary:proof[1]},counts,blockers,existingGroup,
  digest:sha256(JSON.stringify([ids,counts,proof])),transferAvailable:false,
  note:'Read-only reconciliation. Original IDs, signed waivers, admissions and payment records remain in place. Grouping is not an entitlement or authentication transfer.'};
}
