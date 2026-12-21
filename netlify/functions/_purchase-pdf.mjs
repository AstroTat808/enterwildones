// Dependency-free PDF using PDF 1.4, standard fonts and the approved realm marks.
// No public ticket token, admission QR, payment intent/session ID or card data.
import {PURCHASE_ARTWORK} from './_purchase-artwork.mjs';
import {emailPalette} from './_mail-templates.mjs';
import {formatPurchaseMoney,formatPurchaseDate} from './_purchase-documents.mjs';
const W=612,H=792,M=52,GOLD='#efd19a';
const WIN=new Map([[0x20ac,128],[0x2018,145],[0x2019,146],[0x201c,147],[0x201d,148],[0x2022,149],[0x2013,150],[0x2014,151],[0x2026,133]]);
function encode(value){
  const bytes=[];
  for(const c of String(value)){
    const n=c.codePointAt(0),b=WIN.get(n)??((n>=32&&n<=126)||(n>=160&&n<=255)?n:null);
    if(b===null)throw Error('unsupported PDF character');
    bytes.push(b);
  }
  return Buffer.from(bytes).toString('hex');
}
function printable(value,fallback='See your Passport for the exact text'){
  const text=String(value??'').replace(/[\t\r\n]+/g,' ').trim();
  try{encode(text);return text||'Not recorded';}catch{return fallback;}
}
function color(h){return h.match(/[0-9a-f]{2}/gi).map(x=>(parseInt(x,16)/255).toFixed(4)).join(' ');}
function approx(s,size){let n=0;for(const c of s)n+=/[ilI.,:;!'| ]/.test(c)?.35:/[MW@%]/.test(c)?1:.73;return n*size;}
function wrap(value,size,width){
  const s=printable(value),out=[];let line='';
  for(const word of s.split(/ +/)){
    if(line&&approx(line+' '+word,size)<=width){line+=' '+word;continue;}
    if(line){out.push(line);line='';}
    for(const c of word){if(line&&approx(line+c,size)>width){out.push(line);line='';}line+=c;}
  }
  if(line)out.push(line);return out;
}
function pdf(event,kind,name,doc,ticket){
  const p=emailPalette(event),vip=kind==='vip',gold=vip?GOLD:p.accent,art=PURCHASE_ARTWORK[event.slug];
  if(!art)throw Error('Unknown realm artwork');
  const pages=[];let page=[],y=0;
  const rect=(x,top,w,h,fill)=>page.push(color(fill)+' rg '+[x,H-top-h,w,h].join(' ')+' re f');
  const rule=(top,hex=p.border)=>page.push(color(hex)+' RG 0.8 w '+M+' '+(H-top)+' m '+(W-M)+' '+(H-top)+' l S');
  const text=(value,x,top,size=12,ink=p.ink,font='F1')=>page.push(color(ink)+' rg BT /'+font+' '+size+' Tf 1 0 0 1 '+x+' '+(H-top)+' Tm <'+encode(printable(value)) +'> Tj ET');
  const rightWidth=(s,size,font)=>[...s].reduce((sum,c)=>sum+(c==='.'||c===','||c===' '?278:/[0-9$]/.test(c)?556:c==='-'?333:/[ilI!]/.test(c)?278:/[MW]/.test(c)?889:/[A-Z]/.test(c)?667:font==='F2'?556:520),0)*size/1000;
  const textRight=(value,top,size=12,ink=p.ink,font='F1')=>{const s=printable(value);text(s,W-M-rightWidth(s,size,font),top,size,ink,font);};
  function base(first=true){
    page=[];rect(0,0,W,H,p.surface);rect(0,0,W*.76,4,p.accent);rect(W*.76,0,W*.24,4,p.secondary);
    text('ENTER WILD ONES',M,43,15,p.title,'F2');text('THE FOUR REALMS',M,61,10,p.label,'F1');
    if(first){page.push('q 108 0 0 108 '+(W-M-108)+' '+(H-30-108)+' cm /Logo Do Q');text(event.name+'  |  '+event.copy.eyebrow,M,94,12,p.label,'F2');text(vip?'VIP digital ticket':'Digital receipt',M,132,30,p.title,'F3');y=154;}
    else{text(event.name+'  |  '+(vip?'VIP digital ticket':'Digital receipt'),M,94,18,p.title,'F3');y=120;}
    if(doc.test){text('TEST TRANSACTION - NOT VALID FOR ADMISSION OR PAYMENT',M,y,10,GOLD,'F2');y+=19;}
    rule(y,gold);y+=25;
  }
  function footer(){
    rule(H-55);text('Wild Ones LLC  |  enterwildones.com/passport',M,H-34,10,p.muted);
    textRight('Page '+(pages.length+1),H-34,10,p.muted);pages.push(page);
  }
  function ensure(n){if(y+n>H-72){footer();base(false);}}
  function field(label,value){
    const lines=wrap(value,12,W-2*M-155);
    ensure(Math.max(1,lines.length)*16+12);
    text(label,M,y,11,p.label,'F2');
    for(let i=0;i<lines.length;i++)text(lines[i],M+150,y+i*16,12,p.ink);
    y+=Math.max(1,lines.length)*16+10;
  }
  function note(s,ink=p.muted){const lines=wrap(s,11,W-2*M);ensure(lines.length*15+8);for(const l of lines){text(l,M,y,11,ink);y+=15;}y+=8;}
  function line(label,amount,strong=false){
    const lines=wrap(label,12,W-2*M-140);ensure(lines.length*17+13);
    textRight(amount,y,strong?15:12,strong?GOLD:p.ink,strong?'F2':'F1');
    for(const l of lines){text(l,M,y,12,strong?p.title:p.ink,strong?'F2':'F1');y+=17;}y+=9;rule(y-13);
  }
  base();
  if(vip){
    rect(M,y-12,W-2*M,74,GOLD);rect(M+1,y-11,W-2*M-2,72,p.panel);rect(M,y-12,4,74,GOLD);
    text('VIP ACCESS',M+18,y+9,13,GOLD,'F2');text(event.name,M+18,y+40,26,p.title,'F3');y+=91;
    field('Ticket reference',ticket.ticketId);field('Guest',name);field('Event begins',formatPurchaseDate(event.startsAt,event));field('Event ends',formatPurchaseDate(event.endsAt,event));
    text('YOUR VIP PACKAGE',M,y,12,GOLD,'F2');y+=25;
    note('Admission',p.ink);for(const b of doc.benefits)note(b,p.ink);
    ensure(65);rule(y,GOLD);y+=23;
    note('DIGITAL ACCESS SUMMARY - NOT VALID FOR ENTRY',GOLD);
    note('Open your live ticket in your signed-in Wild Ones Passport. Sign all required waivers there to unlock the admission QR code. This download contains no admission token or scannable credential.');
  }else{
    const money=n=>formatPurchaseMoney(n,doc.currency);
    rect(M,y-12,W-2*M,81,p.panel);
    text('ORIGINAL AMOUNT PAID',M+18,y+9,11,p.label,'F2');
    text(money(doc.total),M+18,y+45,36,p.title,'F3');textRight(doc.state,y+42,13,p.label,'F2');y+=98;
    field('Receipt',doc.ref);field('Ticket reference',doc.ticketId);field('Customer',name);field('Purchase date',formatPurchaseDate(doc.paidAt,event));field('Payment method','Stripe (card details not retained)');
    ensure(42);text('ORDER BREAKDOWN',M,y,12,p.label,'F2');y+=24;rule(y-5);y+=11;
    for(const item of doc.lines)line(item.label,money(item.amount));
    line('Original total',money(doc.total),true);
    if(doc.refund>0)line('Settled refunds','-'+money(doc.refund));
    if(doc.net===null)line('Net paid','Under review',true);
    else if(doc.refund>0)line('Net paid',money(doc.net),true);
    y+=12;note('Payment record only. Not an admission credential. Refunds and disputes reflect the current verified payment record; see your Passport for current status.');
  }
  footer();
  const objects=[];
  const obj=s=>{objects.push(Buffer.isBuffer(s)?s:Buffer.from(s,'ascii'));return objects.length;};
  const stream=(data,extra='')=>{const b=Buffer.isBuffer(data)?data:Buffer.from(data,'ascii');return obj(Buffer.concat([Buffer.from('<< /Length '+b.length+' '+extra+' >>\nstream\n','ascii'),b,Buffer.from('\nendstream','ascii')]));};
  const catalog=obj(''),tree=obj('');
  const fonts=['Helvetica','Helvetica-Bold','Times-Roman'].map(f=>obj('<< /Type /Font /Subtype /Type1 /BaseFont /'+f+' /Encoding /WinAnsiEncoding >>'));
  const logo=stream(Buffer.from(art.jpeg,'base64'),'/Type /XObject /Subtype /Image /Width 320 /Height 320 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode');
  const ids=[];
  for(const ops of pages){const contents=stream(ops.join('\n'));ids.push(obj('<< /Type /Page /Parent '+tree+' 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << '+fonts.map((f,i)=>'/F'+(i+1)+' '+f+' 0 R').join(' ')+' >> /XObject << /Logo '+logo+' 0 R >> >> /Contents '+contents+' 0 R >>'));}
  objects[catalog-1]=Buffer.from('<< /Type /Catalog /Pages '+tree+' 0 R >>');
  objects[tree-1]=Buffer.from('<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>');
  const chunks=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],offsets=[0];let offset=chunks[0].length;
  for(const [i,o] of objects.entries()){offsets.push(offset);const part=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),o,Buffer.from('\nendobj\n')]);chunks.push(part);offset+=part.length;}
  chunks.push(Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root '+catalog+' 0 R >>\nstartxref\n'+offset+'\n%%EOF\n'));
  return Buffer.concat(chunks);
}
export const receiptPdf=(event,name,receipt)=>pdf(event,'receipt',name,receipt,null);
export const vipTicketPdf=(event,name,ticket,vip)=>pdf(event,'vip',name,vip,ticket);
export function purchasePdfResponse(bytes,filename){
  return new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+filename+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
}
