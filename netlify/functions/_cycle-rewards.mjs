import { Pool } from '@neondatabase/serverless';
import { createHash,randomUUID } from 'node:crypto';
import { env } from './_env.mjs';
import { communityEnabled,currentMembership } from './_community.mjs';
import { blobStore } from './_blob-store.mjs';
import { STORES } from './_stores.mjs';
import { CREDIT_CENTS } from './_community-policy.mjs';
export const rewardsEnabled=()=>communityEnabled()&&env('WILDONES_CYCLE_REWARDS_ENABLED')==='true';
export function discountedAdmission(gross,credit=0){
  if(!Number.isSafeInteger(gross)||gross<50||![0,CREDIT_CENTS].includes(credit)||gross-credit<50)throw Error('Invalid admission discount.');
  return gross-credit;
}
async function tx(userId,fn){
  const url=env('DATABASE_URL');if(!url)throw Error('Reward database unavailable.');
  const pool=new Pool({connectionString:url,connectionTimeoutMillis:10000});let c;
  try{c=await pool.connect();await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,5))',[userId]);const r=await fn(c);await c.query('COMMIT');return r;}
  catch(e){await c?.query('ROLLBACK').catch(()=>{});throw e;}finally{c?.release();await pool.end();}
}
async function audit(c,row,transition){
  await c.query('INSERT INTO wildones_cycle_reward_audit(user_id,cycle_id,reward_type,transition,reservation_id,stripe_session_id,event_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[row.user_id,row.cycle_id,row.reward_type,transition,row.reservation_id||null,row.stripe_session_id||null,row.event_id||null]);
}
async function earn(c,userId,member){
  if(!member?.complete||!member.cycleId)return;
  const result=await c.query("INSERT INTO wildones_cycle_rewards(user_id,cycle_id,reward_type,amount_cents) VALUES($1,$2,'admission_credit',2000),($1,$2,'guest_endorsement',0) ON CONFLICT DO NOTHING RETURNING *",[userId,member.cycleId]);
  for(const row of result.rows)await audit(c,row,'earned');
}
export async function rewardState(user,member){
  if(!rewardsEnabled()||!user||user.status!=='active')return null;
  return tx(user.userId,async c=>{
    await earn(c,user.userId,member);
    const rows=(await c.query("SELECT cycle_id,reward_type,state,amount_cents,event_id,invitation_id FROM wildones_cycle_rewards WHERE user_id=$1 ORDER BY earned_at,cycle_id",[user.userId])).rows;
    return {credits:rows.filter(x=>x.reward_type==='admission_credit'),endorsements:rows.filter(x=>x.reward_type==='guest_endorsement')};
  });
}
export async function quoteCredit(user,gross,invitation){
  if(!rewardsEnabled()||!user||user.status!=='active'||gross<CREDIT_CENTS+50)return 0;
  const member=await currentMembership(user);if(!member.complete)return 0;
  const state=await rewardState(user,member);
  return state.credits.some(x=>x.cycle_id===member.cycleId&&(x.state==='available'||(x.state==='reserved'&&x.invitation_id===invitation.invitationId)))?CREDIT_CENTS:0;
}
export async function reserveCredit(user,event,invitation,attempt,gross){
  if(!rewardsEnabled()||!user||user.status!=='active'||gross<CREDIT_CENTS+50)return null;
  const member=await currentMembership(user);if(!member.complete)return null;
  return tx(user.userId,async c=>{
    await earn(c,user.userId,member);
    const row=(await c.query("SELECT * FROM wildones_cycle_rewards WHERE user_id=$1 AND cycle_id=$2 AND reward_type='admission_credit' FOR UPDATE",[user.userId,member.cycleId])).rows[0];
    if(!row||['redeemed','revoked'].includes(row.state))return null;
    if(row.state==='reserved')throw Error('An earlier Master Cycle credit reservation requires reconciliation.');
    const id=createHash('sha256').update(JSON.stringify([user.userId,member.cycleId,event.eventId,invitation.invitationId,attempt,randomUUID()])).digest('hex');
    const next=(await c.query("UPDATE wildones_cycle_rewards SET state='reserved',reservation_id=$3,event_id=$4,invitation_id=$5,stripe_session_id=NULL WHERE user_id=$1 AND cycle_id=$2 AND reward_type='admission_credit' AND state='available' RETURNING *",[user.userId,member.cycleId,id,event.eventId,invitation.invitationId])).rows[0];
    if(!next)throw Error('Credit reservation conflict.');
    await audit(c,next,'reserved');return {id,cycleId:member.cycleId,amountCents:CREDIT_CENTS};
  });
}
async function findLocked(c,userId,id){return (await c.query("SELECT * FROM wildones_cycle_rewards WHERE user_id=$1 AND reservation_id=$2 AND reward_type='admission_credit' FOR UPDATE",[userId,id])).rows[0];}
export async function attachCredit(userId,id,session){
  if(!id)return;
  if(!/^cs_(live|test)_/.test(session.id||''))throw Error('Invalid credit checkout session.');
  return tx(userId,async c=>{const row=await findLocked(c,userId,id);
    if(!row||row.state!=='reserved'||row.event_id!==session.metadata?.event_id||row.invitation_id!==session.metadata?.invitation_id||session.metadata?.user_id!==userId||session.metadata?.reward_reservation_id!==id||row.stripe_session_id&&row.stripe_session_id!==session.id)throw Error('Credit checkout identity mismatch.');
    if(row.stripe_session_id===session.id)return;
    await c.query('UPDATE wildones_cycle_rewards SET stripe_session_id=$2 WHERE reservation_id=$1',[id,session.id]);await audit(c,{...row,stripe_session_id:session.id},'session_attached');
  });
}
export async function settleCredit(record,session){
  const id=record?.rewardReservationId;if(!id){if(session.metadata?.reward_reservation_id)throw Error('Unexpected reward reservation.');return;}
  if(session.payment_status!=='paid'||session.metadata?.reward_reservation_id!==id||Number(record.rewardCreditCents)!==CREDIT_CENTS||Number(session.metadata?.reward_credit_cents)!==CREDIT_CENTS||Number(session.metadata?.admission_gross_cents)!==Number(record.admissionGrossCents)||Number(record.admissionGrossCents)-CREDIT_CENTS!==Number(record.admissionPriceCents))throw Error('Credit settlement mismatch.');
  return tx(record.userId,async c=>{
    const row=await findLocked(c,record.userId,id);
    if(!row||row.stripe_session_id!==session.id||row.event_id!==record.eventId||row.invitation_id!==record.invitationId)throw Error('Credit reservation missing.');
    if(row.state==='redeemed')return;
    if(row.state!=='reserved')throw Error('Credit reservation not active.');
    await c.query("UPDATE wildones_cycle_rewards SET state='redeemed',redeemed_at=now() WHERE reservation_id=$1",[id]);await audit(c,row,'redeemed');
  });
}
export async function releaseCredit({userId,id,sessionId=null,reason}){
  if(!id||!userId||!['definitive_rejection','expired','full_refund','price_changed'].includes(reason))return false;
  return tx(userId,async c=>{
    const row=await findLocked(c,userId,id);if(!row)return false;
    const refunded=reason==='full_refund';
    if(row.state!==(refunded?'redeemed':'reserved')||(row.stripe_session_id||null)!==sessionId)return false;
    if((reason==='expired'||refunded)&&!sessionId)return false;
    await audit(c,row,reason);
    await c.query("UPDATE wildones_cycle_rewards SET state='available',reservation_id=NULL,stripe_session_id=NULL,event_id=NULL,invitation_id=NULL,redeemed_at=NULL WHERE reservation_id=$1",[id]);return true;
  });
}
export async function issueEndorsement({user,member,email,event,expiresAt}){
  if(!rewardsEnabled()||!member?.complete||!member.cycleId||!event.ticketSalesOpen||Date.now()>=Date.parse(event.startsAt))throw Error('Endorsement unavailable.');
  return tx(user.userId,async c=>{
    await earn(c,user.userId,member);
    const row=(await c.query("SELECT * FROM wildones_cycle_rewards WHERE user_id=$1 AND cycle_id=$2 AND reward_type='guest_endorsement' FOR UPDATE",[user.userId,member.cycleId])).rows[0];
    const prior=(await c.query('SELECT * FROM wildones_guest_endorsements WHERE sponsor_id=$1 AND cycle_id=$2',[user.userId,member.cycleId])).rows[0];
    if(prior&&prior.state==='issued'&&prior.guest_email===email&&prior.event_id===event.eventId&&Date.parse(prior.expires_at)>Date.now())return prior;
    if(!row||row.state!=='available'||prior)throw Error('Endorsement already used or unavailable.');
    const id=randomUUID(),inserted=(await c.query("INSERT INTO wildones_guest_endorsements(endorsement_id,sponsor_id,cycle_id,guest_email,event_id,state,expires_at) VALUES($1,$2,$3,$4,$5,'issued',$6) RETURNING *",[id,user.userId,member.cycleId,email,event.eventId,expiresAt])).rows[0];
    await c.query("UPDATE wildones_cycle_rewards SET state='reserved',reservation_id=$3,event_id=$4 WHERE user_id=$1 AND cycle_id=$2 AND reward_type='guest_endorsement'",[user.userId,member.cycleId,id,event.eventId]);await audit(c,{...row,reservation_id:id,event_id:event.eventId},'endorsement_issued');return inserted;
  });
}

export async function getEndorsement(id){
  const url=env('DATABASE_URL');if(!url)throw Error('Reward database unavailable.');
  const pool=new Pool({connectionString:url,connectionTimeoutMillis:10000});
  try{return (await pool.query('SELECT * FROM wildones_guest_endorsements WHERE endorsement_id=$1',[id])).rows[0]||null;}finally{await pool.end();}
}
export async function claimEndorsement(id,sponsorId,claimIdentity,consentVersion){
  if(consentVersion!=='endorsement-v1')throw Error('Consent required.');
  return tx(sponsorId,async c=>{
    const row=(await c.query('SELECT * FROM wildones_guest_endorsements WHERE endorsement_id=$1 AND sponsor_id=$2 FOR UPDATE',[id,sponsorId])).rows[0];
    if(!row||row.state!=='issued'||Date.parse(row.expires_at)<=Date.now())throw Error('Endorsement is unavailable.');
    const reward=(await c.query("SELECT * FROM wildones_cycle_rewards WHERE user_id=$1 AND cycle_id=$2 AND reward_type='guest_endorsement' AND reservation_id=$3 FOR UPDATE",[row.sponsor_id,row.cycle_id,id])).rows[0];
    if(!reward||reward.state!=='reserved')throw Error('Endorsement is unavailable.');
    const user=await claimIdentity(row);
    if(!user||user.status!=='active'||user.email!==row.guest_email||user.userId===sponsorId)throw Error('Identity could not be verified.');
    await c.query("UPDATE wildones_guest_endorsements SET state='claimed',guest_user_id=$2,claimed_at=now(),consent_version=$3 WHERE endorsement_id=$1",[id,user.userId,consentVersion]);
    await c.query("UPDATE wildones_cycle_rewards SET state='redeemed',redeemed_at=now() WHERE reservation_id=$1",[id]);
    await audit(c,reward,'endorsement_claimed');return user;
  });
}
export async function claimedEndorsement(user,event){
  if(!rewardsEnabled()||!user||user.status!=='active')return null;
  const url=env('DATABASE_URL');if(!url)throw Error('Reward database unavailable.');
  const pool=new Pool({connectionString:url,connectionTimeoutMillis:10000});
  try{
    const row=(await pool.query("SELECT e.* FROM wildones_guest_endorsements e JOIN wildones_cycle_rewards r ON r.reservation_id=e.endorsement_id AND r.state='redeemed' AND r.reward_type='guest_endorsement' WHERE e.event_id=$1 AND e.guest_user_id=$2 AND e.guest_email=$3 AND e.state='claimed'",[event.eventId,user.userId,user.email])).rows[0];
    if(!row)return null;
    const sponsor=await blobStore(STORES.users).get(row.sponsor_id,{type:'json'});
    if(!sponsor||sponsor.status!=='active')return null;
    const member=await currentMembership(sponsor);
    return member.complete&&member.cycleId===row.cycle_id?row:null;
  }finally{await pool.end();}
}
