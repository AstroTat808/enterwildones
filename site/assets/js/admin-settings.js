const select=s=>document.querySelector(s);
const fields=[...document.querySelectorAll('[data-key]')];
const button=select('#save'), statusLine=select('output');
function filter(){
  const q=select('#search').value.trim().toLowerCase(), state=select('#filter').value;
  for(const group of document.querySelectorAll('.group')){
    for(const row of group.querySelectorAll('article')){
      row.hidden=!!((state&&row.dataset.status!==state)||!row.firstElementChild.textContent.toLowerCase().includes(q));
    }
    group.hidden=!group.querySelector('article:not([hidden])');
    group.open=!group.hidden&&!!(q||state);
  }
}
select('#search').oninput=select('#filter').onchange=filter;
if(button)button.onclick=async()=>{
  const changes={};
  for(const field of fields){
    if(field.parentElement.querySelector('input')?.checked)changes[field.dataset.key]=null;
    else if(field.value!==field.defaultValue)changes[field.dataset.key]=field.value;
  }
  if(!Object.keys(changes).length){statusLine.textContent='No changes to save.';return;}
  if(!confirm('Apply to production immediately?\n'+Object.entries(changes).map(([k,v])=>k+' → '+(v??'RESET')).join('\n')))return;
  button.disabled=true;
  try{
    const result=await fetch('/admin/settings',{method:'POST',headers:{'Content-Type':'application/json','X-Settings':'reviewed'},
      body:JSON.stringify({revision:Number(select('main').dataset.revision),changes})});
    if(result.ok){location.reload();return;}
    statusLine.textContent=await result.text();
  }catch{statusLine.textContent='Connection lost. Reload to verify the saved revision.';}
  finally{button.disabled=false;}
};
