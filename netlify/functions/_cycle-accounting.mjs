import {createHash} from 'node:crypto';
import {Pool} from '@neondatabase/serverless';
import {env} from './_env.mjs';
import {CYCLE_ID} from './_events.mjs';

export const SCOPES=['aureva-2026','halora-2027','sunveil-2027','nocturne-2027','shared'];
export const CATEGORIES=['talent','production','venue','staffing','security','marketing','insurance_permits','drink_fulfillment','merchandise','transport','processor_fees','other'];
export const METHODS=['cash','check','ach','card','wire','other'];
const ACTIONS=['create_bill','record_payment','reverse_payment','void_bill','attach_document'];
const LIMIT=1048576;
const MAX_BODY=1500000;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export class LedgerError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const bad=(s,status)=>{throw new LedgerError(s,status);};
const sha=b=>createHash('sha256').update(b).digest('hex');
export function uuid(v){if(typeof v!=='string'||!idPattern.test(v))bad('Invalid record identifier.');return v.toLowerCase();}
function field(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))bad('Invalid text field.');return v.trim();}
function choose(v,options){if(!options.includes(v))bad('Invalid selection.');return v;}
function date(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'2000-01-01'||v>'2100-12-31'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)bad('Invalid calendar date.');return v;}
export function amount(v){if(typeof v!=='string'||!/^\d{1,7}(?:\.\d{1,2})?$/.test(v))bad('Enter a positive USD amount with at most two decimal places.');const [a,b='']=v.split('.'),n=Number(a)*100+Number((b+'00').slice(0,2));if(!Number.isSafeInteger(n)||n<1||n>100000000)bad('Amount must be between $0.01 and $1,000,000.');return n;}
export function validateDocument(body){
 const filename=field(body.filename,120);if(!/^[a-zA-Z0-9][a-zA-Z0-9 ._()-]*$/.test(filename)||filename.includes('..'))bad('Use a simple attachment filename.');
 const mediaType=choose(body.mediaType,['application/pdf','image/jpeg','image/png']);
 if(typeof body.base64!=='string'||!body.base64||body.base64.length>Math.ceil(LIMIT/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64))bad('Invalid attachment or file larger than 1 MiB.');
 const bytes=Buffer.from(body.base64,'base64');if(!bytes.length||bytes.length>LIMIT||bytes.toString('base64')!==body.base64)bad('Invalid attachment encoding.');
 const typeOk=mediaType==='application/pdf'?bytes.subarray(0,5).equals(Buffer.from('%PDF-')):mediaType==='image/jpeg'?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(!typeOk||!(mediaType==='application/pdf'?/\.pdf$/i:mediaType==='image/jpeg'?/\.jpe?g$/i:/\.png$/i).test(filename))bad('Attachment type and file extension must match.');
 return {filename,mediaType,kind:choose(body.kind,['invoice','receipt','payment_proof','other']),sha256:sha(bytes),bytes};
}
export function normalize(body){
 if(!body||typeof body!=='object'||Array.isArray(body))bad('Invalid request.');
 const action=choose(body.action,ACTIONS),requestId=uuid(body.requestId);let fields,bytes=null;
 if(action==='create_bill'){
   const billDate=date(body.billDate),dueDate=body.dueDate?date(body.dueDate):null;if(dueDate&&dueDate<billDate)bad('Due date cannot precede bill date.');
   fields={scope:choose(body.scope,SCOPES),vendor:field(body.vendor,160),invoiceRef:field(body.invoiceRef,100),category:choose(body.category,CATEGORIES),billDate,dueDate,description:field(body.description,1000),amountCents:amount(body.amount)};
 }else{
   const billId=uuid(body.billId);
   if(action==='record_payment')fields={billId,amountCents:amount(body.amount),effectiveDate:date(body.effectiveDate),method:choose(body.method,METHODS),reference:field(body.reference,120)};
   else if(action==='reverse_payment')fields={billId,reversesId:uuid(body.reversesId),effectiveDate:date(body.effectiveDate),reason:field(body.reason,500)};
   else if(action==='void_bill')fields={billId,effectiveDate:date(body.effectiveDate),reason:field(body.reason,500)};
   else {const d=validateDocument(body);bytes=d.bytes;delete d.bytes;fields={billId,...d};}
 }
 return {action,requestId,fields,bytes,digest:sha(JSON.stringify({action,fields}))};
}
export async function boundedBody(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))bad('JSON required.',415);
 const declared=Number(req.headers.get('content-length')||0);if(declared>MAX_BODY)bad('Request too large.',413);
 const reader=req.body?.getReader();if(!reader)bad('Missing request.');
 const chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();bad('Request too large.',413);}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{bad('Invalid JSON.');}
}
function connection(){const url=env('DATABASE_URL');if(!url)bad('Accounting database is not configured.',503);return new Pool({connectionString:url,connectionTimeoutMillis:10000});}
export async function transaction(readOnly,operation){
 const pool=connection();let client;
 try{client=await pool.connect();await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');const result=await operation(client);await client.query('COMMIT');return result;}
 catch(err){if(client)await client.query('ROLLBACK').catch(()=>{});if(err instanceof LedgerError)throw err;if(['23505','23514','23503'].includes(err.code))bad('Duplicate reference or protected balance/history conflict. Review the existing record.',409);throw err;}
 finally{client?.release();await pool.end();}
}
export async function applyOperation(client,op){
 const {requestId,action,fields:f,digest,bytes}=op;
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['finance-request/'+requestId]);
 const previous=(await client.query('SELECT action,payload_sha256,result FROM wildones_finance_requests WHERE request_id=$1',[requestId])).rows[0];
 if(previous){if(previous.action!==action||previous.payload_sha256!==digest)bad('Request ID already used for a different operation.',409);return {...previous.result,replayed:true};}
 let result={billId:f.billId||requestId,recordId:requestId,action};
 if(action==='create_bill'){
   await client.query('INSERT INTO wildones_finance_bills(bill_id,cycle_id,scope,vendor,invoice_ref,category,bill_date,due_date,description,amount_cents) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[requestId,CYCLE_ID,f.scope,f.vendor,f.invoiceRef,f.category,f.billDate,f.dueDate,f.description,f.amountCents]);
 }else{
   const bill=(await client.query('SELECT bill_id FROM wildones_finance_bills WHERE cycle_id=$1 AND bill_id=$2 FOR UPDATE',[CYCLE_ID,f.billId])).rows[0];if(!bill)bad('Bill not found in this cycle.',404);
   if(action==='record_payment')await client.query("INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,method,reference) VALUES($1,$2,'payment',$3,$4,$5,$6)",[requestId,f.billId,f.amountCents,f.effectiveDate,f.method,f.reference]);
   else if(action==='reverse_payment'){
     const original=(await client.query("SELECT amount_cents FROM wildones_finance_entries WHERE bill_id=$1 AND entry_id=$2 AND kind='payment'",[f.billId,f.reversesId])).rows[0];if(!original)bad('Original payment not found.',404);
     await client.query("INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reverses_id,reason) VALUES($1,$2,'reversal',$3,$4,$5,$6)",[requestId,f.billId,original.amount_cents,f.effectiveDate,f.reversesId,f.reason]);
   }else if(action==='void_bill')await client.query("INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reason) VALUES($1,$2,'void',0,$3,$4)",[requestId,f.billId,f.effectiveDate,f.reason]);
   else await client.query('INSERT INTO wildones_finance_documents(document_id,bill_id,kind,filename,media_type,sha256,contents) VALUES($1,$2,$3,$4,$5,$6,$7)',[requestId,f.billId,f.kind,f.filename,f.mediaType,f.sha256,bytes]);
 }
 await client.query('INSERT INTO wildones_finance_requests(request_id,action,payload_sha256,result) VALUES($1,$2,$3,$4::jsonb)',[requestId,action,digest,JSON.stringify(result)]);
 return result;
}
const toInt=v=>{if(!['number','string'].includes(typeof v)||!/^\d+$/.test(String(v)))throw Error('Missing ledger amount');const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid ledger amount');return n;};
const formatBill=r=>({billId:r.bill_id,scope:r.scope,vendor:r.vendor,invoiceRef:r.invoice_ref,category:r.category,billDate:r.bill_date,dueDate:r.due_date,description:r.description,amountCents:toInt(r.amount_cents),paidCents:toInt(r.paid_cents),outstandingCents:toInt(r.outstanding_cents),status:r.status,recordedAt:r.recorded_at});
const billColumns='bill_id,scope,vendor,invoice_ref,category,bill_date::text,due_date::text,description,amount_cents,paid_cents,outstanding_cents,status,recorded_at';
export async function readSummary(client){
 const rows=(await client.query("SELECT scope,COUNT(*) FILTER(WHERE NOT voided)::int AS bill_count,COUNT(*) FILTER(WHERE status='overdue')::int AS overdue_count,COALESCE(SUM(amount_cents) FILTER(WHERE NOT voided),0) AS incurred_cents,COALESCE(SUM(paid_cents) FILTER(WHERE NOT voided),0) AS paid_cents,COALESCE(SUM(outstanding_cents),0) AS outstanding_cents,COALESCE(SUM(amount_cents) FILTER(WHERE NOT voided AND category='processor_fees'),0) AS fee_cents FROM wildones_finance_balances WHERE cycle_id=$1 GROUP BY scope",[CYCLE_ID])).rows;
 const fields=['billCount','overdueCount','incurredCents','paidCents','outstandingCents','feeCents'];
 if(new Set(rows.map(r=>r.scope)).size!==rows.length||rows.some(r=>!SCOPES.includes(r.scope)||
   ['bill_count','overdue_count','incurred_cents','paid_cents','outstanding_cents','fee_cents'].some(k=>r[k]==null)))throw Error('Incomplete ledger summary.');
 const scopes=SCOPES.map(scope=>{const r=rows.find(x=>x.scope===scope);return {scope,billCount:toInt(r?.bill_count??0),overdueCount:toInt(r?.overdue_count??0),incurredCents:toInt(r?.incurred_cents??0),paidCents:toInt(r?.paid_cents??0),outstandingCents:toInt(r?.outstanding_cents??0),feeCents:toInt(r?.fee_cents??0)};});
 const totals=Object.fromEntries(fields.map(k=>[k,toInt(scopes.reduce((s,r)=>s+r[k],0))]));
 if(scopes.some(r=>r.incurredCents!==r.paidCents+r.outstandingCents||r.feeCents>r.incurredCents))throw Error('Ledger summary does not reconcile.');
 return {cycleId:CYCLE_ID,currency:'usd',generatedAt:new Date().toISOString(),scopes,totals};
}
export async function readList(client,url){
 const scope=url.searchParams.get('scope')||'all',status=url.searchParams.get('status')||'all',search=(url.searchParams.get('search')||'').trim();
 if(!['all',...SCOPES].includes(scope)||!['all','unpaid','partial','overdue','paid','void'].includes(status)||search.length>100)bad('Invalid filters.');
 const raw=url.searchParams.get('page')||'1';if(!/^\d{1,4}$/.test(raw)||Number(raw)<1)bad('Invalid page.');
 const page=Number(raw),rows=(await client.query('SELECT '+billColumns+' FROM wildones_finance_balances WHERE cycle_id=$1 AND ($2=\'all\' OR scope=$2) AND ($3=\'all\' OR status=$3) AND ($4=\'\' OR strpos(lower(vendor||\' \'||invoice_ref||\' \'||description),lower($4))>0) ORDER BY bill_date DESC,bill_id LIMIT 51 OFFSET $5',[CYCLE_ID,scope,status,search,(page-1)*50])).rows;
 return {...await readSummary(client),bills:rows.slice(0,50).map(formatBill),page,hasNext:rows.length>50};
}
export async function readBill(client,id){
 const r=(await client.query('SELECT '+billColumns+' FROM wildones_finance_balances WHERE cycle_id=$1 AND bill_id=$2',[CYCLE_ID,uuid(id)])).rows[0];if(!r)bad('Bill not found.',404);
 const entries=(await client.query('SELECT entry_id,kind,amount_cents,effective_date::text,method,reference,reason,reverses_id,recorded_at FROM wildones_finance_entries WHERE bill_id=$1 ORDER BY recorded_at,entry_id',[id])).rows;
 const docs=(await client.query('SELECT document_id,kind,filename,media_type,sha256,octet_length(contents) AS size_bytes,recorded_at FROM wildones_finance_documents WHERE bill_id=$1 ORDER BY recorded_at,document_id',[id])).rows;
 return {bill:formatBill(r),entries:entries.map(x=>({entryId:x.entry_id,kind:x.kind,amountCents:toInt(x.amount_cents),effectiveDate:x.effective_date,method:x.method,reference:x.reference,reason:x.reason,reversesId:x.reverses_id,recordedAt:x.recorded_at})),documents:docs.map(x=>({documentId:x.document_id,kind:x.kind,filename:x.filename,mediaType:x.media_type,sha256:x.sha256,sizeBytes:toInt(x.size_bytes),recordedAt:x.recorded_at}))};
}
export async function readDocument(client,id){
 const r=(await client.query('SELECT d.filename,d.media_type,d.sha256,d.contents FROM wildones_finance_documents d JOIN wildones_finance_bills b USING(bill_id) WHERE b.cycle_id=$1 AND d.document_id=$2',[CYCLE_ID,uuid(id)])).rows[0];if(!r)bad('Document not found.',404);
 const bytes=Buffer.isBuffer(r.contents)?r.contents:typeof r.contents==='string'&&r.contents.startsWith('\\x')?Buffer.from(r.contents.slice(2),'hex'):Buffer.from(r.contents);
 if(!/^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,119}$/.test(r.filename)||!bytes.length||bytes.length>LIMIT||sha(bytes)!==r.sha256)bad('Document integrity check failed.',503);
 return {...r,contents:bytes};
}
