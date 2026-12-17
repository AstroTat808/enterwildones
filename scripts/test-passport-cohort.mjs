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
