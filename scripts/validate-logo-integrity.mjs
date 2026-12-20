import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {PUBLIC_LOGOS,WALLET_LOGOS,inspectPng,opaqueBounds} from '../site/assets/js/logo-integrity.js';

const manifest=JSON.parse(fs.readFileSync(new URL('./logo-integrity-manifest.json',import.meta.url),'utf8'));
const expected=[
  ...PUBLIC_LOGOS.map(item=>({...item,file:'site'+item.path,kind:'public'})),
  ...WALLET_LOGOS.map(item=>({...item,label:'Apple Wallet '+item.name,file:'netlify/functions/wallet-assets/'+item.name,kind:'wallet',padding:item.name.startsWith('logo')?1:0}))
];
function scanPng(bytes,item){
  const {width,height,idat}=inspectPng(bytes,item);
  const stride=width*4;
  const raw=inflateSync(Buffer.concat(idat),{maxOutputLength:(stride+1)*height});
  assert.equal(raw.length,(stride+1)*height,'Invalid PNG scanline length');
  const rgba=new Uint8Array(stride*height);
  function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)];
    assert(filter<=4,'Invalid PNG scanline filter');
    for(let x=0;x<stride;x++){
      const i=y*stride+x,a=x>=4?rgba[i-4]:0,b=y?rgba[i-stride]:0,c=y&&x>=4?rgba[i-stride-4]:0;
      const prediction=[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][filter];
      rgba[i]=(raw[y*(stride+1)+1+x]+prediction)&255;
    }
  }
  const bounds=opaqueBounds(rgba,width,height);
  assert(Object.values(bounds).every(v=>v>=item.padding),'PNG artwork touches its required clear margin');
}
assert.equal(manifest.version,1);
assert.equal(manifest.assets.length,expected.length,'Brand asset inventory is incomplete');
assert.equal(new Set(manifest.assets.map(a=>a.file)).size,expected.length,'Duplicate brand asset paths');
for(const item of expected){
  const approved=manifest.assets.find(a=>a.file===item.file);
  assert(approved,'Missing approved logo: '+item.file);
  for(const key of ['kind','width','height','padding'])assert.equal(approved[key],item[key],item.file+' '+key);
  try{
    const bytes=fs.readFileSync(new URL('../'+item.file,import.meta.url));
    assert(bytes.length>0&&bytes.length<=2_000_000,'Invalid asset length');
    assert.equal(createHash('sha256').update(bytes).digest('hex'),approved.sha256,'Asset differs from the reviewed artwork manifest');
    if(item.file.endsWith('.png'))scanPng(bytes,item);
    else if(item.file.endsWith('.webp')){
      assert.equal(bytes.subarray(0,4).toString('ascii'),'RIFF');
      assert.equal(bytes.subarray(8,12).toString('ascii'),'WEBP');
      assert.equal(bytes.readUInt32LE(4)+8,bytes.length,'Truncated WebP');
    }else assert(/<svg\b/.test(bytes.toString('utf8')),'Missing SVG root');
  }catch(error){throw new Error('LOGO_INTEGRITY: '+item.file+': '+error.message,{cause:error});}
}
console.log('Logo integrity: '+expected.length+' approved source assets verified, including every packaged Apple Wallet logo.');
