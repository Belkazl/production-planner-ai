import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import {restoreRegistration} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-registration-qa/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const live=process.env.REGISTRATION_LIVE==="1";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
  const page=await browser.newPage({locale:"en-US",viewport:{width:1280,height:800}});
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e.message)));
  if(!live){
    await page.route(base+"/",async route=>{
      if(!route.request().isNavigationRequest())return route.continue();
      const response=await route.fetch();
      const html=restoreRegistration(await response.text());
      await route.fulfill({response,body:html,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
    });
  }
  await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
  const reg=page.locator("#regTab"),login=page.locator("#loginTab"),company=page.locator("#companyWrap"),go=page.locator("#go");
  await reg.waitFor({state:"visible",timeout:15000});
  await login.waitFor({state:"visible"});
  assert.equal(await reg.getAttribute("aria-hidden"),null);
  assert.notEqual(await reg.getAttribute("tabindex"),"-1");
  assert.equal(await company.isVisible(),false);
  await page.locator("#forgot").click();
  await page.locator("#forgotPanel").waitFor({state:"visible"});
  await page.locator("#forgotBack").click();
  await reg.click();
  await company.waitFor({state:"visible"});
  assert.equal(await page.locator("#password").getAttribute("autocomplete"),"new-password");
  assert.match(await go.innerText(),/Create account|Создать аккаунт/);
  await login.click();
  assert.equal(await company.isVisible(),false);
  assert.equal(await page.locator("#password").getAttribute("autocomplete"),"current-password");
  await reg.click();
  await company.waitFor({state:"visible"});
  const email="public-register-qa-"+randomUUID()+"@liftorbit.invalid";
  const password=randomBytes(27).toString("base64url");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#company").fill("Synthetic registration QA");
  if(!live){
    let matched=false;
    await page.route(base+"/api/auth/register",async route=>{
      const req=route.request();
      assert.equal(req.method(),"POST");
      const data=req.postDataJSON();
      assert.equal(data.email,email);assert.equal(data.password,password);
      assert.equal(data.company,"Synthetic registration QA");
      matched=true;
      await route.fulfill({status:400,contentType:"application/json",body:JSON.stringify({error:"synthetic_preview_validation"})});
    });
    await go.click();
    await page.waitForFunction(()=>document.querySelector("#err")?.textContent?.includes("synthetic_preview_validation"));
    assert(matched);
    console.log("REGISTRATION_FORM_PREVIEW_PASS");
  }else{
    const registration=page.waitForResponse(r=>r.url()===base+"/api/auth/register"&&r.request().method()==="POST",{timeout:30000});
    await go.click();
    assert.equal((await registration).status(),200);
    await page.waitForFunction(async()=>{try{return (await fetch("/api/auth/me",{cache:"no-store"})).ok}catch{return false}},{},{timeout:30000});
    // Verify that the normal login page and existing authenticated session machinery are preserved.
    const loggedOut=await page.evaluate(async()=>{const r=await fetch("/api/auth/logout",{method:"POST",credentials:"same-origin"});return r.status});
    assert.equal(loggedOut,200);
    await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
    await login.waitFor({state:"visible"});
    await reg.waitFor({state:"visible"});
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    const signedIn=page.waitForResponse(r=>r.url()===base+"/api/auth/login"&&r.request().method()==="POST",{timeout:30000});
    await go.click();
    assert.equal((await signedIn).status(),200);
    await page.waitForFunction(async()=>{try{return (await fetch("/api/auth/me",{cache:"no-store"})).ok}catch{return false}},{},{timeout:30000});
    assert.equal(errors.length,0,"Unexpected browser script error");
    console.log("PUBLIC_REGISTRATION_LOGIN_LOGOUT_VERIFIED");
  }
}finally{await browser.close()}
