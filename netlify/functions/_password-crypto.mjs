import { randomBytes,scrypt as rawScrypt,timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(rawScrypt);
const OPTIONS={N:32768,r:8,p:1,maxmem:64*1024*1024};
const DUMMY='s1$00000000000000000000000000000000$'+'0'.repeat(64);
export function validPassword(p){return typeof p==='string'&&[...p].length>=15&&[...p].length<=128&&Buffer.byteLength(p)<=512;}
export async function hashPassword(password){
  if(!validPassword(password))throw Error('Password must contain 15–128 characters.');
  const salt=randomBytes(16),digest=await scrypt(password,salt,32,OPTIONS);
  return 's1$'+salt.toString('hex')+'$'+digest.toString('hex');
}
export async function verifyPassword(password,encoded){
  const wellFormed=typeof encoded==='string'&&/^s1\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(encoded);
  const [,salt,digest]=(wellFormed?encoded:DUMMY).split('$');
  const candidate=typeof password==='string'&&Buffer.byteLength(password)<=512?password:'';
  const actual=await scrypt(candidate,Buffer.from(salt,'hex'),32,OPTIONS);
  return timingSafeEqual(actual,Buffer.from(digest,'hex'))&&wellFormed&&validPassword(candidate);
}
