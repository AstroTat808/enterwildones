import {createHash} from 'node:crypto';
import {isFoundingNumber} from './_founding-number.mjs';
import {walletFounding} from './_community-policy.mjs';

export const FOUNDING_CLASS='founding-membership';
export const FOUNDING_NOTICE='Recognition of verified NOCTURNE attendance on September 6, 2026 HST. Not an admission ticket, reward, or proof of current eligibility. Check your signed-in Passport for current recognition.';
export function foundingSerial(userId,recognition){
  if(typeof userId!=='string'||!userId||!walletFounding(recognition))throw Error('Founding membership unavailable');
  return 'FOUNDING-'+createHash('sha256').update('founding-membership-v1|'+userId).digest('hex').slice(0,40);
}
export function buildFoundingApplePass({userId,recognition,passTypeIdentifier,teamIdentifier,collectibleNumber=null}){
  if(collectibleNumber!==null&&!isFoundingNumber(collectibleNumber))throw Error('Invalid collectible number');
  if(!passTypeIdentifier||!teamIdentifier)throw Error('Apple Wallet unavailable');
  return {formatVersion:1,passTypeIdentifier,teamIdentifier,serialNumber:foundingSerial(userId,recognition),
    organizationName:'Wild Ones LLC',description:'Founding Wild One membership recognition',logoText:'WILD ONES',
    backgroundColor:collectibleNumber?'rgb(36, 25, 10)':'rgb(20, 13, 27)',foregroundColor:'rgb(255, 248, 235)',labelColor:'rgb(218, 176, 91)',sharingProhibited:true,
    generic:{primaryFields:[{key:'founding',label:'LIFETIME RECOGNITION',value:'Founding Wild One'}],
      secondaryFields:[{key:'realm',label:'ORIGIN',value:'NOCTURNE 2026'},{key:'type',label:'TYPE',value:'Membership only'},...(collectibleNumber?[{key:'collectible',label:'FOUNDERS EDITION',value:collectibleNumber}]:[])],
      backFields:[{key:'recognition',label:'About this pass',value:FOUNDING_NOTICE},{key:'passport',label:'Current recognition',value:'https://enterwildones.com/passport'}]}};
}
const localized=value=>({defaultValue:{language:'en-US',value}});
export function buildFoundingGoogleObject(config,{userId,recognition,collectibleNumber=null}){
  if(collectibleNumber!==null&&!isFoundingNumber(collectibleNumber))throw Error('Invalid collectible number');
  return {id:config.issuer+'.'+foundingSerial(userId,recognition),classId:config.classId,state:'ACTIVE',
    cardTitle:localized('Wild Ones'),header:localized('Founding Wild One'),subheader:localized('Lifetime recognition'),
    hexBackgroundColor:collectibleNumber?'#24190a':'#140d1b',textModulesData:[{id:'recognition',header:'NOCTURNE 2026',body:FOUNDING_NOTICE},...(collectibleNumber?[{id:'collectible',header:'FOUNDERS EDITION',body:collectibleNumber}]:[])]};
}
