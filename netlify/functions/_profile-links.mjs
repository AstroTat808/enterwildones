export const networks=['instagram','facebook','tiktok','soundcloud','spotify','website'];
export function normalizeLinks(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!networks.includes(k)))throw Error('Invalid link fields');
 const result={};
 for(const name of networks){
  const value=input[name]??'';
  if(typeof value!=='string'||value.length>500)throw Error(name);
  if(!value.trim())continue;
  let u;try{u=new URL(value.trim())}catch{throw Error(name)}
  const host=u.hostname.replace(/^www\./,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||/^[\d.]+$/.test(host)||host.endsWith('.local')||host.endsWith('.localhost'))throw Error(name);
  if(name!=='website'){
   if(host!==(name==='spotify'?'open.spotify.com':name+'.com'))throw Error(name);
   const path=u.pathname.replace(/\/$/,'');
   if(name==='spotify'?!/^\/(artist|user)\/[\w.-]+$/.test(path):name==='tiktok'?!/^\/@[\w.]+$/.test(path):!/^\/[\w.-]+$/.test(path))throw Error(name);
   if(/^\/(?:share|sharer|login|redirect|l\.php|accounts|oauth|intent)$/i.test(path))throw Error(name);
   if(name==='facebook'&&path==='/profile.php'){
    if(!/^\d+$/.test(u.searchParams.get('id')||''))throw Error(name);
    u.search='?id='+u.searchParams.get('id');
   }else u.search='';
   u.hash='';
  }
  result[name]=u.href;
 }
 return result;
}
