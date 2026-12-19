import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

function fixture(script) {
  const dom={},requests=[],node=(id)=>dom[id]??={
    value:'aureva-2026',textContent:'',innerHTML:'',
    replaceChildren(){this.innerHTML='';},addEventListener(k,cb){this[k]=cb;},
    classList:{add(){},remove(){}}
  };
  runInNewContext(readFileSync(new URL('../site/assets/js/'+script,import.meta.url),'utf8'),{
    document:{querySelector:s=>node(s.slice(1)),getElementById:node},
    location:{href:''},fetch:(url)=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),
    Intl,Date
  });
  return {dom,requests,node};
}
const response=data=>({ok:true,status:200,json:async()=>data});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('package report ignores a slow previous realm response and escapes guest-controlled fields',async()=>{
  const {dom,requests}=fixture('admin-packages.js');
  dom.event.value='nocturne-2027';const latest=dom.event.onchange();
  requests[1].resolve(response({event:{name:'NOCTURNE'},summary:{},entitlements:[{ticketId:'<svg onload=alert(1)>'}]}));
  await latest;
  assert.match(dom.rows.innerHTML,/&lt;svg/);
  assert.doesNotMatch(dom.rows.innerHTML,/<svg/);
  requests[0].resolve(response({event:{name:'AUREVA'},summary:{},entitlements:[]}));
  await flush();
  assert.match(dom.status.textContent,/NOCTURNE/);
});
test('package report failure clears prior records and provides a retry message',async()=>{
  const {dom,requests}=fixture('admin-packages.js');
  requests[0].reject(Error('offline'));await flush();
  assert.match(dom.status.textContent,/unavailable/);
  assert.equal(dom.rows.innerHTML,'');
});
test('overview catches network failures without an unhandled rejection',async()=>{
  const {dom,requests}=fixture('admin-overview.js');
  requests[0].reject(Error('offline'));await flush();
  assert.match(dom.status.textContent,/unavailable/);
});
test('email health ignores slow responses from another realm',async()=>{
  const {dom,requests}=fixture('admin-email.js');
  dom.emailEvent.value='nocturne-2027';const latest=dom.emailEvent.change();
  requests[1].resolve(response({summary:{},messages:[{kind:'new realm'}]}));await latest;
  requests[0].resolve(response({summary:{},messages:[{kind:'old realm'}]}));await flush();
  assert.match(dom.emailRows.innerHTML,/new realm/);
  assert.doesNotMatch(dom.emailRows.innerHTML,/old realm/);
});
