// Historical NOCTURNE requests are a single private, create-only snapshot.
// This endpoint cannot create accounts, tickets, invitations or marketing lists.
import {createDecipheriv,createHmac,timingSafeEqual} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {env} from './_env.mjs';
import {verifyAdminSession} from './_admin-auth.mjs';
import {parseCookies,sameOrigin} from './_security.mjs';
import {json} from './_response.mjs';
import {blobStore} from './_blob-store.mjs';
import {writeAudit} from './_audit.mjs';
import {importEnabled,inspectIdentity} from './_community.mjs';
import {sha256,normalizedEmail,normalizedPhone} from './_stores.mjs';

const schema='wildones.nocturne-2026.requests.v1', event='nocturne-2026-09-06';
const origin='https://enterwildones.com', storeName='wildones-historical-requests';
const batch=25, reviewMs=30*60*1000;
const fields=['sourceId','status','reviewedAt','createdAt','fullName','preferredName','email','phone',
  'location','instagram','referral','community','whyNocturne','groupNames'];
const consent=['conductAck','selectionAck','privacyAck','marketingOptIn'];
const statuses=['pending','shortlist','approved','declined'];
const derive=(secret,purpose)=>createHmac('sha256',secret).update(schema+'/'+purpose).digest();
const sign=(secret,purpose,value)=>createHmac('sha256',derive(secret,purpose)).update(value).digest('hex');
const equal=(a,b)=>typeof a==='string' && /^[a-f0-9]{64}$/.test(a) && timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const digestOf=rows=>sha256(JSON.stringify(rows));

function validate(records) {
  if (!Array.isArray(records) || !records.length || records.length>5000) throw Error('Invalid inventory');
  const ids=new Set();
  for (const r of records) {
    if (!r || Object.keys(r).length!==fields.length+consent.length ||
        !fields.every(k=>typeof r[k]==='string' || (k==='reviewedAt' && r[k]===null)) ||
        !consent.every(k=>typeof r[k]==='boolean'||r[k]===null) ||
        !statuses.includes(r.status) || !r.sourceId.trim() || r.sourceId.length>200 || ids.has(r.sourceId))
      throw Error('Invalid source request');
    ids.add(r.sourceId);
  }
}

export function openRequestExport(envelope,secret,now=Date.now()) {
  const payload=envelope?.payload;
  if (!secret || secret.length<32 || envelope?.schema!==schema ||
      typeof payload!=='string' || payload.length>4000000 || !/^[a-zA-Z0-9_-]+$/.test(payload) ||
      !equal(envelope.signature,sign(secret,'signature',payload))) throw Error('Invalid signature');
  const packed=Buffer.from(payload,'base64url');
  const decipher=createDecipheriv('aes-256-gcm',derive(secret,'encryption'),packed.subarray(0,12));
  decipher.setAAD(Buffer.from(schema));
  decipher.setAuthTag(packed.subarray(12,28));
  const plain=Buffer.concat([decipher.update(packed.subarray(28)),decipher.final()]);
  const doc=JSON.parse(gunzipSync(plain,{maxOutputLength:16000000}).toString('utf8'));
  const age=now-Date.parse(doc.exportedAt);
  if (doc.schema!==schema || doc.sourceEvent!==event || doc.count!==doc.records?.length ||
      !Number.isFinite(age) || age < -60000 || age>24*60*60*1000) throw Error('Stale or wrong event');
  validate(doc.records);
  return {records:doc.records,exportedAt:doc.exportedAt,digest:digestOf(doc.records)};
}

function counts(rows) {
  return Object.fromEntries(statuses.map(status=>[status,rows.filter(r=>r.status===status).length]));
}
function duplicates(rows,field,normalize) {
  const seen=new Set(), shared=new Set();
  for (const row of rows) {
    const id=normalize(row[field]);
    if (!id) continue;
    if (seen.has(id)) shared.add(id);
    seen.add(id);
  }
  return shared;
}
async function review(records,offset) {
  const emails=duplicates(records,'email',normalizedEmail), phones=duplicates(records,'phone',normalizedPhone);
  const report={sharedContact:0,invalidContact:0,identityConflict:0,existingPassport:0,noPassport:0};
  const slice=records.slice(offset,offset+batch);
  for (let i=0;i<slice.length;i+=5) {
    await Promise.all(slice.slice(i,i+5).map(async row=>{
      if (emails.has(normalizedEmail(row.email))||phones.has(normalizedPhone(row.phone))) {
        report.sharedContact++;
        return;
      }
      const id=await inspectIdentity(row);
      if (id.error) report[id.error==='invalid_contact'?'invalidContact':'identityConflict']++;
      else report[id.user?'existingPassport':'noPassport']++;
    }));
  }
  return report;
}
export async function readArchive(store) {
  const archive=await store.get(event,{type:'json',consistency:'strong'});
  if (archive===null) return null;
  validate(archive.records);
  if (archive.schema!==schema || archive.digest!==digestOf(archive.records)) throw Error('Archive integrity');
  return archive;
}
function summary(archive) {
  return {total:archive.records.length,counts:counts(archive.records),digest:archive.digest,importedAt:archive.importedAt};
}
function browse(archive,body) {
  if (!archive) return json({total:0,matches:0,records:[],nextOffset:null});
  const q=String(body.query||'').trim().toLowerCase().slice(0,200);
  const rows=archive.records.filter(r=>!q||[r.sourceId,r.fullName,r.preferredName,r.phone,r.email,r.status]
    .some(value=>value.toLowerCase().includes(q)));
  const offset=body.offset??0;
  if (!Number.isSafeInteger(offset)||offset<0||offset>rows.length) return json({error:'Invalid page.'},400);
  return json({...summary(archive),matches:rows.length,records:rows.slice(offset,offset+batch),
    nextOffset:offset+batch<rows.length?offset+batch:null});
}

export default async req=>{
  if (req.method!=='POST') return json({error:'Method not allowed.'},405);
  const session=parseCookies(req).wildones_admin||'';
  if (new URL(req.url).origin!==origin || req.headers.get('origin')!==origin || !sameOrigin(req) ||
      !verifyAdminSession(session)||globalThis.Netlify?.context?.deploy?.context!=='production')
    return json({error:'Production admin session required.'},403);
  if (!/^application\/json\b/i.test(req.headers.get('content-type')||'')) return json({error:'JSON required.'},415);
  const body=await req.json().catch(()=>null);
  if (!['browse','dry-run','apply'].includes(body?.action)) return json({error:'Unknown action.'},400);
  try {
    const store=blobStore(storeName), prior=await readArchive(store);
    if (body.action==='browse') return browse(prior,body);
    const secret=env('WILDONES_LEGACY_MIGRATION_SECRET');
    if (!importEnabled()||secret.length<32) return json({error:'Protected production migration is disabled.'},403);
    let snapshot;
    try { snapshot=openRequestExport(body.envelope,secret); }
    catch { return json({error:'Invalid or expired request archive. Get a fresh signed export.'},400); }
    const {digest,records}=snapshot;
    if (prior && prior.digest!==digest) return json({error:'A different snapshot already exists. Nothing was replaced.'},409);
    if (prior) return json({...summary(prior),state:'already_imported'});
    const pages=Math.ceil(records.length/batch);
    const proof=(offset,expires)=>sign(secret,'review',JSON.stringify([sha256(session),digest,offset,batch,expires]));
    if (body.action==='dry-run') {
      const offset=body.offset??0;
      if (!Number.isSafeInteger(offset)||offset<0||offset%batch||offset>=records.length)
        return json({error:'Invalid batch.'},400);
      const contacts=await review(records,offset), expires=Date.now()+reviewMs;
      return json({...summary(snapshot),state:'review',contacts,offset,
        nextOffset:offset+batch<records.length?offset+batch:null,proof:{expires,mac:proof(offset,expires)}});
    }
    const now=Date.now();
    if (body.confirm!==digest || !Array.isArray(body.proofs) || body.proofs.length!==pages ||
        !body.proofs.every((p,i)=>Number.isSafeInteger(p?.expires) && p.expires>now &&
          p.expires<=now+reviewMs && equal(p.mac,proof(i*batch,p.expires))))
      return json({error:'Review all batches in the same admin session and confirm the exact snapshot.'},409);
    await writeAudit({action:'community.request_archive_authorized',actor:'admin',targetType:'request_archive',
      targetId:event,detail:{digest,total:records.length,counts:counts(records)},strict:true});
    const saved=await store.setJSON(event,{schema,...snapshot,importedAt:new Date().toISOString()},{onlyIfNew:true});
    const verified=await readArchive(store);
    if (!verified || verified.digest!==digest) return json({error:'Archive conflict. Review before continuing.'},409);
    return json({...summary(verified),state:saved?.modified?'imported':'already_imported'});
  } catch {
    return json({error:'Archive could not be verified. Check saved history before resuming.'},503);
  }
};
export const config={path:'/api/admin/request-archive'};
