import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {randomUUID,randomBytes} from "node:crypto";
import {files} from "./patch.mjs";
const origin="https://app.liftorbit.app";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage();
 const verify=async(mode)=>{
  await page.goto(origin+"/?favicon-qa=20261203",{waitUntil:"domcontentloaded",timeout:45000});
  const found=await page.locator('head link[rel="icon"],head link[rel="apple-touch-icon"]').evaluateAll(es=>es.map(e=>({href:e.getAttribute("href"),rel:e.rel,type:e.type})));
  assert.equal(found.length,4,JSON.stringify(found));
  for(const [path,f] of Object.entries(files)){
   const r=await page.request.get(origin+path+"?v=20261203",{timeout:20000});
   assert.equal(r.status(),200,path);assert.equal(r.headers()["content-type"],f.type,path);assert.equal((await r.body()).toString("base64"),f.base64,path);
  }
  const image=await page.evaluate(async()=>{
   const img=new Image();img.src="/favicon.png?v=20261203";await img.decode();return [img.naturalWidth,img.naturalHeight];
  });
  assert.deepEqual(image,[64,64]);
  console.log("APP_FAVICON_BROWSER_PASS",mode,JSON.stringify(found));
 };
 await verify("login");
 assert.equal((await page.request.get(origin+"/api/auth/me")).status(),401);
 assert.equal((await page.request.get(origin+"/api/db-storage")).status(),401);
 const reg=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Disposable favicon browser QA"})})).status,{email:"favicon-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
 assert.equal(reg,200);
 await verify("authenticated");
 assert.equal((await page.request.get(origin+"/api/auth/me")).status(),200);
 console.log("SHARED_FAVICON_APP_LIVE_PASS");
}finally{await browser.close()}
