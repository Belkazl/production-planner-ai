import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright-core";
import {patch,depthOwner} from "./presets.mjs";
const input=readFileSync(process.argv[2]||new URL("./reference-depth.js.txt",import.meta.url),"utf8");
const candidate=patch(input),owner=depthOwner(candidate);
assert.equal(patch(candidate),candidate);
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
const ctx=await browser.newContext({locale:"en-US"});
const page=await ctx.newPage(),errors=[];
page.on("pageerror",e=>errors.push(String(e)));
const base="https://liftorbit.test/";
const fixture='<!doctype html><html lang="en"><head><title>LiftOrbit</title></head><body><select id="ppLanguageSelect"><option value="en">English</option><option value="ru">Русский</option></select><div id="planView"><div class="toolbar"></div></div></body></html>';
await page.route(base+"**",route=>route.fulfill({contentType:"text/html",body:fixture}));
const ready=()=>page.waitForFunction(()=>window.__PP_OPTIMIZER_DEPTH__?.installed&&document.getElementById("ppOptimizerDepthSelect"));
async function mount(project,legacy=null){
 await page.goto(base);
 await page.evaluate(({project,legacy})=>{
  window.qaProject=project;window.qaRunning=false;window.qaPosts=[];
  window.currentProject=()=>window.qaProject;
  window.isBusy=()=>window.qaRunning;
  window.__PP_STOP_DEBUG__=()=>({running:window.qaRunning});
  window.fetch=async (input,init)=>{window.qaPosts.push({url:input,method:init?.method,body:JSON.parse(init?.body||"{}")});return Response.json({ok:true})};
  if(legacy!==null)sessionStorage.setItem("pp.optimizer.depth.v1."+project,legacy);
 },{project,legacy});
 await page.addScriptTag({content:owner});
 await ready();
}
try{
 await mount("qa");
 const select=page.locator("#ppOptimizerDepthSelect");
 const keys=()=>select.locator("option").evaluateAll(es=>es.map(e=>e.value));
 assert.deepEqual(await keys(),["quick","standard","thorough"]);
 assert.deepEqual(await select.locator("option").allTextContents(),["Quick","Standard · recommended","Thorough"]);
 assert.equal(await select.inputValue(),"standard");
 for(const [mode,generations] of [["quick",3],["standard",6],["thorough",12]]){
  await select.selectOption(mode);
  await page.evaluate(async()=>{
   window.qaRunning=true;
   window.dispatchEvent(new Event("pp:optimizer-started"));
   await fetch("/api/plan",{method:"POST",body:JSON.stringify({objective:"duration",continue:false,unchanged:"sentinel"})});
  });
  const result=await page.evaluate(()=>({config:window.__PP_OPTIMIZER_DEPTH__.get(),post:window.qaPosts.at(-1),blocked:window.__PP_OPTIMIZER_DEPTH__.set("quick")}));
  assert.equal(result.config.mode,mode);assert.equal(result.config.generations,generations);assert.equal(result.config.population,6);
  assert.equal(result.config.disabled,true);assert.equal(result.blocked,false);
  assert.deepEqual(result.post.body,{objective:"duration",continue:false,unchanged:"sentinel",generations,population:6});
  await page.evaluate(()=>{window.qaRunning=false;window.dispatchEvent(new Event("pp:optimizer-finished"))});
 }
 await mount("qa");
 assert.equal(await select.inputValue(),"thorough","Persisted selection after reload");
 await mount("old-maximum","maximum");
 assert.equal(await select.inputValue(),"thorough","Legacy maximum migrates to highest remaining mode");
 assert.deepEqual(await keys(),["quick","standard","thorough"]);
 await page.evaluate(async()=>{
  const open=indexedDB.open("prodplan-ui-preferences",1);
  await new Promise((resolve,reject)=>{
   open.onupgradeneeded=()=>{if(!open.result.objectStoreNames.contains("settings"))open.result.createObjectStore("settings")};
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction("settings","readwrite");
    tx.objectStore("settings").put("maximum","optimizer-depth:legacy-db");
    tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)};
   };
  });
 });
 await mount("legacy-db");
 await page.waitForFunction(()=>window.__PP_OPTIMIZER_DEPTH__.get().mode==="thorough");
 assert.equal(await select.inputValue(),"thorough","Legacy IndexedDB mode migrates");
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.evaluate(()=>window.dispatchEvent(new Event("pp:language-changed")));
 assert.deepEqual(await select.locator("option").allTextContents(),["Быстрая","Стандартная · рекомендуется","Тщательная"]);
 assert.match(await page.locator("#ppOptimizerDepthDetail").textContent(),/12 поколений/);
 assert.equal(await page.evaluate(()=>window.__PP_OPTIMIZER_DEPTH__.set("maximum")),true);
 assert.equal(await select.inputValue(),"thorough");
 assert.deepEqual(errors,[]);
 console.log("THREE_DEPTH_BROWSER_PASS quick=3x6 standard=6x6 thorough=12x6 migration=pass payloads=pass");
}finally{await browser.close()}
