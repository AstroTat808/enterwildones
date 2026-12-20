const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(3000);
 const studio=fs.readFileSync('netlify/functions/admin-users.mjs','utf8').match(/const studio='(.*)';/)[1];
 await page.setContent('<form>'+studio+'</form>');await page.addScriptTag({path:'site/assets/js/crm-studio.js'});
 await page.click('#insert');await page.locator('#blocks textarea').last().fill('New block');await page.getByRole('button',{name:'Up',exact:true}).last().click();
 assert.equal(JSON.parse(await page.inputValue('[name=design]')).blocks[2].text,'New block');
 await page.locator('#blocks strong').first().dragTo(page.locator('#blocks section').last());
 assert.equal(JSON.parse(await page.inputValue('[name=design]')).blocks.at(-1).type,'heading');
 page.on('dialog',dialog=>dialog.accept());
 for(const slug of ['aureva','halora','sunveil','nocturne']){
  await page.selectOption('#theme',slug);await page.click('#applyTemplate');
  assert.ok((await page.innerText('#mailView')).includes(slug.toUpperCase()));
  assert.equal(JSON.parse(await page.inputValue('[name=design]')).blocks.at(-1).type,'passport');
 }
 console.log('PASS campaign-editor');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
