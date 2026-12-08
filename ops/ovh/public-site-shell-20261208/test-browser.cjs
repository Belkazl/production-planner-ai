const assert=require("node:assert/strict");
const { chromium }=require("playwright-core");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const {createInterface}=require("node:readline");
const calc="/tools/production-capacity-calculator/";
const pages=["/","/resources/","/industries/","/industries/coffee-roasting/","/industries/cabinet-shop-scheduling/",calc,"/demo/","/partners/","/product-status/"];
async function main(){
 const srv=spawn(process.env.BUN_BIN||"bun",["test-fixture.ts"],{stdio:["ignore","pipe","inherit"]});
 const rl=createInterface({input:srv.stdout});
 let browser;
 try{
  const [addr]=await Promise.race([once(rl,"line"),once(srv,"exit").then(([code])=>{throw Error("Fixture exited "+code)})]);
  const url=path=>new URL(path,addr).href;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:["--no-sandbox"]});
  for(const width of [320,390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.route(/https:\/\/(?:www\.uneed\.best|apprater\.net)\//,route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="204" height="40"><rect width="100%" height="100%" fill="#d8f99a"/></svg>'}));
   const busted=[];
   page.on("pageerror",error=>busted.push(error.message));
   page.on("console",msg=>{if(msg.type()==="error"&&msg.text().includes("Content Security Policy")&&msg.text().includes("liftorbit-public-shell"))busted.push(msg.text())});
   for(const path of pages){
    const r=await page.goto(url(path),{waitUntil:"domcontentloaded"});
    assert(r.ok(),path);
    const header=page.locator('header[data-lo-site="header"]');
    const footer=page.locator('footer[data-lo-site="footer"]');
    assert.equal(await header.count(),1,path+" header");
    assert.equal(await footer.count(),1,path+" footer");
    assert.deepEqual(await header.getByRole("navigation").getByRole("link").allTextContents(),["Platform","Industries","Resources","Calculator"]);
    assert.equal(await header.getByRole("link",{name:"Open planner"}).getAttribute("href"),"/go/planner?from="+encodeURIComponent(path));
    assert.deepEqual(await footer.locator(".los-badges a").evaluateAll(x=>x.map(a=>a.href)),["https://www.uneed.best/tool/liftorbit","https://apprater.net/"]);
    assert.equal(await footer.locator(".los-badges img").count(),2);
    await footer.locator(".los-badges img").evaluateAll(async a=>{await Promise.all(a.map(x=>x.decode()));});
    const layout=await page.evaluate(()=>{
     const within=e=>{const b=e.getBoundingClientRect();return b.width>0&&b.left>=-1&&b.right<=innerWidth+1};
     const head=document.querySelector(".los-head");
     const span=[...document.querySelectorAll("[data-lo-site] a")];
     return {cols:getComputedStyle(head).gridTemplateColumns.split(" ").length,inside:span.every(within)};
    });
    assert.equal(layout.cols,width<681?2:3,path+" expected responsive columns");
    assert(layout.inside,width+" "+path+" shell overflows");
    if(path==="/"){
     assert.equal(await page.locator("[data-lo-home-links] a[href='#benefits']").count(),1);
     await footer.getByRole("button",{name:"Cookie settings"}).click();
     assert(await page.locator("#fixture-cookie-panel").isVisible());
    }
    if(path===calc){
     const result=await page.locator("main input").count();
     assert(result>3,"Calculator inputs removed");
    }
   }
   assert.deepEqual(busted,[]);
   await page.setExtraHTTPHeaders({"X-LiftOrbit-Country":"SI"});
   const locked=await page.goto(url("/industries/"));
   assert(locked.headers()["x-robots-tag"].includes("noindex"));
   assert.equal(await page.locator("[data-lo-site]").count(),0);
   assert.equal(await page.locator("form[action='/_preview/unlock']").count(),1);
   await page.close();
  }
  const redirect=await fetch(url("/go/planner?from=%2F"),{redirect:"manual"});
  assert.equal(redirect.headers.get("location"),"https://app.liftorbit.app/");
  console.log("PUBLIC_SITE_SHELL_CHROMIUM_PASS at 320px, 390px, 1440px");
 }finally{if(browser)await browser.close();srv.kill();rl.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
