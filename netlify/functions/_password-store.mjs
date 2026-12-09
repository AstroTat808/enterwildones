import { Pool,neon } from '@neondatabase/serverless';
import { env } from './_env.mjs';
import { sha256 } from './_stores.mjs';
export const passwordsEnabled=()=>env('WILDONES_PASSPORT_PASSWORD_ENABLED')==='true';
function connection(){const url=env('DATABASE_URL');if(!url)throw Error('Password database unavailable.');return url;}
export async function passwordRecord(userId){const sql=neon(connection());const rows=await sql`SELECT password_hash,version FROM wildones_passport_passwords WHERE user_id=${userId}`;return rows[0]||null;}
export async function credentialVersion(userId){const sql=neon(connection());const rows=await sql`SELECT version FROM wildones_passport_passwords WHERE user_id=${userId}`;return Number(rows[0]?.version||0);}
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
    const old=(await c.query('SELECT version FROM wildones_passport_passwords WHERE user_id=$1 FOR UPDATE',[userId])).rows[0];
    if(Number(old?.version||0)!==version)throw Error('Fresh email confirmation required.');
    const claim=await c.query('INSERT INTO wildones_passport_password_grants(token_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING token_id',[tokenId,userId]);
    if(!claim.rowCount)throw Error('Fresh email confirmation required.');
    const next=(await c.query('INSERT INTO wildones_passport_passwords(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,version=wildones_passport_passwords.version+1,updated_at=now() RETURNING version',[userId,hash])).rows[0];
    await c.query('COMMIT');return Number(next.version);
  }catch(e){await c?.query('ROLLBACK').catch(()=>{});throw e;}finally{c?.release();await pool.end();}
}
