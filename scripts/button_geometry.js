() => {
  const selector = 'button, input[type="submit"], input[type="button"], input[type="reset"], [role="button"], summary, a.button, a.btn, a.cta, a[class*="cta-"], a[class*="-cta"], .actions > a';
  const nodes = [...document.querySelectorAll(selector)];
  const visible = e => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    if (!r.width || !r.height || s.visibility !== 'visible' || e.closest('[hidden],[inert]')) return false;
    for (let p=e; p; p=p.parentElement) if (getComputedStyle(p).opacity === '0') return false;
    return true;
  };
  const findings = [], controls = [];
  const rounded = n => Math.round(n * 10) / 10;
  const escaped = (r,b) => r.left < b.left-2 || r.right > b.right+2 || r.top < b.top-2 || r.bottom > b.bottom+2;
  const identity = (e,i) => e.id ? '#'+CSS.escape(e.id) : e.tagName.toLowerCase()+'['+i+']'+Array.from(e.classList).slice(0,3).map(c=>'.'+CSS.escape(c)).join('');
  for (const [i,e] of nodes.entries()) {
    if (!visible(e)) continue;
    const b=e.getBoundingClientRect(), s=getComputedStyle(e);
    const label=(e.getAttribute('aria-label') || e.innerText || e.value || e.title || '').trim().replace(/\s+/g,' ').slice(0,120);
    const ref={selector:identity(e,i),label,width:rounded(b.width),height:rounded(b.height),disabled:e.matches(':disabled,[aria-disabled="true"]')};
    let lines=[], clipped=false;
    const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n=walker.currentNode, parent=n.parentElement;
      if (!n.textContent.trim() || !parent || !visible(parent) || parent.closest('.sr-only,.visually-hidden,[aria-hidden="true"]')) continue;
      const range=document.createRange();range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if(r.width<1 || r.height<1) continue;
        if(escaped(r,b)) clipped=true;
        const center=(r.top+r.bottom)/2;
        if (!lines.some(y=>Math.abs(y-center)<Math.max(3,r.height*.45))) lines.push(center);
      }
    }
    ref.lines=lines.length;
    const add=(code,severity)=>findings.push({...ref,code,severity});
    if (b.width<24 || b.height<24) add('target-under-24px','high');
    else if(b.width<44 || b.height<44) add('target-under-44px','review');
    if (lines.length>=3) add('label-three-or-more-lines','high');
    else if(lines.length===2) add('label-two-lines','review');
    if (clipped || e.scrollWidth>e.clientWidth+2 || e.scrollHeight>e.clientHeight+2) add('label-or-content-overflow','high');
    // Scrollable tables and carousels may intentionally extend outside a viewport.
    let scrollable=false;
    for(let p=e.parentElement;p;p=p.parentElement) if(/auto|scroll/.test(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth+2){scrollable=true;break;}
    if (!scrollable && (b.left<-2 || b.right>document.documentElement.clientWidth+2)) add('outside-viewport','high');
    controls.push({e,b,ref});
  }
  for(let i=0;i<controls.length;i++) for(let j=i+1;j<controls.length;j++){
    const a=controls[i],b=controls[j];
    if(a.e.contains(b.e)||b.e.contains(a.e)) continue;
    // Report overlapping peer controls only; ignore fixed/sticky menu layers.
    if(a.e.parentElement!==b.e.parentElement) continue;
    if(Math.min(a.b.right,b.b.right)-Math.max(a.b.left,b.b.left)>3 &&
       Math.min(a.b.bottom,b.b.bottom)-Math.max(a.b.top,b.b.top)>3)
      findings.push({...a.ref,code:'overlapping-peer-controls',severity:'high',peer:b.ref.selector});
  }
  return {scanned:controls.length,findings};
}