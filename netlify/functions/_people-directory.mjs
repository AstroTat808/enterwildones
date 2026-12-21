import { createHash } from 'node:crypto';
import { LEGACY_EVENT,legacySourceClaimMatches,foundingRecognition } from './_community-policy.mjs';

const hash=v=>createHash('sha256').update(String(v)).digest('hex');
const email=v=>String(v??'').trim().toLowerCase();
const phone=v=>String(v??'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
const statuses=['approved','pending','shortlist','declined'];
const filters=['all',...statuses,'founding','approved-history','passport','archive-only','review'];
const validId=id=>typeof id==='string'&&id.length>0;
const unique=x=>[...new Set(x.filter(Boolean))];

// Join only persisted source ownership claims and an explicitly recorded display grouping.
// Never infer ownership from names, email addresses, phone numbers, or current statuses.
export function buildPeopleDirectory(directory,archive,claims){
  if(!archive||!Array.isArray(archive.records))throw Error('Historical archive unavailable');
  const accounts=directory.people||[],passportIds=new Set(accounts.map(a=>a.id));
  if(passportIds.size!==accounts.length||accounts.some(a=>!validId(a.id)))throw Error('Invalid Passport directory');
  const requests=new Map(archive.records.map(r=>[r.sourceId,r]));
  if(requests.size!==archive.records.length||archive.records.some(r=>!validId(r.sourceId)||!statuses.includes(r.status)))throw Error('Invalid request directory');
  const counts=Object.fromEntries(statuses.map(status=>[status,archive.records.filter(r=>r.status===status).length]));
  const explicitGroup=directory.primary!==directory.secondary&&passportIds.has(directory.primary)&&passportIds.has(directory.secondary);
  const groups=new Map(),byAccount=new Map(),reviewSources=new Set();
  for(const a of accounts){
    const id=explicitGroup&&a.id===directory.secondary?directory.primary:a.id;
    const key='passport:'+id;
    if(!groups.has(key))groups.set(key,{key,primary:id,accounts:[],requests:[],memberships:[],review:false});
    const entry=groups.get(key);
    entry.accounts.push(a);byAccount.set(a.id,entry);
  }
  const entries=directory.legacy||[];
  const claimsBySource=new Map(claims.map(c=>[c.key,c.row]));
  const ownerCounts=new Map(),memberCounts=new Map(),linkedSources=new Set();
  for(const {row:r} of entries){
    ownerCounts.set(r.sourceId,(ownerCounts.get(r.sourceId)||0)+1);
    memberCounts.set(r.userId,(memberCounts.get(r.userId)||0)+1);
  }
  for(const {key,row:r} of entries){
    const entry=byAccount.get(r.userId);
    const a=entry?.accounts.find(a=>a.id===r.userId);
    const request=requests.get(r.sourceId);
    const claim=claimsBySource.get('source/'+hash(r.sourceId));
    const valid=Boolean(entry&&key==='member/'+r.userId&&ownerCounts.get(r.sourceId)===1&&
      memberCounts.get(r.userId)===1&&request?.status==='approved'&&legacySourceClaimMatches(r.userId,r,claim));
    if(!valid){reviewSources.add(r.sourceId||key);if(entry)entry.review=true;continue;}
    entry.requests.push(request);linkedSources.add(r.sourceId);
    const recognition=foundingRecognition({userId:a.id,status:a.status},r,claim);
    entry.memberships.push({userId:r.userId,sourceId:r.sourceId,status:r.revokedAt?'revoked':recognition?'founding':'approved-history',
      attendance:r.attendance,approvedAt:r.approvedAt??null,checkedInAt:r.checkedInAt??null,ticketId:r.ticketId??null,
      importedAt:r.importedAt??null,revokedAt:r.revokedAt??null,recognition});
  }
  for(const {key,row:c} of claims){
    if(key!=='source/'+hash(c.sourceId)||!linkedSources.has(c.sourceId)){
      reviewSources.add(c.sourceId||key);const entry=byAccount.get(c.userId);if(entry)entry.review=true;
    }
  }
  for(const r of archive.records){
    if(linkedSources.has(r.sourceId))continue;
    const key='request:'+r.sourceId;
    groups.set(key,{key,primary:null,accounts:[],requests:[r],memberships:[],review:reviewSources.has(r.sourceId)});
  }
  const rows=[...groups.values()];
  const contactOwners=new Map();
  for(const r of rows){
    const contacts=unique([...r.accounts,...r.requests].flatMap(p=>[p.email&&'e:'+email(p.email),
      p.original&&'e:'+email(p.original),phone(p.phone).length>=7&&'p:'+phone(p.phone)]));
    for(const contact of contacts){
      if(!contactOwners.has(contact))contactOwners.set(contact,new Set());contactOwners.get(contact).add(r.key);
    }
    r.accounts.sort((a,b)=>Number(b.id===r.primary)-Number(a.id===r.primary)||a.id.localeCompare(b.id));
    r.name=r.accounts[0]?.name||r.requests[0]?.fullName||'Unnamed';
    r.sharedContact=false;
  }
  for(const owners of contactOwners.values())if(owners.size>1)for(const key of owners)groups.get(key).sharedContact=true;
  rows.sort((a,b)=>a.name.localeCompare(b.name)||a.key.localeCompare(b.key));
  return {rows,events:directory.events||[],summary:{applications:archive.records.length,decisions:counts,
    passportRecords:accounts.length,passportEntries:accounts.length-(explicitGroup?1:0),directoryEntries:rows.length,
    linkedRequests:linkedSources.size,archiveOnly:archive.records.length-linkedSources.size,
    memberships:rows.reduce((n,r)=>n+r.memberships.length,0),
    founding:rows.reduce((n,r)=>n+r.memberships.filter(m=>m.recognition).length,0),
    sourceExceptions:reviewSources.size,sharedContactEntries:rows.filter(r=>r.sharedContact).length,
    archiveImportedAt:archive.importedAt??null}};
}
export const PEOPLE_PAGE_SIZE=25;
export function pagePeople(model,{query='',filter='all',offset=0}={}){
  if(!filters.includes(filter)||!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid directory filter');
  const q=String(query).trim().toLowerCase().slice(0,200);
  const rows=model.rows.filter(r=>{
    const searchable=[r.name,...r.accounts.flatMap(a=>[a.id,a.name,a.email,a.original,a.phone,a.status]),
      ...r.requests.flatMap(a=>[a.sourceId,a.fullName,a.preferredName,a.email,a.phone,a.status]),
      ...r.memberships.map(m=>m.status)];
    const match=!q||searchable.some(v=>String(v??'').toLowerCase().includes(q))||
      (phone(q).length>=7&&[...r.accounts,...r.requests].some(p=>phone(p.phone).includes(phone(q))));
    if(!match)return false;
    if(statuses.includes(filter))return r.requests.some(a=>a.status===filter);
    return filter==='all'||filter==='passport'&&r.accounts.length>0||filter==='archive-only'&&r.accounts.length===0||
      filter==='founding'&&r.memberships.some(m=>m.recognition)||filter==='approved-history'&&r.memberships.some(m=>m.status==='approved-history')||
      filter==='review'&&(r.review||r.sharedContact);
  });
  if(offset>rows.length)throw Error('Invalid directory page');
  return {summary:model.summary,events:model.events,total:rows.length,offset,rows:rows.slice(offset,offset+PEOPLE_PAGE_SIZE),
    nextOffset:offset+PEOPLE_PAGE_SIZE<rows.length?offset+PEOPLE_PAGE_SIZE:null};
}
