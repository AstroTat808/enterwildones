import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(name,c,next){
 if(name==='@netlify/blobs')return {shortCircuit:true,url:'data:text/javascript,export const getStore=()=>{},getDeployStore=getStore'};
 return next(name,c);
}});
const {uniqueContact,metrics,eventId,eligible}=await import('../netlify/functions/_passport-cohort.mjs');
const user={userId:'u',email:'a@example.com',phone:'8085559999'};
const activation={at:'2026-12-01'},row={marketingOptIn:true};
const ticket={userId:'u',eventId,status:'paid',paymentId:'cs_live_test',paidAt:'2026-12-02'};
test('contact collisions',()=>{
 assert.ok(uniqueContact(user,[user]));
 for(const other of [{email:' A@example.com '},{phone:'+1 808-555-9999'}])assert.ok(!uniqueContact(user,[user,other]));
});
test('no permission, no login, prior admission or later opt-out exclude a send',()=>{
 assert.ok(eligible(row,user,activation,[],[]));
 assert.ok(!eligible({},user,activation,[],[]));
 assert.ok(!eligible(row,user,null,[],[]));
 assert.ok(!eligible(row,user,activation,[ticket],[]));
 assert.ok(!eligible(row,user,activation,[],[{...user,marketingOptIn:false}]));
});
test('unique conversions require live payment after login',()=>{
 const base={id:'u',activation,delivery:{providerId:'p',status:'accepted'},tickets:[ticket,ticket]};
 assert.equal(metrics([]).conversionRate,null);
 assert.equal(metrics([base]).deliveryRate,0);
 assert.equal(metrics([base]).conversionRate,100);
 for(const change of [{ticketSource:'comp'},{paymentId:'cs_test_x'},{status:'refunded'},{paidAt:'2026-11-01'},{userId:'v'}])
 assert.equal(metrics([{...base,tickets:[{...ticket,...change}]}]).converted,0);
});

test('historical recovery must match the original ID and both pilot steps',async()=>{
 const {identityApproval,pilotReady}=await import('../netlify/functions/_passport-cohort.mjs');
 const {sha256}=await import('../netlify/functions/_stores.mjs');
 const id='usr_'+sha256(user.email).slice(0,32);
 const row={...user,userId:id,fullName:'Sample Guest'};
 assert.ok(identityApproval(row));
 assert.equal(identityApproval({...row,userId:'other'}),null);
 assert.notEqual(identityApproval({...row,phone:'8085550123'}),identityApproval(row));
 const p={id,at:'2026-01-01'},l={id,at:'2026-01-02'},v={id,at:'2026-01-03'};
 assert.ok(pilotReady(p,l,v));
 assert.ok(!pilotReady(p,l,null));
 assert.ok(!pilotReady(p,v,l));
 assert.ok(!pilotReady(p,l,{...v,id:'unknown'}));
});
