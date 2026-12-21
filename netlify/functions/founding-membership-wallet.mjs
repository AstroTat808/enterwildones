import {readFile} from 'node:fs/promises';
import {ensureFoundingNumber} from './_founding-number.mjs';
import {PKPass} from 'passkit-generator';
import {readVerifiedPassportSession} from './_passport-auth.mjs';
import {blobStore} from './_blob-store.mjs';
import {STORES} from './_stores.mjs';
import {legacyFor,legacyRecognitionFor} from './_community.mjs';
import {walletFounding} from './_community-policy.mjs';
import {sameOrigin} from './_security.mjs';
import {json} from './_response.mjs';
import {env} from './_env.mjs';
import {appleWalletCertificates} from './_apple-wallet.mjs';
import {googleWalletConfig,issueFoundingGoogleWallet} from './_google-wallet.mjs';
import {FOUNDING_CLASS,buildFoundingApplePass} from './_founding-membership.mjs';

const ORIGIN='https://enterwildones.com',headers={'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const reply=(data,status=200)=>json(data,status,headers);
const ASSETS=['icon.png','icon@2x.png','icon@3x.png','logo.png','logo@2x.png','logo@3x.png'];
export default async req=>{
  if(req.method!=='POST')return reply({error:'Method not allowed.'},405);
  if(new URL(req.url).origin!==ORIGIN||req.headers.get('origin')!==ORIGIN||!sameOrigin(req)||globalThis.Netlify?.context?.deploy?.context!=='production')return reply({error:'Production same-origin request required.'},403);
  if(!/^application\/json\b/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required.'},415);
  const body=await req.json().catch(()=>null);
  if(!body||Object.keys(body).length!==1||!['availability','apple','google'].includes(body.action))return reply({error:'Invalid membership request.'},400);
  try{
    const session=await readVerifiedPassportSession(req);
    if(!session)return reply({error:'Sign in to your Passport first.'},401);
    const user=await blobStore(STORES.users).get(session.userId,{type:'json',consistency:'strong'});
    if(!user||user.userId!==session.userId||user.status!=='active'||user.email!==session.email)return reply({error:'Sign in to your Passport first.'},401);
    const legacy=await legacyFor(session.userId);
    const recognition=await legacyRecognitionFor(user,legacy);
    if(!walletFounding(recognition))return reply({error:'Verified Founding Wild One recognition is required.'},403);
    // Explicitly commissioned, additive registry. If disabled, the previously
    // certified unnumbered recognition remains available. Never create tables here.
    let collectibleNumber=null;
    if(env('WILDONES_FOUNDING_NUMBERING_ENABLED')==='true'){
      const databaseUrl=env('DATABASE_URL');
      if(!databaseUrl)throw Error('Collectible registry unavailable');
      const {neon}=await import('@neondatabase/serverless');
      collectibleNumber=await ensureFoundingNumber(neon(databaseUrl),{sourceId:legacy.sourceId,recognition});
      // Recheck current eligibility after allocating; revoked numbers are reserved,
      // never displayed to a revoked or changed session and never recycled.
      const latestUser=await blobStore(STORES.users).get(session.userId,{type:'json',consistency:'strong'});
      const latestLegacy=await legacyFor(session.userId);
      if(latestUser?.userId!==session.userId||latestUser?.email!==session.email||latestLegacy?.sourceId!==legacy.sourceId||
        !walletFounding(await legacyRecognitionFor(latestUser,latestLegacy)))return reply({error:'Verified Founding Wild One recognition is required.'},403);
    }
    const passTypeIdentifier=env('WILDONES_APPLE_PASS_TYPE_ID'),teamIdentifier=env('WILDONES_APPLE_TEAM_ID');
    const certs=appleWalletCertificates(),apple=Boolean(passTypeIdentifier&&teamIdentifier&&certs);
    const google=googleWalletConfig(FOUNDING_CLASS);
    if(body.action==='availability')return reply({apple,google:Boolean(google),recognition,...(collectibleNumber?{collectibleNumber}:{})});
    if(body.action==='google'){
      if(!google)return reply({error:'Google membership passes are not configured.'},503);
      return reply({url:await issueFoundingGoogleWallet(google,{userId:session.userId,recognition,collectibleNumber})});
    }
    if(!apple)return reply({error:'Apple Wallet signing is not configured.'},503);
    const passJson=buildFoundingApplePass({userId:session.userId,recognition,passTypeIdentifier,teamIdentifier,collectibleNumber});
    const assets=Object.fromEntries(await Promise.all(ASSETS.map(async n=>[n,await readFile(new URL('./wallet-assets/'+n,import.meta.url))])));
    const pass=new PKPass({...assets,'pass.json':Buffer.from(JSON.stringify(passJson))},certs);
    return new Response(pass.getAsBuffer(),{headers:{...headers,'Content-Type':'application/vnd.apple.pkpass','Content-Disposition':'attachment; filename="founding-wild-one.pkpass"'}});
  }catch{return reply({error:'Membership verification or pass generation unavailable. Try again online.'},503);}
};
export const config={path:'/api/wallet/founding-membership'};
