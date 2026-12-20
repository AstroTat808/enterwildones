(()=>{
 const form=document.querySelector('#profileLinks'),status=document.querySelector('#linksStatus'),fields=form.querySelector('fieldset');
 let current,sequence=0;
 async function load(message=''){
  const n=++sequence;current=null;fields.disabled=true;form.reset();status.textContent='Loading links…';
  try{
   const response=await fetch('/api/passport/links',{cache:'no-store'}),data=await response.json();
   if(n!==sequence)return;
   if(!response.ok)throw Error(data.error);
   for(const input of fields.querySelectorAll('input'))input.value=data.links[input.name]||'';
   current=data;fields.disabled=false;status.textContent=message;
  }catch{if(n===sequence)status.textContent='Could not load links. Reopen Settings to retry.';}
 }
 new MutationObserver(()=>{if(!document.querySelector('#passportSettings').hidden)load()}).observe(document.querySelector('#passportSettings'),{attributes:true,attributeFilter:['hidden']});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!current||fields.disabled)return;
  const links=Object.fromEntries(new FormData(form)),n=++sequence;
  fields.disabled=true;status.textContent='Saving…';
  try{
   const response=await fetch('/api/passport/links',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...current,links})});
   const data=await response.json();if(n!==sequence)return;
   if(!response.ok)throw Error(data.error);
   await load('Links saved.');
  }catch(error){if(n===sequence){status.textContent=error.message;fields.disabled=false;}}
 });
})();
