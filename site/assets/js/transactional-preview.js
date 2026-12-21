(()=>{'use strict';
const el=id=>document.getElementById(id);
let current=null,sequence=0;
const status=text=>{el('previewStatus').textContent=text;};
async function refresh(){
 const n=++sequence;current=null;el('previewTest').hidden=true;el('previewConfirm').value='';el('previewHeadroom').checked=false;el('previewFrame').srcdoc='';el('previewSubject').textContent='';el('previewSender').textContent='';el('previewText').textContent='';
 status('Loading synthetic preview…');
 try{
  const query=new URLSearchParams({eventId:el('emailEvent').value,type:el('previewType').value});
  const response=await fetch('/api/admin/transactional-preview?'+query,{credentials:'same-origin',cache:'no-store'});
  const data=await response.json();if(n!==sequence)return;
  if(!response.ok)throw Error(data.error||'Preview unavailable.');
  el('previewSubject').textContent=data.subject;el('previewSender').textContent=data.sender;
  el('previewFrame').srcdoc=data.html;el('previewText').textContent=data.text;
  current=data;el('previewTest').hidden=!data.testSendAvailable;
  el('previewRecipient').textContent=data.testSendAvailable?'Configured owner recipient: '+data.recipient:'';
  status(data.testSendAvailable?'Review the sample before sending.':'Preview only — test sending unavailable for this template or configuration.');
 }catch(error){if(n===sequence)status(error.message);}
}
el('transactionalPreview').addEventListener('toggle',()=>{if(el('transactionalPreview').open)refresh();});
for(const id of ['emailEvent','previewType'])el(id).addEventListener('change',()=>{if(el('transactionalPreview').open)refresh();});
el('previewRefresh').addEventListener('click',refresh);
el('previewWidth').addEventListener('change',()=>el('previewFrame').style.width=el('previewWidth').value);
el('previewSend').addEventListener('click',async()=>{
 const data=current,button=el('previewSend');if(!data?.testSendAvailable||el('previewConfirm').value!=='SEND OWNER PREVIEW'||!el('previewHeadroom').checked){status('Confirm free-tier headroom and type the exact confirmation to send the reviewed synthetic owner preview.');return;}
 button.disabled=true;el('previewConfirm').value='';
 try{
  const response=await fetch('/api/admin/transactional-preview',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:data.eventId,type:data.type,digest:data.digest,confirmation:'SEND OWNER PREVIEW',headroomConfirmed:true})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Test unavailable.');
  status(result.tracked?'Resend accepted the owner preview. Delivery is not yet confirmed. Refresh Email Health.':'Resend accepted the owner preview, but tracking was not confirmed. Inspect Resend; do not retry.');
  el('emailRefresh').click();
 }catch(error){status(error.message);}finally{button.disabled=false;}
});
})();
