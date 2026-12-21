export function validateProfile(body){
 const {birthday,photo}=body;
 if(birthday!==''&&!(typeof birthday==='string'&&/^\d\d-\d\d$/.test(birthday)&&Number.isFinite(Date.parse('2000-'+birthday))&&new Date('2000-'+birthday).toISOString().slice(5,10)===birthday))throw Error('Invalid birthday');
 if(photo!==null&&photo!==''){
  if(typeof photo!=='string'||photo.length>350000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))throw Error('Invalid image');
  const data=Buffer.from(photo.split(',')[1],'base64');
  if(data.length<30||data.readUInt16BE(0)!==0xffd8||data.readUInt16BE(data.length-2)!==0xffd9)throw Error('Invalid image');
  let dimensions=false;
  for(let i=2;i<data.length-4;){
   if(data[i]!==255)throw Error('Invalid marker');
   const type=data[i+1],length=data.readUInt16BE(i+2);
   if(length<2||i+length+2>data.length)throw Error('Invalid segment length');
   // Chromium embeds its sRGB color profile in APP2. Keep EXIF, comments and other application data out.
   if(type===226&&length>=16&&data.toString('ascii',i+4,i+16)==='ICC_PROFILE\0'){i+=length+2;continue}
   if(type===254||(type>=225&&type<=239))throw Error('Invalid segment '+type);
   if(type===192||type===194){
    if(dimensions||length<8||data.readUInt16BE(i+5)!==384||data.readUInt16BE(i+7)!==384)throw Error('Invalid dimensions');
    dimensions=true;
   }else if(type===218)break;
   else if(![224,219,196,221].includes(type))throw Error('Invalid JPEG marker');
   i+=2+length;
  }
  if(!dimensions)throw Error('Invalid image');
 }
 return {birthday,photo};
}
