import { createHmac,timingSafeEqual } from 'node:crypto';
const format=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function sign(id,secret){return createHmac('sha256',secret).update('wildones:endorsement:v1:'+id).digest('base64url');}
export function endorsementToken(id,secret){if(!format.test(id)||typeof secret!=='string'||secret.length<32)throw Error('Endorsement signing unavailable.');return id+'.'+sign(id,secret);}
export function readEndorsementToken(token,secret){if(typeof token!=='string'||typeof secret!=='string'||secret.length<32)return null;const [id,sig,extra]=token.split('.');if(extra!==undefined||!format.test(id)||! /^[A-Za-z0-9_-]{43}$/.test(sig||''))return null;return timingSafeEqual(Buffer.from(sig),Buffer.from(sign(id,secret)))?id:null;}
