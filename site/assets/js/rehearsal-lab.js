/* Deliberately intercept only the real scanner's transport on this lab page.
 * The server CSP separately disables ALL network connections. */
(() => {
  'use strict';
  const by = id => document.getElementById(id);
  const fixture = document.body.dataset.fixture;
  const lab = globalThis.EwoRehearsalLab.create(fixture);
  const expected = 'EWOQA1-' + fixture;
  const render = () => {
    const s=lab.snapshot();
    by('state').textContent='Checkout: '+s.payment+' · synthetic admission: '+(s.payment==='paid'?'active':'none')+' · drink: '+(s.drink?'active':'none')+' · late stay: '+(s.late?'active':'none')+' · gate: '+(s.checkedIn?'used':'unused');
    by('qrPanel').hidden=!lab.ready();
    by('qrStatus').textContent=lab.ready()?'Synthetic QR unlocked':'Synthetic QR locked';
    by('log').textContent=JSON.stringify(lab.evidence(),null,2);
  };
  const run=action=>{action();render();};
  const clearScanner=()=>{by('token').value='';by('token').dispatchEvent(new Event('input'));};
  by('cancel').onclick=()=>run(()=>lab.checkout('cancelled'));
  by('decline').onclick=()=>run(()=>lab.checkout('failed'));
  by('paid').onclick=()=>run(()=>lab.checkout('paid',by('withLate').checked));
  by('participant').onclick=()=>run(()=>lab.waiver('participant'));
  by('lateWaiver').onclick=()=>run(()=>lab.waiver('late'));
  by('reset').onclick=()=>{clearScanner();by('photoId').checked=false;by('networkFault').checked=false;run(()=>lab.reset());};
  by('copyToken').onclick=()=>{if(lab.ready()){by('token').value=expected;by('token').dispatchEvent(new Event('input'));by('token').focus();}};
  for(const kind of ['Drink','Late','Admission'])by('refund'+kind).onclick=()=>{clearScanner();run(()=>lab.refund(kind.toLowerCase()));};
  by('networkFault').onchange=()=>{clearScanner();run(()=>lab.record('network',by('networkFault').checked?'synthetic outage enabled':'synthetic outage disabled'));};
  by('exportEvidence').onclick=()=>{
    const href=URL.createObjectURL(new Blob([JSON.stringify(lab.evidence(),null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=href;a.download='aureva-synthetic-rehearsal-'+fixture+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  };
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  // No fallback to native fetch. Unknown routes, methods, actions, and
  // malformed requests throw without networking. Do not capture raw tokens.
  window.fetch=async (path,options={})=>{
    if(path!=='/api/check-in')throw Error('Network disabled in synthetic rehearsal');
    if(by('networkFault').checked || navigator.onLine===false || options.signal?.aborted){
      run(()=>lab.record('scanner-transport','unreachable; no synthetic scan'));
      throw Error('Synthetic connection unavailable');
    }
    if((options.method||'GET')==='GET')return json({ok:true,event:{name:'AUREVA SYNTHETIC REHEARSAL'}});
    if(options.method!=='POST')throw Error('Unsupported rehearsal transport');
    const input=JSON.parse(options.body||'{}');
    if(!['scan','late_stay'].includes(input.action))throw Error('Unsupported rehearsal action');
    const outcome=lab.scan(input.action,input.token,by('photoId').checked);render();
    return json(outcome.data,outcome.status);
  };
  window.addEventListener('offline',()=>run(()=>lab.record('device','offline; scanner must fail closed')));
  window.addEventListener('online',()=>run(()=>lab.record('device','online; retry manually')));
  render();
})();
