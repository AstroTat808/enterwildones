// Display-only VIP experience. Never requests a credential, calls an API, or
// changes admission, payments, attendance, waivers, Wallet or add-ons.
(() => {
  'use strict';
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;
  const realms = Object.freeze({
    light: ['aureva','REALM I · LIGHT'],
    balance: ['halora','REALM II · BALANCE'],
    fire: ['sunveil','REALM III · FIRE'],
    night: ['nocturne','REALM IV · NIGHT']
  });
  const node=(tag,cls='',text='')=>{
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text)e.textContent=text;
    return e;
  };
  const button=(text,cls='')=>{
    const e=node('button','button ghost '+cls,text);
    e.type='button';
    return e;
  };
  const dateText=(value,zone)=>{
    if(!value||!Number.isFinite(Date.parse(value)))return 'Date to be confirmed';
    try {
      return new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:zone||'Pacific/Honolulu'}).format(new Date(value))+(zone==='Pacific/Honolulu'||!zone?' HST':' ('+zone+')');
    } catch { return 'Date to be confirmed'; }
  };
  let active=null;
  function dismiss(restore=true){
    if(!active)return;
    const current=active;active=null;
    current.observer.disconnect();
    current.dialog.close();
    current.dialog.remove(); // clear all guest/preview fields, including the reverse
    if(restore&&current.source.isConnected)current.source.focus({preventScroll:true});
  }
  function open(source){
    const card=source.closest('article[data-pass-type="vip"][data-brand-realm]');
    if(!card||!Object.hasOwn(realms,card.dataset.brandRealm))return;
    const d=source.dataset,preview=d.vipPreview==='true';
    // Only the actual admin demo card may opt into sample mode. Wallet mockups
    // never receive this control; eligibility is derived by the existing renderers.
    if(preview!==(card.dataset.demoTicket==='true'))return;
    dismiss(false);
    const [slug,realmLabel]=realms[card.dataset.brandRealm];
    const dialog=node('dialog','vip-signature-dialog');
    dialog.setAttribute('aria-labelledby','vipSignatureTitle');
    dialog.setAttribute('aria-describedby','vipSignatureInstructions');
    const head=node('div','vip-signature-head');
    const heading=node('h2','','VIP Signature');heading.id='vipSignatureTitle';
    const close=button('Close','vip-signature-close');
    close.setAttribute('aria-label','Close VIP credential');
    head.append(heading,close);
    const instructions=node('p','vip-signature-instructions',preview?'Design preview only · Not valid for entry or redemption.':'Flip to view event details and benefits. Close to use your digital ticket.');
    instructions.id='vipSignatureInstructions';
    const stage=node('div','vip-signature-stage');
    const rotor=node('div','vip-signature-rotor');
    const front=node('section','vip-signature-face vip-signature-front');
    const back=node('section','vip-signature-face vip-signature-back');
    for(const face of [front,back]) {
      face.dataset.brandRealm=card.dataset.brandRealm;
      face.dataset.passType='vip';
    }
    const logo=node('img','vip-signature-art');
    logo.src='/assets/images/realms/'+slug+'-1200.webp';logo.alt='';logo.width=384;logo.height=384;
    front.append(node('p','vip-signature-realm',realmLabel),logo,node('h3','vip-signature-name',d.vipName||slug.toUpperCase()),
      node('p','vip-signature-tier',preview?'✦ VIP PASS · DEMO':'✦ VIP PASS'),node('p','vip-signature-guest',d.vipGuest||'Wild One'),node('span','vip-ticket-foil'));
    front.lastElementChild.setAttribute('aria-hidden','true');
    const details=node('dl','vip-signature-details');
    const add=(label,value)=>{const group=node('div');group.append(node('dt','',label),node('dd','',value));details.append(group);};
    add('Guest',d.vipGuest||'Wild One');
    add('Event starts',dateText(d.vipStart,d.vipTimezone));
    if(d.vipEnd)add('Event ends',dateText(d.vipEnd,d.vipTimezone));
    add('Location',d.vipVenue||'See your authorized ticket');
    add('Drink package',d.vipDrinks||'See your authorized ticket');
    add('Late Checkout',d.vipLate||'See your authorized ticket');
    back.append(node('p','vip-signature-realm',realmLabel),node('h3','vip-signature-name','Your VIP experience'),details,
      node('p','vip-signature-disclaimer',preview?'Sample benefits only. No actual eligibility or privileges are granted.':'Benefits shown from your verified credential. This panel is not an admission or redemption code.'));
    rotor.append(front,back);stage.append(rotor);
    const flip=button('Flip to event details','vip-signature-flip');
    flip.setAttribute('aria-pressed','false');
    const status=node('p','sr-only');status.setAttribute('aria-live','polite');
    const controls=node('div','vip-signature-controls');controls.append(flip,status);
    dialog.append(head,instructions,stage,controls);
    let flipped=false;
    function render(){
      rotor.classList.toggle('is-flipped',flipped);
      front.setAttribute('aria-hidden',String(flipped));front.inert=flipped;
      back.setAttribute('aria-hidden',String(!flipped));back.inert=!flipped;
      flip.textContent=flipped?'Flip to VIP front':'Flip to event details';
      flip.setAttribute('aria-pressed',String(flipped));
      status.textContent=flipped?'Event details and benefits displayed.':'VIP credential front displayed.';
    }
    render();
    flip.addEventListener('click',()=>{flipped=!flipped;render();});
    close.addEventListener('click',()=>dismiss());
    dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    dialog.addEventListener('close',()=>{if(active?.dialog===dialog)dismiss();});
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      front.addEventListener('pointermove',e=>{
        if(e.pointerType!=='mouse'&&e.pointerType!=='pen')return;
        const box=front.getBoundingClientRect();
        front.style.setProperty('--vip-foil-x',Math.max(0,Math.min(100,(e.clientX-box.left)/box.width*100))+'%');
        front.style.setProperty('--vip-foil-y',Math.max(0,Math.min(100,(e.clientY-box.top)/box.height*100))+'%');
      },{passive:true});
      front.addEventListener('pointerleave',()=>{front.style.removeProperty('--vip-foil-x');front.style.removeProperty('--vip-foil-y');});
    }
    const observer=new MutationObserver(()=>{if(!source.isConnected||source.closest('[hidden]'))dismiss(false);});
    document.body.append(dialog);
    active={dialog,source,observer};
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    try{dialog.showModal();close.focus({preventScroll:true});}catch{dismiss();}
  }
  document.addEventListener('click',e=>{
    const source=e.target.closest?.('[data-vip-signature-open]');
    if(source)open(source);
  });
  window.addEventListener('pagehide',()=>dismiss(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)dismiss(false);});
  document.documentElement.classList.add('vip-signature-ready');
})();
