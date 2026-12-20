/* No imports, persistence, credentials, network or production identifiers. */
(() => {
  'use strict';
  const validFixture = /^[a-f0-9]{32}$/;
  function create(fixture, clock = () => new Date().toISOString()) {
    if (!validFixture.test(fixture)) throw Error('Invalid synthetic fixture');
    const credential = 'EWOQA1-' + fixture;
    let state, events = [];
    const record = (action, outcome) => {
      events.push({at:clock(),action,outcome});
      if (events.length > 200) events.shift();
      return outcome;
    };
    const reset = () => { state={payment:'none',participant:false,lateWaiver:false,late:false,drink:false,checkedIn:false,lateScanned:false}; return record('reset','synthetic state cleared'); };
    reset();
    const ready = () => state.payment === 'paid' && state.participant && (!state.late || state.lateWaiver);
    const checkout = (outcome, late = false) => {
      if (!['cancelled','failed','paid'].includes(outcome) || state.payment === 'paid' || state.payment === 'refunded') return record('checkout','blocked: reset first');
      state={payment:outcome,participant:false,lateWaiver:false,late:outcome==='paid'&&late===true,drink:outcome==='paid',checkedIn:false,lateScanned:false};
      return record('checkout', outcome === 'paid' ? 'synthetic paid (no real payment)' : outcome+'; no synthetic admission');
    };
    const waiver = kind => {
      if (state.payment !== 'paid' || !['participant','late'].includes(kind) || (kind==='late'&&(!state.late||!state.participant))) return record('waiver','blocked: required preceding state missing');
      state[kind==='late'?'lateWaiver':'participant']=true;
      return record('waiver', kind+' synthetic acceptance');
    };
    const reject = (result,message,status=403) => ({status,data:{ok:false,result,message}});
    const scan = (mode, token, photoId = false) => {
      let response;
      if (token!==credential || !['scan','late_stay'].includes(mode)) response=reject('invalid','Not this synthetic fixture.');
      else if (!ready()) response=reject('waiver_required','Synthetic order or waiver missing.');
      else if (mode==='late_stay'&&(!state.late||!state.checkedIn||photoId!==true)) response=reject('late_stay_blocked','Synthetic entitlement, admission scan or simulated photo-ID check missing.');
      else if (mode==='scan'&&state.checkedIn || mode==='late_stay'&&state.lateScanned) response=reject('already_used','Duplicate synthetic scan.',409);
      else {
        if(mode==='scan')state.checkedIn=true;else state.lateScanned=true;
        response={status:200,data:{ok:true,result:mode==='scan'?'valid':'late_stay_valid',ticketId:'REHEARSAL-ONLY-'+fixture,guestName:'TRAINING FIXTURE — NOT AN ADMISSION',...(mode==='scan'?{checkedInAt:clock()}:{})}};
      }
      record('scan:'+mode,response.data.result);
      return response;
    };
    const refund = kind => {
      if(state.payment!=='paid'||state.checkedIn||!['drink','late','admission'].includes(kind)||(kind!=='admission'&&!state[kind]))return record('refund:'+kind,'blocked: not eligible');
      if(kind==='admission'){state.payment='refunded';state.drink=false;state.late=false;}
      else state[kind]=false;
      return record('refund:'+kind,'synthetic refund; no provider transaction');
    };
    return Object.freeze({checkout,waiver,scan,refund,reset,ready,record,snapshot:()=>({...state}),evidence:()=>({schema:1,synthetic:true,notCertification:true,fixture,disclaimer:'Local synthetic evidence only; no real payment, admission, signature or provider settlement.',state:{...state},events:events.map(v=>({...v}))})});
  }
  globalThis.EwoRehearsalLab = Object.freeze({create});
})();
