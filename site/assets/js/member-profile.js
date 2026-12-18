(()=>{
 const form=document.querySelector('#memberProfile'),fields=form.querySelector('fieldset'),image=form.querySelector('img'),msg=form.querySelector('[role=status]'),settings=document.querySelector('#passportSettings');
 const {month,day,picture}=form.elements;
 for(let i=1;i<=12;i++)month.add(new Option(new Date(2000,i-1,1).toLocaleString('en-US',{month:'long'}),String(i).padStart(2,'0')));
 for(let i=1;i<=31;i++)day.add(new Option(i,String(i).padStart(2,'0')));
 let current,photo=null,rev=0;
 function show(src){image.hidden=!src;if(src)image.src=src;else image.removeAttribute('src')}
 async function load(message=''){
  const n=++rev;current=null;photo=null;fields.disabled=true;form.reset();show('');msg.textContent='';
  if(settings.hidden)return;
  try{
   const r=await fetch('/api/passport/profile',{cache:'no-store'}),d=await r.json();
   if(n!==rev)return;if(!r.ok)throw Error(d.error);
   current=d;show(d.photo);[month.value,day.value]=(d.birthday||'-').split('-');fields.disabled=false;msg.textContent=message;
  }catch{if(n===rev)msg.textContent='Reopen Settings to load your profile.'}
 }
 new MutationObserver(()=>load()).observe(settings,{attributes:true,attributeFilter:['hidden']});load();
 picture.onchange=async()=>{
  const file=picture.files[0];if(!file)return;
  const n=++rev;fields.disabled=true;
  try{
   if(file.size>10000000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error();
   const bitmap=await createImageBitmap(file),side=Math.min(bitmap.width,bitmap.height),canvas=document.createElement('canvas');
   canvas.width=canvas.height=384;const ctx=canvas.getContext('2d');
   ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,384,384);bitmap.close();
   if(n!==rev)return;
   photo=canvas.toDataURL('image/jpeg',0.86);show(photo);msg.textContent='Preview ready. Save to apply.';
  }catch{if(n===rev){msg.textContent='Choose a JPEG, PNG or WebP under 10 MB.';picture.value=''}}
  finally{if(n===rev)fields.disabled=false}
 };
 form.querySelector('#removeProfilePhoto').onclick=()=>{photo='';show('');picture.value='';msg.textContent='Save to remove your photo.'};
 form.onsubmit=async e=>{
  e.preventDefault();if(!current||fields.disabled)return;
  const birthday=month.value||day.value?month.value+'-'+day.value:'';
  const n=++rev;fields.disabled=true;msg.textContent='Saving…';
  try{
   const r=await fetch('/api/passport/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:current.id,version:current.version,birthday,photo})}),d=await r.json();
   if(n!==rev)return;if(!r.ok)throw Error(d.error);
   await load('Profile saved.');
  }catch(err){if(n===rev){fields.disabled=false;msg.textContent=err.message}}
 };
})();
