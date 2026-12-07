const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
const site='http://127.0.0.1:8724';
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
 for(const [label,width,height] of [['desktop',1360,1000],['mobile',390,844]]){
  const page=await browser.newPage({viewport:{width,height},acceptDownloads:true});
  await page.goto(site+'/industries/');
  await page.getByRole('link',{name:/Coffee Roasting/}).click();
  assert.match(page.url(),/\/industries\/coffee-roasting\/$/);
  assert.match(await page.locator('.score').innerText(),/54 h 43 min/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.getByRole('link',{name:'See both Gantts'}).click();
  await page.locator('figure').first().locator('img').evaluate(i=>i.decode());
  const proof=page.getByRole('region',{name:'The optimized plan in LiftOrbit'});
  const proofs=proof.locator('img');
  assert.equal(await proofs.count(),2);
  for(const image of await proofs.all()) {
   await image.scrollIntoViewIfNeeded();
   assert(await image.isVisible());
   await image.evaluate(i=>i.decode());
  }
  assert.equal(await proof.locator('details').count(),0);
  assert(await page.locator('img[src$="/before-after.webp"]').isVisible());
  for(const [name,file] of [['Download the LiftOrbit project','coffee-roastery.prodplan.json'],['Manual schedule','manual-plan.csv'],['Optimized schedule','liftorbit-plan.csv']]){
   const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:new RegExp(name)}).click()]);
   assert.equal(download.suggestedFilename(),file);
   const payload=await fs.readFile(await download.path(),'utf8');
   if(file.endsWith('json'))assert.equal(JSON.parse(payload).project.model.orders.length,12);
   else assert.equal(payload.split('\n').filter(l=>l.includes('seal and label')).length,22);
  }
  await page.goto(site+'/industries/coffee-roasting/');
  await page.screenshot({path:'/tmp/LiftOrbit Industries - Coffee '+label+'.png',fullPage:true});
  await page.close();
 }
 assert.match(await (await fetch(site+'/sitemap.xml')).text(),/industries\/coffee-roasting\//);
 console.log('INDUSTRIES_DESKTOP_MOBILE_AND_DOWNLOADS_PASS');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
