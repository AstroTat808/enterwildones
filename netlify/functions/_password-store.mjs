import { Pool,neon } from '@neondatabase/serverless';
import { env } from './_env.mjs';
import { sha256 } from './_stores.mjs';
export const passwordsEnabled=()=>env('WILDONES_PASSPORT_PASSWORD_ENABLED')==='true';
export const accountSecurityEnabled=()=>passwordsEnabled()||env('WILDONES_PASSPORT_ACCOUNT_SECURITY_ENABLED')==='true';
function connection(){const url=env('DATABASE_URL');if(!url)throw Error('Password database unavailable.');return url;}
export async function passwordRecord(userId){const sql=neon(connection());const rows=await sql`SELECT password_hash,version,suspended FROM wildones_passport_passwords WHERE user_id=${userId}`;return rows[0]||null;}
export async function credentialState(userId){const sql=neon(connection());const rows=await sql`SELECT version,suspended,(password_hash LIKE 's1$%') AS password_set FROM wildones_passport_passwords WHERE user_id=${userId}`;const row=rows[0];return {version:Number(row?.version||0),suspended:row?.suspended===true,passwordSet:row?.password_set===true};}
export async function credentialVersion(userId){return (await credentialState(userId)).version;}
export async function accountAllowed(user){return Boolean(user?.status==='active'&&(!accountSecurityEnabled()||!(await credentialState(user.userId)).suspended));}
export async function loginHistory(userId,action,outcome){if(!accountSecurityEnabled()||!userId)return;const sql=neon(connection());await sql`INSERT INTO wildones_passport_security_history(user_id,action,outcome,actor) VALUES(${userId},${action},${outcome},'guest')`;}
export async function accountHistory(userId){const sql=neon(connection());return sql`SELECT action,outcome,actor,reason,created_at FROM wildones_passport_security_history WHERE user_id=${userId} ORDER BY created_at DESC,id DESC LIMIT 100`;}
export async function ratePassword(email,ip){
  const sql=neon(connection()),bucket=Math.floor(Date.now()/900000);
  const keys=['email/'+sha256(email),'ip/'+sha256(ip)].sort();
  const rows=await sql`INSERT INTO wildones_password_rate(rate_key,bucket,attempts) VALUES (${keys[0]},${bucket},1),(${keys[1]},${bucket},1) ON CONFLICT(rate_key) DO UPDATE SET attempts=CASE WHEN wildones_password_rate.bucket=EXCLUDED.bucket THEN wildones_password_rate.attempts+1 ELSE 1 END,bucket=EXCLUDED.bucket RETURNING rate_key,attempts`;
  return rows.length===2&&rows.every(r=>Number(r.attempts)<=(r.rate_key.startsWith('email/')?8:35));
}
export async function enrollPassword({userId,tokenId,version,hash}){
  const pool=new Pool({connectionString:connection(),connectionTimeoutMillis:10000});let c;
  try{
    c=await pool.connect();await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[userId]);
    const proof=(await c.query("SELECT user_id,consumed_at FROM wildones_passport_magic_links WHERE token_id=$1 AND user_id=$2 AND consumed_at>=now()-interval '15 minutes'",[tokenId,userId])).rows[0];
    if(!proof)throw Error('Fresh email confirmation required.');
    const old=(await c.query('SELECT version,suspended FROM wildones_passport_passwords WHERE user_id=$1 FOR UPDATE',[userId])).rows[0];
    if(old?.suspended||Number(old?.version||0)!==version)throw Error('Fresh email confirmation required.');
    const claim=await c.query('INSERT INTO wildones_passport_password_grants(token_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING token_id',[tokenId,userId]);
    if(!claim.rowCount)throw Error('Fresh email confirmation required.');
    const next=(await c.query('INSERT INTO wildones_passport_passwords(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,version=wildones_passport_passwords.version+1,updated_at=now() RETURNING version',[userId,hash])).rows[0];
    await c.query("INSERT INTO wildones_passport_security_history(user_id,action,outcome,actor) VALUES($1,'password_enrolled','success','guest')",[userId]);
    await c.query('COMMIT');return Number(next.version);
  }catch(e){await c?.query('ROLLBACK').catch(()=>{});throw e;}finally{c?.release();await pool.end();}
}

export async function adminAccountAction({userId,expectedVersion,action,reason}){
  if(!accountSecurityEnabled()||!['reset_password','revoke_sessions','suspend','reinstate'].includes(action)||typeof reason!=='string'||reason.trim().length<8||reason.length>500)throw Error('Invalid account action.');
  const pool=new Pool({connectionString:connection(),connectionTimeoutMillis:10000});let c;
  try{
    c=await pool.connect();await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[userId]);
    const old=(await c.query('SELECT version,suspended,password_hash FROM wildones_passport_passwords WHERE user_id=$1 FOR UPDATE',[userId])).rows[0];
    const version=Number(old?.version||0);if(version!==expectedVersion)throw Error('Account changed. Inspect again.');
    const suspended=action==='suspend'?true:action==='reinstate'?false:Boolean(old?.suspended);
    const hash=action==='reset_password'?'disabled':old?.password_hash||'disabled';
    await c.query('INSERT INTO wildones_passport_passwords(user_id,password_hash,version,suspended) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,version=EXCLUDED.version,suspended=EXCLUDED.suspended,updated_at=now()',[userId,hash,version+1,suspended]);
    await c.query("UPDATE wildones_passport_magic_links SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL",[userId]);
    await c.query("INSERT INTO wildones_passport_security_history(user_id,action,outcome,actor,reason) VALUES($1,$2,'success','admin',$3)",[userId,action,reason.trim()]);
    await c.query('COMMIT');return {version:version+1,suspended};
  }catch(e){await c?.query('ROLLBACK').catch(()=>{});throw e;}finally{c?.release();await pool.end();}
}
