const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(3000);
 const profile=fs.readFileSync('site/passport.html','utf8').match(/<section class="passport-settings-card"><h3>Profile photo[\s\S]*?<\/section>/)[0];
 let data={id:'fixture',birthday:'',version:'v',photo:''};
 await page.route('https://test.invalid/**',async route=>{
 if(route.request().url().endsWith('profile')){
  if(route.request().method()==='POST'){const b=route.request().postDataJSON();(await import('../netlify/functions/_member-profile.mjs')).validateProfile(b);data=b}
  return route.fulfill({json:data});
 }
 return route.fulfill({contentType:'text/html',body:'<div id="passportSettings">'+profile+'</div>'})});
 await page.goto('https://test.invalid/');
 await page.addScriptTag({path:'site/assets/js/member-profile.js'});
 await page.selectOption('[name=month]','02');await page.selectOption('[name=day]','29');
 const png=await page.screenshot();await page.setInputFiles('input[type=file]',{name:'fixture.png',mimeType:'image/png',buffer:png});
 await page.getByText('Preview ready.',{exact:false}).waitFor();await page.click('[type=submit]');await page.getByText('Profile saved.').waitFor();
 assert.equal(data.birthday,'02-29');assert.ok(data.photo.startsWith('data:image/jpeg'));
 await page.click('#removeProfilePhoto');await page.click('[type=submit]');await page.getByText('Profile saved.').waitFor();assert.equal(data.photo,'');
 console.log('PASS guest-photo');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
