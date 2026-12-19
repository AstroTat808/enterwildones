import {PUBLIC_LOGOS,WALLET_LOGOS,inspectPng,opaqueBounds} from './logo-integrity.js';
(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const rows = [...document.querySelectorAll('[data-health-row]')];
  const live = rows.filter(row => row.hasAttribute('data-health-path'));
  const apiPaths = new Set(['/api/admin/auth','/api/admin/applications?eventId=aureva-2026','/api/admin/overview','/api/admin/operations?eventId=aureva-2026','/api/admin/package-report?eventId=aureva-2026','/api/admin/email-health?eventId=aureva-2026','/api/admin/readiness?eventId=aureva-2026']);
  let running = false, releasePending = false;
  const state = row => row.querySelector('.health-state').dataset.state;
  function updateRow(row, value, message) {
    const badge = row.querySelector('.health-state');
    badge.dataset.state = value;
    badge.textContent = {reachable:'Reachable',failed:'Issue detected',unverified:'Not checked',pending:'Checking'}[value] || 'Unverified';
    row.querySelector('[data-health-detail]').textContent = message;
    updateTotals();
    filter();
  }
  function updateTotals() {
    get('health-ok').textContent = rows.filter(row => state(row) === 'reachable').length;
    get('health-failed').textContent = rows.filter(row => state(row) === 'failed').length;
    get('health-pending').textContent = rows.filter(row => !['reachable','failed'].includes(state(row))).length;
    get('health-retry').disabled = running || !live.some(row=>state(row)==='failed');
  }
  function filter() {
    const query = get('health-filter').value.trim().toLowerCase(), view = get('health-view').value;
    for (const row of rows) {
      row.hidden = !row.textContent.toLowerCase().includes(query) ||
        (view==='failed'&&state(row)!=='failed') || (view==='unverified'&&['reachable','failed'].includes(state(row)));
    }
  }
  const logosByPath=new Map(PUBLIC_LOGOS.map(logo=>[logo.path,logo]));
  async function probeLogo(row){
    const path=row.dataset.healthPath,asset=logosByPath.get(path);
    if(!asset)return updateRow(row,'failed','Logo is not in the approved brand inventory.');
    updateRow(row,'pending','Decoding logo and checking safe margins…');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    let objectUrl;
    try{
      const response=await fetch(path,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      if(!response.ok)throw Error('HTTP '+response.status+' loading artwork.');
      const expectedType=path.endsWith('.png')?'image/png':path.endsWith('.webp')?'image/webp':'image/svg+xml';
      if((response.headers.get('content-type')||'').split(';')[0]!==expectedType)throw Error('Unexpected image media type.');
      const blob=await response.blob();if(blob.size>2_000_000||blob.size===0)throw Error('Invalid artwork size.');
      if(path.endsWith('.png'))inspectPng(new Uint8Array(await blob.arrayBuffer()),asset);
      objectUrl=URL.createObjectURL(blob);
      const img=new Image();img.src=objectUrl;
      await Promise.race([img.decode(),new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('Logo decode timed out.')),{once:true}))]);
      if(img.naturalWidth!==asset.width||img.naturalHeight!==asset.height)throw Error('Unexpected native dimensions: '+img.naturalWidth+' × '+img.naturalHeight+'.');
      const canvas=document.createElement('canvas');canvas.width=asset.width;canvas.height=asset.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
      const inset=opaqueBounds(ctx.getImageData(0,0,asset.width,asset.height).data,asset.width,asset.height);
      if(Math.min(...Object.values(inset))<asset.padding)throw Error('Clipped or insufficient transparent edge clearance: '+Object.values(inset).join('/')+' px (left/top/right/bottom).');
      updateRow(row,'reachable',asset.width+' × '+asset.height+' · decoded'+(asset.padding?' · clear artwork edges':' · full-bleed design allowed')+'.');
    }catch(error){updateRow(row,'failed',error.name==='AbortError'?'Logo check timed out.':error.message||'Artwork could not decode.');}
    finally{clearTimeout(timer);if(objectUrl)URL.revokeObjectURL(objectUrl);}
  }
  async function probeWallet(row){
    updateRow(row,'pending','Validating included Wallet PNGs…');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try{
      const r=await fetch('/admin/interface-health?format=wallet-logos',{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!r.ok)throw Error('Wallet asset scan unavailable (HTTP '+r.status+').');
      const d=await r.json();
      if(!Array.isArray(d.assets)||d.assets.length!==WALLET_LOGOS.length||WALLET_LOGOS.some(asset=>d.assets.filter(x=>x.name===asset.name).length!==1))throw Error('Incomplete Wallet asset evidence.');
      const failed=d.assets.filter(x=>x.state!=='passed');
      if(failed.length)updateRow(row,'failed',failed.map(x=>x.name+': '+x.detail).join(' · '));
      else updateRow(row,'reachable',d.assets.length+' packaged PNGs verified: dimensions, checksums and image data.');
    }catch(error){updateRow(row,'failed',error.message||'Wallet scan unavailable.');}
    finally{clearTimeout(timer);}
  }
  async function probe(row) {
    if(row.dataset.kind==='logo')return probeLogo(row);
    if(row.dataset.kind==='wallet-logo')return probeWallet(row);
    const path = row.dataset.healthPath, api=row.dataset.kind==='api';
    const allowedPage=/^\/admin(?:\/[a-z0-9-]+)?$/.test(path)||path==='/bar'||path==='/check-in';
    if (api ? !apiPaths.has(path) : !allowedPage) return updateRow(row,'failed','Destination is not in the approved GET inventory.');
    updateRow(row,'pending','Requesting read-only endpoint…');
    const controller = new AbortController(), timer=setTimeout(()=>controller.abort(),12000);
    const start = performance.now();
    try {
      const response = await fetch(path,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'manual',signal:controller.signal});
      const type = response.headers.get('content-type') || '';
      // Do not parse participant, ticket, or transaction records.
      if (response.body) { try { await response.body.cancel(); } catch {} }
      const duration = Math.round(performance.now()-start);
      if(response.status===401||response.status===403) return updateRow(row,'failed','HTTP '+response.status+' · sign-in or access denied.');
      if(!response.ok)return updateRow(row,'failed',response.status?'HTTP '+response.status+' · '+duration+' ms':'Unexpected redirect.');
      if(api ? !type.includes('application/json') : !type.includes('text/html'))
        return updateRow(row,'failed','Unexpected response type; expected '+(api?'JSON':'HTML')+'.');
      updateRow(row,'reachable','HTTP '+response.status+' · '+duration+' ms · '+(api?'JSON endpoint':'HTML page')+' reachable.');
    } catch (error) {
      updateRow(row,'failed',error.name==='AbortError'?'Timed out after 12 seconds.':'Network request could not complete.');
    } finally { clearTimeout(timer); }
  }
  async function run(targets) {
    if(running||!targets.length)return;
    running=true;
    get('health-run').disabled=true;get('health-retry').disabled=true;
    const progress=get('health-progress'),status=get('health-status');
    progress.max=targets.length;progress.value=0;
    let index=0,complete=0;
    status.textContent='Scanning '+targets.length+' read-only destinations…';
    try {
      await Promise.all(Array.from({length:Math.min(4,targets.length)},async()=>{
        while(index<targets.length){
          const row=targets[index++];await probe(row);
          progress.value=++complete;status.textContent=complete+' / '+targets.length+' checks complete.';
        }
      }));
      status.textContent='Scan complete · '+targets.filter(row=>state(row)==='failed').length+' issues · '+new Date().toLocaleString();
    } finally { running=false;get('health-run').disabled=false;updateTotals(); }
  }
  async function release() {
    if(releasePending)return;
    releasePending=true;
    const button=get('health-refresh-release'), status=get('health-release-status'), job=get('health-job'), list=get('health-findings');
    button.disabled=true;job.hidden=true;job.removeAttribute('href');list.replaceChildren();
    get('health-browser').textContent='Checking';
    status.textContent='Reading exact-build GitHub evidence…';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try {
      const response=await fetch('/admin/interface-health?format=release',{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error('Release verification unavailable.');
      const data=await response.json();
      const label={passed:'Passed',failed:'Failed',pending:'Pending',unverified:'Unverified'}[data.state]||'Unverified';
      get('health-sha').textContent=data.sha||'Unverified';
      get('health-browser').textContent=label;
      status.textContent=data.reason||'Release evidence unavailable.';
      if(typeof data.url==='string'&&/^https:\/\/github\.com\/AstroTat808\/enterwildones\/actions\/runs\/[0-9]+\/job\/[0-9]+$/.test(data.url)){
        job.href=data.url;job.hidden=false;
      }
      for(const finding of (Array.isArray(data.findings)?data.findings:[])){
        const item=document.createElement('li');item.textContent=String(finding);list.append(item);
      }
      if(data.state==='failed'&&!list.children.length){
        const item=document.createElement('li');item.textContent='Open the exact-build job for the failure details and screenshot artifact.';list.append(item);
      }
    } catch {get('health-browser').textContent='Unverified';status.textContent='Certification unavailable. Refresh to retry; no pass is assumed.';}
    finally {clearTimeout(timer);releasePending=false;button.disabled=false;}
  }
  async function dailyLogoEvidence(){
    const button=get('health-refresh-logo'), status=get('health-logo-status'), timestamp=get('health-logo-time'), link=get('health-logo-job'),list=get('health-logo-findings');
    if(button.disabled)return;
    button.disabled=true;status.textContent='Checking latest exact-production logo scan…';timestamp.textContent='';link.hidden=true;link.removeAttribute('href');list.replaceChildren();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try{
      const response=await fetch('/admin/interface-health?format=logo-release',{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error('Logo evidence unavailable');
      const data=await response.json();
      const badge={passed:'Passed',failed:'Failed',stale:'Stale',pending:'Pending',unverified:'Unverified'}[data.state]||'Unverified';
      status.textContent=badge+' · '+(data.reason||'No scan evidence.');
      if(data.checkedAt&&Number.isFinite(Date.parse(data.checkedAt)))timestamp.textContent='Last checked: '+new Date(data.checkedAt).toLocaleString('en-US',{timeZone:'Pacific/Honolulu',timeZoneName:'short'})+' · '+({push:'Deployment scan',schedule:'Daily scheduled scan',workflow_dispatch:'Manual scan'}[data.event]||'Production scan');
      if(typeof data.url==='string'&&/^https:\/\/github\.com\/AstroTat808\/enterwildones\/actions\/runs\/[0-9]+\/job\/[0-9]+$/.test(data.url)){link.href=data.url;link.hidden=false;}
      for(const finding of Array.isArray(data.findings)?data.findings:[]){const item=document.createElement('li');item.textContent=String(finding);list.append(item);}
    }catch{status.textContent='Unverified · Latest logo integrity evidence unavailable.';}
    finally{clearTimeout(timer);button.disabled=false;}
  }
  get('health-refresh-logo').addEventListener('click',dailyLogoEvidence);
  get('health-run').addEventListener('click',()=>run(live));
  get('health-retry').addEventListener('click',()=>run(live.filter(row=>state(row)==='failed')));
  get('health-filter').addEventListener('input',filter);
  get('health-view').addEventListener('change',filter);
  get('health-refresh-release').addEventListener('click',release);
  updateTotals();
  release();
  dailyLogoEvidence();
})();
