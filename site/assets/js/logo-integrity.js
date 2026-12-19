// Fixed brand inventory; full-bleed icons/social artwork need no transparent margin.
const realms=[['AUREVA','aureva'],['HALORA','halora'],['SUNVEIL','sunveil'],['NOCTURNE','nocturne'],['Four Realms','enter-wild-ones']];
export const PUBLIC_LOGOS=Object.freeze([
 ...realms.flatMap(([label,slug])=>[
  {label:label+' optimized lockup',path:'/assets/images/realms/'+slug+'-1200.webp',width:1200,height:1200,padding:5},
  {label:label+' legacy SVG',path:'/assets/images/realms/'+slug+'.svg',width:slug==='enter-wild-ones'?512:384,height:slug==='enter-wild-ones'?512:384,padding:1}
 ]),
 {label:'Shared header emblem',path:'/assets/images/realms/enter-wild-ones-emblem.svg',width:960,height:735,padding:4},
 {label:'Transactional email logo',path:'/assets/images/brand/enter-wild-ones-email.png',width:540,height:150,padding:1},
 {label:'Browser favicon',path:'/favicon.svg',width:64,height:64,padding:0},
 ...realms.map(([label,slug])=>({label:label+' social preview',path:'/assets/images/social/'+slug+'-og.svg',width:1200,height:630,padding:0}))
].map(Object.freeze));
export const WALLET_LOGOS=Object.freeze([
 ['icon.png',29,29],['icon@2x.png',58,58],['icon@3x.png',87,87],
 ['logo.png',180,50],['logo@2x.png',360,100],['logo@3x.png',540,150]
].map(([name,width,height])=>Object.freeze({name,width,height})));
const signature=[137,80,78,71,13,10,26,10];
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return(crc^0xffffffff)>>>0;}
export function inspectPng(bytes,expected){
 if(!(bytes instanceof Uint8Array)||bytes.length<33||bytes.length>2_000_000||!signature.every((v,i)=>bytes[i]===v))throw Error('Invalid PNG signature or size.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),idat=[];
 let cursor=8,width=0,height=0,ended=false;
 while(cursor<bytes.length){
  if(cursor+12>bytes.length)throw Error('Truncated PNG chunk.');
  const size=view.getUint32(cursor),end=cursor+12+size;
  if(end>bytes.length)throw Error('Truncated PNG data.');
  const kind=String.fromCharCode(...bytes.subarray(cursor+4,cursor+8));
  if(crc32(bytes.subarray(cursor+4,end-4))!==view.getUint32(end-4))throw Error('Invalid PNG '+kind+' checksum.');
  if(cursor===8){
   if(kind!=='IHDR'||size!==13)throw Error('Missing PNG header.');
   width=view.getUint32(cursor+8);height=view.getUint32(cursor+12);
   if(width!==expected.width||height!==expected.height)throw Error('Incorrect PNG dimensions: '+width+' × '+height+'.');
   if(bytes[cursor+16]!==8||bytes[cursor+17]!==6||bytes[cursor+18]!==0||bytes[cursor+19]!==0||bytes[cursor+20]!==0)throw Error('Expected non-interlaced RGBA PNG.');
  }
  if(kind==='IDAT')idat.push(bytes.subarray(cursor+8,end-4));
  if(kind==='IEND'){if(size!==0||end!==bytes.length)throw Error('Invalid PNG ending.');ended=true;break;}
  cursor=end;
 }
 if(!ended||!idat.length)throw Error('Missing PNG image data or ending.');
 return {width,height,idat};
}
export function opaqueBounds(data,width,height,threshold=24){
 let left=width,top=height,right=-1,bottom=-1;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(data[(y*width+x)*4+3]>threshold){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 if(right<0)throw Error('Image has no visible artwork.');
 return {left,top,right:width-right-1,bottom:height-bottom-1};
}
