import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHash} from 'node:crypto';
let calls=[],mode='normal',savedRequest=null;
const billId='00000000-0000-4000-8000-000000000001',requestId='00000000-0000-4000-8000-000000000002',docId='00000000-0000-4000-8000-000000000003',pdf=Buffer.from('%PDF-1.4\nfixture\n%%EOF');
globalThis.__financeClient={async query(sql,args=[]){
 calls.push({sql,args});
 if(sql.startsWith('BEGIN')||sql==='COMMIT'||sql==='ROLLBACK'||sql.startsWith('SELECT pg_advisory'))return {rows:[]};
 if(mode==='missing'){const e=Error('missing');e.code='42P01';throw e;}
 if(sql.startsWith('SELECT action,payload_sha256'))return {rows:savedRequest?[savedRequest]:[]};
 if(sql.startsWith('INSERT INTO wildones_finance_requests')){savedRequest={action:args[1],payload_sha256:args[2],result:JSON.parse(args[3])};return {rows:[]};}
 if(sql.startsWith('INSERT INTO wildones_finance_bills'))return {rows:[]};
 if(sql.startsWith('SELECT scope,COUNT'))return {rows:[{scope:'aureva-2026',bill_count:1,overdue_count:0,incurred_cents:'10000',paid_cents:'2500',outstanding_cents:'7500',fee_cents:'0'}]};
 if(sql.startsWith('SELECT d.filename'))return {rows:[{filename:'invoice.pdf',media_type:'application/pdf',sha256:mode==='corrupt'?'0'.repeat(64):createHash('sha256').update(pdf).digest('hex'),contents:pdf}]};
 throw Error('Unexpected SQL '+sql);
},release(){}};
registerHooks({resolve(name,context,next){if(name==='@neondatabase/serverless')return{url:'data:text/javascript,'+encodeURIComponent('export class Pool{async connect(){return globalThis.__financeClient}async end(){}}'),shortCircuit:true};return next(name,context);}});
process.env.DATABASE_URL='postgresql://qa.invalid/ledger';process.env.WILDONES_ADMIN_SESSION_SECRET='synthetic-accounting-session-secret';
const {normalize,amount,validateDocument,boundedBody}=await import('../netlify/functions/_cycle-accounting.mjs');
const {createAdminSession}=await import('../netlify/functions/_admin-auth.mjs');
globalThis.Netlify={context:{deploy:{context:'production'}}};
globalThis.fetch=async()=>{throw Error('Unexpected provider access');};
const {default:locked,handleLedger}=await import('../netlify/functions/admin-accounting.mjs');
const handler=req=>handleLedger(req,true);
const fields={action:'create_bill',requestId,scope:'aureva-2026',vendor:'QA Vendor',invoiceRef:'QA-100',category:'production',billDate:'2027-01-01',dueDate:'2027-01-20',description:'Synthetic bill',amount:'100.00'};
assert.equal(amount('12.34'),1234);for(const x of ['0','-1','1.001','NaN','1e3',2,'1000000.01'])assert.throws(()=>amount(x));
assert.throws(()=>normalize({...fields,scope:'nocturne-2026'}));assert.throws(()=>normalize({...fields,billDate:'2027-02-29'}));assert.throws(()=>normalize({...fields,dueDate:'2026-12-31'}));
assert.equal(normalize(fields).fields.amountCents,10000);assert.equal(normalize(fields).digest,normalize({...fields,vendor:' QA Vendor '}).digest);
const attach={kind:'invoice',filename:'invoice.pdf',mediaType:'application/pdf',base64:pdf.toString('base64')};
assert.equal(validateDocument(attach).bytes.length,pdf.length);
assert.throws(()=>validateDocument({...attach,filename:'../invoice.pdf'}));assert.throws(()=>validateDocument({...attach,mediaType:'image/png'}));assert.throws(()=>validateDocument({...attach,base64:Buffer.alloc(1048577).toString('base64')}));assert.throws(()=>validateDocument({...attach,base64:'AAAA'}));
const url='https://enterwildones.com/api/admin/accounting',cookie='wildones_admin='+createAdminSession();
assert.equal((await locked(new Request(url))).status,401);
for(const method of ['GET','POST']){
 const response=await locked(new Request(url+'?commissioned=true',{method,headers:{cookie,origin:'https://enterwildones.com'}}),true);
 assert.equal(response.status,503);assert.equal((await response.json()).locked,true);
}
assert.equal((await handler(new Request('https://example.invalid/api/admin/accounting',{headers:{cookie}}))).status,403);
assert.equal(calls.length,0);
for(const suffix of ['?view=summary','?documentId='+docId,'?billId='+billId]){
 const denied=await locked(new Request(url+suffix,{headers:{cookie:'wildones_admin=invalid'}}));
 assert.equal(denied.status,401);assert.match(denied.headers.get('cache-control'),/no-store/);
 const blocked=await locked(new Request(url+suffix,{headers:{cookie}}));
 assert.equal(blocked.status,503);assert.equal((await blocked.json()).locked,true);
}
globalThis.Netlify.context.deploy.context='deploy-preview';
for(const method of ['GET','POST'])assert.equal((await handler(new Request(url,{method,headers:{cookie}}))).status,403);
globalThis.Netlify.context.deploy.context='production';
assert.equal(calls.length,0);
const post=(body,origin='https://enterwildones.com')=>handler(new Request(url,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)}));
assert.equal((await handler(new Request(url))).status,401);assert.equal(calls.length,0);
assert.equal((await post(fields,'https://evil.invalid')).status,403);assert.equal(calls.length,0);
assert.equal((await post({...fields,amount:'0'})).status,400);assert.equal(calls.length,0);
const get=path=>handler(new Request(url+path,{headers:{cookie}}));
for(const query of ['?scope=nocturne-2026','?page=0','?status=unknown']){
 assert.equal((await get(query)).status,400);
 assert.equal(calls.at(-1).sql,'ROLLBACK');
}
let response=await post(fields);assert.equal(response.status,200);assert.equal((await response.json()).billId,requestId);
assert.ok(calls.some(c=>c.sql.startsWith('INSERT INTO wildones_finance_requests')));assert.equal(calls.at(-1).sql,'COMMIT');
response=await post(fields);assert.equal(response.status,200);assert.equal((await response.json()).replayed,true);assert.equal(calls.filter(c=>c.sql.startsWith('INSERT INTO wildones_finance_bills')).length,1);
assert.equal((await post({...fields,amount:'200.00'})).status,409);assert.equal(calls.at(-1).sql,'ROLLBACK');
response=await get('?view=summary');assert.equal(response.status,200);let s=await response.json();assert.equal(s.scopes.length,5);assert.equal(s.totals.incurredCents,10000);assert.equal(s.totals.outstandingCents,7500);assert.match(response.headers.get('cache-control'),/private/);
assert.ok(calls.some(c=>c.sql==='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'));
response=await get('?documentId='+docId);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/octet-stream');assert.match(response.headers.get('content-disposition'),/^attachment/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf);
mode='corrupt';assert.equal((await get('?documentId='+docId)).status,503);
mode='missing';assert.equal((await get('?view=summary')).status,503);
assert.equal((await handler(new Request(url,{method:'DELETE',headers:{cookie}}))).status,405);
await assert.rejects(boundedBody(new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:'x'.repeat(1500001)})),/too large/i);
console.log('PASS: Accounting input validation, authenticated same-origin mutation, atomic idempotent retry, duplicate request protection, read-only summary, attachment size/signature/hash and forced download, missing migration handling.');
