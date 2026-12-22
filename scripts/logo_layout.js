// Browser-side geometry audit of registered logo artwork. The alpha mask is
// measured from decoded pixels, not from transparent image-canvas edges.
async ({paths, headerOnly = false}) => {
  const tolerance = 1.5; // CSS px; accommodates subpixel layout and antialiasing.
  const findings = [], logos = [], excluded = [];
  const source = img => {
    try { return new URL(img.currentSrc || img.src, location.href).pathname; }
    catch { return ""; }
  };
  const registered = img => paths.includes(source(img));
  const masthead = img => !!img.closest(".topbar");
  const describe = el => el.id ? "#" + el.id : el.tagName.toLowerCase() +
    [...el.classList].slice(0, 3).map(c => "." + c).join("");
  const layoutVisible = el => {
    if (!el.getClientRects().length) return false;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || s.visibility === "collapse") return false;
    }
    return true;
  };
  const rect = (left, top, right, bottom) => ({left,top,right,bottom});
  const contains = (outer, inner, x = true, y = true) =>
    (!x || inner.left >= outer.left - tolerance && inner.right <= outer.right + tolerance) &&
    (!y || inner.top >= outer.top - tolerance && inner.bottom <= outer.bottom + tolerance);
  const px = s => parseFloat(s) || 0;
  // Padding and border boxes expressed in transformed CSS coordinates.
  function boxes(el) {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const bx = px(s.borderLeftWidth), br = px(s.borderRightWidth);
    const by = px(s.borderTopWidth), bb = px(s.borderBottomWidth);
    const pl = px(s.paddingLeft), pr = px(s.paddingRight);
    const pt = px(s.paddingTop), pb = px(s.paddingBottom);
    let w = px(s.width), h = px(s.height);
    if (s.boxSizing !== "border-box") { w += bx + br + pl + pr; h += by + bb + pt + pb; }
    // Computed dimensions on inline/flex/scroll containers can be 'auto'.
    if (!w) w = el.offsetWidth;
    if (!h) h = el.offsetHeight;
    const sx = r.width / w, sy = r.height / h;
    const padding = rect(r.left + bx*sx, r.top + by*sy, r.right - br*sx, r.bottom - bb*sy);
    const content = rect(padding.left + pl*sx, padding.top + pt*sy, padding.right - pr*sx, padding.bottom - pb*sy);
    return {padding, content, sx, sy, w, h};
  }
  function axisPosition(value, free) {
    if (value.endsWith("%")) return parseFloat(value) * free / 100;
    if (value.endsWith("px")) return parseFloat(value);
    throw Error("Unsupported object-position: " + value);
  }
  const masks = new Map();
  async function artwork(img) {
    const key = img.currentSrc || img.src;
    if (masks.has(key)) return masks.get(key);
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!(w > 0 && h > 0 && w*h <= 4000000)) throw Error("Missing or oversized decoded artwork");
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    ctx.drawImage(img, 0, 0);
    const alpha = ctx.getImageData(0, 0, w, h).data;
    let left=w, top=h, right=-1, bottom=-1;
    // Extreme visible coordinates per row are sufficient for rectangular and
    // convex rounded-rectangle clipping, without mistaking clear corners for ink.
    const edges = [];
    for (let y=0; y<h; y++) {
      let first=w, last=-1;
      for (let x=0; x<w; x++) if (alpha[(y*w+x)*4+3] > 24) {
        first=Math.min(first,x); last=x;
      }
      if (last>=0) {
        left=Math.min(left,first); right=Math.max(right,last+1);
        top=Math.min(top,y); bottom=y+1;
        edges.push([first+.5,y+.5], [last+.5,y+.5]);
      }
    }
    if (right < 0) throw Error("Artwork contains no visible pixels");
    const result = {w,h,left,top,right,bottom,edges}; masks.set(key,result); return result;
  }
  function roundedClip(el, b, points) {
    const s = getComputedStyle(el), r = b.padding;
    const width=r.right-r.left, height=r.bottom-r.top;
    const radius = value => {
      const [a,c=a] = value.split(/\s+/);
      return [a.endsWith("%")?px(a)*width/100:px(a)*b.sx,
              c.endsWith("%")?px(c)*height/100:px(c)*b.sy];
    };
    const [tl,tr,br,bl] = ["borderTopLeftRadius","borderTopRightRadius","borderBottomRightRadius","borderBottomLeftRadius"].map(k=>radius(s[k]));
    // CSS scales all radii together when the corner sums exceed the box.
    const factor=Math.min(1,width/(tl[0]+tr[0]||1),width/(bl[0]+br[0]||1),
      height/(tl[1]+bl[1]||1),height/(tr[1]+br[1]||1));
    return points.some(([x,y]) => [[tl,r.left,r.top,1,1],[tr,r.right,r.top,-1,1],
      [br,r.right,r.bottom,-1,-1],[bl,r.left,r.bottom,1,-1]].some(([rr,cx,cy,dx,dy])=>{
        const rx=Math.max(0,rr[0]*factor-tolerance), ry=Math.max(0,rr[1]*factor-tolerance);
        if (!rx || !ry) return false;
        const xx=(x-cx)*dx, yy=(y-cy)*dy;
        return xx>=0 && yy>=0 && xx<rx && yy<ry && ((xx-rx)/rx)**2+((yy-ry)/ry)**2>1;
      }));
  }
  const candidates = [...document.images].filter(img => registered(img) && (!headerOnly || masthead(img)));
  for (const img of candidates) {
    if (!layoutVisible(img)) { excluded.push({selector:describe(img),asset:source(img),reason:"not in visible layout"}); continue; }
    // Decorative watermark is deliberately oversized and not a brand lockup.
    if (img.matches(".v2-passport-mark[aria-hidden='true']")) {
      excluded.push({selector:describe(img),asset:source(img),reason:"decorative watermark"}); continue;
    }
    img.loading = "eager";
    const row={selector:describe(img),asset:source(img),masthead:masthead(img)};
    const fail=(code,detail)=>findings.push({...row,code,detail});
    logos.push(row);
    try {
      const a=await artwork(img), s=getComputedStyle(img), b=boxes(img), c=b.content;
      if (![b.sx,b.sy].every(v=>Number.isFinite(v)&&v>0)) { fail("zero-size","Logo has no rendered area"); continue; }
      const w=(c.right-c.left)/b.sx, h=(c.bottom-c.top)/b.sy;
      if (w<=0 || h<=0) { fail("zero-size","Logo has no content box"); continue; }
      const fit=s.objectFit;
      const contain=Math.min(w/a.w,h/a.h);
      let kx=w/a.w, ky=h/a.h;
      if (fit==="contain" || fit==="cover" || fit==="scale-down" || fit==="none") {
        kx=ky=fit==="cover"?Math.max(kx,ky):fit==="none"?1:fit==="scale-down"?Math.min(1,contain):contain;
      }
      const pos=s.objectPosition.split(/\s+/);
      if (pos.length!==2) throw Error("Unsupported object-position: "+s.objectPosition);
      const ox=c.left+b.sx*axisPosition(pos[0],w-a.w*kx);
      const oy=c.top+b.sy*axisPosition(pos[1],h-a.h*ky);
      const xScale=kx*b.sx,yScale=ky*b.sy;
      const ink=rect(ox+a.left*xScale,oy+a.top*yScale,ox+a.right*xScale,oy+a.bottom*yScale);
      row.artwork=ink; row.content=c; row.objectFit=fit;
      if (Math.abs(xScale/yScale-1)>0.025) fail("distortion","Rendered artwork aspect ratio differs from intrinsic ratio");
      if (!contains(c,ink)) fail("object-crop","Artwork extends beyond image content box");
      const points=a.edges.map(([x,y])=>[ox+x*xScale,oy+y*yScale]);
      for (let e=img;e;e=e.parentElement) {
        const style=getComputedStyle(e);
        if(row.masthead && Number(style.opacity)===0) fail("invisible-emblem",describe(e)+" makes masthead artwork fully transparent");
        if (style.transform!=="none") {
          const m=new DOMMatrixReadOnly(style.transform);
          if ([m.m12,m.m13,m.m14,m.m21,m.m23,m.m24,m.m31,m.m32,m.m34].some(v=>Math.abs(v)>.001) ||
              Math.abs(m.m44-1)>.001 || m.a<=0 || m.d<=0)
            fail("unverified-transform",describe(e)+" has non-axis-aligned transform");
        }
        if ((style.perspective && style.perspective!=="none") || (style.clipPath && style.clipPath!=="none") || (style.maskImage && style.maskImage!=="none") ||
            (style.webkitMaskImage && style.webkitMaskImage!=="none"))
          fail("unverified-mask",describe(e)+" clips or masks artwork");
        if(e===document.documentElement || e===document.body) continue;
        const box=boxes(e);
        if (e!==img) {
          const x=style.overflowX!=="visible", y=style.overflowY!=="visible";
          if ((x||y) && !contains(box.padding,ink,x,y))
            fail("ancestor-crop",describe(e)+" overflow "+style.overflowX+"/"+style.overflowY);
          if (x&&y && roundedClip(e,box,points)) fail("rounded-crop",describe(e)+" rounded overflow boundary");
        } else if (roundedClip(e,box,points)) fail("rounded-crop",describe(e)+" rounded image boundary");
      }
      // Normal vertical page scrolling is not clipping. Horizontal overflow is
      // never acceptable for a primary logo, and a masthead must fit its header.
      const vw=document.documentElement.clientWidth;
      if (!contains(rect(0,0,vw,innerHeight),ink,true,row.masthead))
        fail("viewport-crop","Artwork extends beyond viewport");
      if (row.masthead && !contains(img.closest(".topbar").getBoundingClientRect(),ink))
        fail("masthead-crop","Artwork extends beyond masthead");
    } catch(error) { fail("scan-error",String(error)); }
  }
  // branding.js promises an emblem in every visible masthead. Detect a deleted
  // image or a wrong/unregistered URL rather than passing a scan with no logos.
  if(document.querySelector('script[src$="/branding.js"]')) {
    const slots=headerOnly?".topbar .brand":".topbar .brand,.footer-brand,.web-lockup";
    for(const brand of document.querySelectorAll(slots)) if(layoutVisible(brand)) {
      if(![...brand.querySelectorAll("img")].some(img=>registered(img)&&layoutVisible(img)))
        findings.push({selector:describe(brand),code:"missing-emblem",detail:"Visible brand slot has no registered image"});
    }
  }
  return {scanned:logos.length,logos,excluded,findings,viewport:{width:document.documentElement.clientWidth,height:innerHeight}};
}
