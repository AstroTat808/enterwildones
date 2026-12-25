import {createHash} from 'node:crypto';
import {walletFounding} from './_community-policy.mjs';

export const NUMBER_PATTERN=/^FWO-(?:[0-9]{4}|[1-9][0-9]{4,18})$/;
export function isFoundingNumber(value){
  if(typeof value!=='string'||!NUMBER_PATTERN.test(value))return false;
  try{return formatFoundingNumber(BigInt(value.slice(4)))===value;}catch{return false;}
}
export function formatFoundingNumber(value){
  const n=String(value??'');
  if(!/^[1-9][0-9]{0,18}$/.test(n)||BigInt(n)>9223372036854775807n)throw Error('Invalid collectible number');
  return 'FWO-'+n.padStart(4,'0');
}
export function foundingSourceHash(sourceId){
  if(typeof sourceId!=='string'||!sourceId.trim()||sourceId.length>200)throw Error('Invalid historical source');
  return createHash('sha256').update('wildones-founding-nocturne-2026|'+sourceId).digest('hex');
}
// Caller must supply the server-verified recognition and persisted source ID,
// never a client-provided ID. A database unique constraint is the arbiter of
// concurrent assignments. Numbers may contain gaps; never recycle them.
export async function ensureFoundingNumber(sql,{sourceId,recognition}){
  if(!walletFounding(recognition))throw Error('Verified founding recognition required');
  const hash=foundingSourceHash(sourceId);
  const lookup=()=>sql`SELECT collectible_number::text AS number FROM wildones_founding_collectible_numbers WHERE source_hash=${hash}`;
  let rows=await lookup();
  if(!rows.length){
    rows=await sql`INSERT INTO wildones_founding_collectible_numbers(source_hash) VALUES (${hash}) ON CONFLICT (source_hash) DO NOTHING RETURNING collectible_number::text AS number`;
    if(!rows.length)rows=await lookup();
  }
  if(rows.length!==1)throw Error('Collectible number unavailable');
  return formatFoundingNumber(rows[0].number);
}
