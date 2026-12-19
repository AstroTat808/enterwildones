(()=>{
 const root=document.querySelector('#studio');if(!root)return;
 const form=root.closest('form'),raw=form.elements.design,editor=root.querySelector('#blocks'),preview=root.querySelector('#mailView');
 const templates={
  gold:[['heading','Aloha {{name}},'],['paragraph','Your next night with Wild Ones starts here. Explore the Four Realms and check your Passport for access.'],['passport','Open my Passport']],
  violet:[['heading','Meet us after dark'],['paragraph','Aloha {{name}}, explore the next gathering and find your realm.'],['events','Explore the realms']],
  ocean:[['heading','Mahalo, {{name}}'],['paragraph','Thank you for being part of our community.'],['divider',''],['passport','View my Passport']]
 };
 let blocks=[],drag=-1;
 const theme=root.querySelector('#theme');
 function el(tag,text){const node=document.createElement(tag);node.textContent=text;return node}
 function refresh(){
  raw.value=JSON.stringify({theme:theme.value,blocks});
  const color={gold:'#edc782',violet:'#c7adff',ocean:'#65dfd0'}[theme.value];
  preview.replaceChildren(el('strong','ENTER WILD ONES'));
  for(const b of blocks){
   const cta=['events','passport'].includes(b.type);
   const node=el(b.type==='divider'?'hr':b.type==='heading'?'h2':'p',b.text.replaceAll('{{name}}','Kai'));
   node.style.whiteSpace='pre-wrap';
   if(cta)node.style.cssText='padding:10px 18px;border-radius:24px;width:fit-content;background:'+color+';color:#100f15';
   if(b.type==='heading')node.style.color=color;
   preview.append(node);
  }
  preview.append(el('small','Wild Ones · Mailing address · Unsubscribe'));
 }
 function move(i,j){if(i<0||j<0||j>=blocks.length)return;blocks.splice(j,0,blocks.splice(i,1)[0]);draw()}
 function draw(){
  editor.replaceChildren();
  blocks.forEach((b,i)=>{
   const row=el('section',''),handle=el('strong','⠿ '+b.type);handle.draggable=true;
   handle.ondragstart=e=>{drag=i;e.dataTransfer.setData('text/plain',String(i))};handle.ondragend=()=>drag=-1;
   row.ondragover=e=>e.preventDefault();row.ondrop=e=>{e.preventDefault();move(drag,i);drag=-1};
   row.append(handle);
   if(b.type!=='divider'){
    const area=el('textarea','');area.setAttribute('aria-label',b.type+' '+(i+1));area.value=b.text;area.maxLength=1500;area.required=true;
    area.oninput=()=>{b.text=area.value;refresh()};row.append(area);
   }
   for(const [label,fn] of [['Up',()=>move(i,i-1)],['Down',()=>move(i,i+1)],['Remove',()=>{blocks.splice(i,1);draw()}]]){
    const btn=el('button',label);btn.type='button';btn.className='secondary';btn.onclick=fn;row.append(btn);
   }
   editor.append(row);
  });refresh();
 }
 root.querySelector('#insert').onclick=()=>{if(blocks.length>=20)return;blocks.push({type:root.querySelector('#kind').value,text:''});draw()};
 theme.onchange=refresh;
 root.querySelector('#applyTemplate').onclick=()=>{if(blocks.length&&!confirm('Replace the current blocks with this template?'))return;blocks=templates[theme.value].map(([type,text])=>({type,text}));draw()};
 root.querySelector('#applyTemplate').click();
})();
