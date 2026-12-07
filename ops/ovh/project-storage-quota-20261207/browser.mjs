import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { patchHtml } from "./patch.mjs";

const preview=process.argv.includes("--preview");
const base="https://app.liftorbit.app/";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
try{
  const context=await browser.newContext();
  const checked=await context.request.get(new URL("/api/auth/me",base).href);
  assert.equal(checked.status(),401,"fresh account must not already be authenticated");
  const uid=randomUUID(), email="project-quota-qa-"+uid+"@liftorbit.invalid";
  const signup=await context.request.post(new URL("/api/auth/register",base).href,{headers:{Origin:new URL(base).origin,"Sec-Fetch-Site":"same-origin",Accept:"application/json"},data:{email,password:randomBytes(24).toString("base64url"),company:"Disposable project storage QA"}});
  assert.equal(signup.status(),200,"disposable QA registration");
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e).split("\n")[0].slice(0,160)));
  if(preview)await page.route(base,async route=>{
    if(!route.request().isNavigationRequest())return route.continue();
    const response=await route.fetch(),html=await response.text();
    const patched=patchHtml(html);
    assert(patched.includes("PP_PROJECT_QUOTA_CACHE_V1"),"live authenticated shim matches patch");
    const headers=response.headers();
    delete headers["content-length"];delete headers["content-encoding"];
    await route.fulfill({response,headers,body:patched});
  });
  const fixture={id:"quota-"+uid,name:"Synthetic quota QA",revision:1,history:[],savedPlans:[],qaOnly:"x".repeat(6*1024*1024)};
  const baseline={id:"baseline-"+uid,name:"Unchanged project",revision:9,history:[],savedPlans:[]};
  const key="prodplan.projects.v2",payload=JSON.stringify([baseline,fixture]);
  const check=async function({fixtureId,baselineId,storeKey,revision}){
    const read=await fetch("/api/db-storage",{cache:"no-store"});
    if(!read.ok)throw Error("PROJECT_QUOTA_DB_READ_"+read.status);
    const server=await read.json();
    const arr=JSON.parse(server.storage[storeKey]);
    const client=JSON.parse(localStorage.getItem(storeKey));
    const a=arr.find(x=>x.id===fixtureId),b=client.find(x=>x.id===fixtureId),old=arr.find(x=>x.id===baselineId);
    return {match:a?.qaOnly?.length===6291456 && b?.qaOnly?.length===6291456 && a?.revision===revision && b?.revision===revision && old?.revision===9};
  };
  await page.goto(base,{waitUntil:"domcontentloaded",timeout:45000});
  assert((await page.locator("#db-persistence-shim").textContent()).includes("PP_PROJECT_QUOTA_CACHE_V1"));
  const nativeThrows=await page.evaluate(()=>{
    try{sessionStorage.setItem("quota-check","x".repeat(6*1024*1024));sessionStorage.removeItem("quota-check");return false;}
    catch(e){return e.name==="QuotaExceededError";}
  });
  assert(nativeThrows,"test browser must enforce Web Storage quota");
  await page.evaluate(({key,payload})=>localStorage.setItem(key,payload),{key,payload});
  const first=await page.evaluate(check,{fixtureId:fixture.id,baselineId:baseline.id,storeKey:key,revision:1});
  assert(first.match,"authenticated DB and current page must retain large data and other projects");
  await page.reload({waitUntil:"domcontentloaded",timeout:45000});
  const second=await page.evaluate(check,{fixtureId:fixture.id,baselineId:baseline.id,storeKey:key,revision:1});
  assert(second.match,"large project must hydrate after reload");
  await page.evaluate(({id,key})=>{const a=JSON.parse(localStorage.getItem(key));a.find(x=>x.id===id).revision=2;localStorage.setItem(key,JSON.stringify(a));},{id:fixture.id,key});
  const last=await page.evaluate(check,{fixtureId:fixture.id,baselineId:baseline.id,storeKey:key,revision:2});
  assert(last.match,"subsequent change must still be durably saved");
  assert(!errors.some(x=>/QuotaExceededError/.test(x)),"page errors must not report a write quota exception");
  await page.evaluate(()=>fetch("/api/auth/logout",{method:"POST"}));
  console.log("PROJECT_QUOTA_BROWSER_PERSISTENCE_PASS",JSON.stringify({preview,bytes:payload.length,reloaded:true,anotherProjectPreserved:true}));
}finally{await browser.close();}
