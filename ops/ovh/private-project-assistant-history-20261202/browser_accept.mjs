import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import {chromium} from "playwright-core";
import {server,patchPreview} from "./patch.mjs";
const require=createRequire(import.meta.url),base="https://app.liftorbit.app";
const live=process.env.PP_PRIVATE_CHAT_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
const shared="prj_qa_"+randomUUID().replaceAll("-","").slice(0,14),other=shared+"_other";
const credentials=()=>({email:"private-chat-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Disposable chat isolation QA"});
const a=credentials(),b=credentials();
const canary="chat-qa-"+randomUUID();
const fixture={
 scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T08:00:00",
 equipment:[{id:"M1",name:"QA press",kind:"press",capacity:100,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
 orders:[{id:"O1",quantity:20,area:20,unit:"m2",technical_process_id:"P",parameters:{color:"A"}}],
 employees:[{id:"E1",name:"QA employee",role:"operator",shift:"day"}],materials:[],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
 technical_processes:[{id:"P",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"}]}]}]
};
fixture.autoclaves=structuredClone(fixture.equipment);
const record=(id,name,legacy)=>({id,name,model:fixture,revision:1,createdAt:"2026-11-25T08:00:00Z",updatedAt:"2026-11-25T08:00:00Z",lastPlan:null,...(legacy?{messages:[{role:"user",text:"Legacy account A",at:"2026-11-25T08:00:00Z"},{role:"assistant",text:"Legacy reply A",at:"2026-11-25T08:01:00Z"}]}:{messages:[]})});
const key="prodplan.projects.v2",activeKey="prodplan.project.active.v2";
const routePath=id=>"/api/assistant-history?projectId="+encodeURIComponent(id);
const errors=[];
async function rawApi(page,path,method="GET",body,headers={}){
 const r=await page.request.fetch(base+path,{method,headers:{"Origin":base,"Content-Type":"application/json",...headers},...(body===undefined?{}:{data:JSON.stringify(body)})});
 let d=null;try{d=await r.json()}catch{}
 return {status:r.status(),data:d};
}
async function account(page,cred,rows){
 await page.goto(base,{waitUntil:"domcontentloaded",timeout:45000});
 const reg=await rawApi(page,"/api/auth/register","POST",cred);assert.equal(reg.status,200);
 const seed={storage:{[key]:JSON.stringify(rows),[activeKey]:shared}};
 assert.equal((await rawApi(page,"/api/db-storage","POST",seed)).status,200);
 const d=await rawApi(page,"/api/db-storage");
 assert.equal(d.status,200);
 assert.deepEqual(JSON.parse(d.data.storage[key]).map(p=>p.id),rows.map(p=>p.id));
 assert.equal(d.data.storage[activeKey],shared);
 console.log("PRIVATE_CHAT_NATIVE_PROJECT_STORAGE_PASS",JSON.stringify({projects:rows.length}));

}
async function setup(page){
 let preview=!live,token="",posts=[];
 page.on("pageerror",e=>errors.push(String(e).slice(0,200)));
 const original=async req=>{
  const headers={};for(const k of ["cookie","origin","content-type","accept","sec-fetch-site"])if(req.headers.has(k))headers[k]=req.headers.get(k);
  const r=await page.request.fetch(req.url,{method:req.method,headers,...(req.method==="GET"||req.method==="HEAD"?{}:{data:await req.text()})});
  const h=new Headers(r.headers());h.delete("content-encoding");h.delete("content-length");return new Response(await r.body(),{status:r.status(),headers:h});
 };
 const adapter=new Function("require","ppPrivateChatOriginalHandler","ppRequireSameOrigin","ppPrivateChatHtml",server+"\nreturn {handler:ppAuthenticatedHandler,session:ppChatSession};")(require,original,req=>req.headers.get("origin")===base,patchPreview);
 const fromRoute=async route=>{const r=route.request(),headers=await r.allHeaders();delete headers["content-length"];return new Request(r.url(),{method:r.method(),headers,...(r.method()==="GET"||r.method()==="HEAD"?{}:{body:r.postData()||""})})};
 const fulfill=async(route,res)=>route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
 await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text();
  if(html.includes('id="ppPrivateChatV1"')){
   preview=false;
   const match=html.match(/const SESSION="([a-f0-9]{64})"/);assert(match);token=match[1];
   return route.fulfill({response});
  }
  // Login HTML is deliberately left alone.
  if(!html.includes("const assistantState="))return route.fulfill({response});
  if(live){assert.fail("Production private chat script not installed")}
  token=adapter.session(await fromRoute(route));
  const out=patchPreview(html,token);assert.notEqual(out,html,"Authenticated chat preview must install");
  assert.equal(patchPreview(out,token),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.route("**/api/assistant-history?**",async route=>{
  if(!preview)return route.continue();
  await fulfill(route,await adapter.handler(await fromRoute(route)));
 });
 await page.route("**/api/db-storage",async route=>{
  if(!preview)return route.continue();
  await fulfill(route,await adapter.handler(await fromRoute(route)));
 });
 // Deterministic provider reply: no production/customer data or paid AI calls.
 // This still exercises the native sendChat, context payload and chat UI.
 await page.route("**/api/assistant",async route=>{
  const body=route.request().postDataJSON();const h=await route.request().allHeaders();
  assert.equal(h["x-pp-chat-session"],token,"Native assistant request must be bound to the current session");
  posts.push(body);
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,reply:"QA reply: "+body.message,mode:"read_only"})});
 });
 const boot=async id=>{
  await page.reload({waitUntil:"domcontentloaded",timeout:60000});
  await page.waitForFunction(()=>window.__PP_PRIVATE_CHAT_V1__?.version===1&&typeof model==="object"&&model?.orders?.length===1,null,{timeout:45000});
  const projects=page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/});
  if(await page.evaluate(()=>document.body.classList.contains("projects-mode"))){
   await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click({timeout:20000})
  }else if(await page.evaluate(()=>localStorage.getItem("prodplan.project.active.v2"))!==id){
   await projects.click();await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click({timeout:20000})
  }
  await page.waitForFunction(id=>window.__PP_PRIVATE_CHAT_V1__?.ready()===true&&window.__PP_PRIVATE_CHAT_V1__.project()===id,id,{timeout:45000});
  await page.locator("#ppAssistantNewChat").waitFor({state:"visible",timeout:20000});
 };
 const switchProject=async id=>{
  const projects=page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/});
  if(!await page.evaluate(()=>document.body.classList.contains("projects-mode")))await projects.click();
  await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click({timeout:20000});
  await page.waitForFunction(id=>window.__PP_PRIVATE_CHAT_V1__?.ready()&&window.__PP_PRIVATE_CHAT_V1__.project()===id,id,{timeout:45000});
 };
 const flush=()=>page.evaluate(()=>window.__PP_PRIVATE_CHAT_V1__.flush());
 const text=()=>page.locator("#messages").innerText();
 const say=async msg=>{
  await page.locator("#chatInput").fill(msg);await page.locator("#chatSend").click();
  await page.waitForFunction(msg=>document.getElementById("messages").textContent.includes("QA reply: "+msg),msg,{timeout:30000});
  await flush();
 };
 const history=async id=>page.evaluate(async({path,token})=>{
  const r=await fetch(path,{headers:{"X-PP-Chat-Session":token},cache:"no-store"});
  return {status:r.status,data:await r.json()};
 },{path:routePath(id),token});
 return {boot,switchProject,flush,text,say,history,posts,getToken:()=>token};
}
try{
 const ca=await browser.newContext({viewport:{width:1600,height:950}}),cb=await browser.newContext({viewport:{width:1600,height:950}});
 const pa=await ca.newPage(),pb=await cb.newPage();
 await account(pa,a,[record(shared,"Account A project",true),record(other,"A second project",false)]);
 await account(pb,b,[record(shared,"Account B project",false)]);
 const A=await setup(pa),B=await setup(pb);
 await A.boot(shared);await B.boot(shared);
 // Legacy import is confined to the explicitly owned project.
 assert.match(await A.text(),/Legacy account A/);await A.flush();
 assert.doesNotMatch(await B.text(),/Legacy account A|Legacy reply A/);
 const legacyChat=await pa.evaluate(()=>window.__PP_PRIVATE_CHAT_V1__.chat());
 await pa.locator("#ppAssistantNewChat").click();await A.flush();
 assert.doesNotMatch(await A.text(),/Legacy account A/);
 await A.say("A_FIRST_CHAT_PRIVATE");const firstChat=await pa.evaluate(()=>window.__PP_PRIVATE_CHAT_V1__.chat());
 assert.notEqual(firstChat,legacyChat);
 assert.deepEqual(A.posts.at(-1).history,[]);
 await pa.locator("#ppAssistantNewChat").click();await A.flush();await A.say("A_SECOND_CHAT_PRIVATE");
 assert.deepEqual(A.posts.at(-1).history,[]);
 assert.doesNotMatch(await A.text(),/A_FIRST_CHAT_PRIVATE/);
 await pa.locator("#ppAssistantChatHistory").selectOption(firstChat);await A.flush();
 assert.match(await A.text(),/A_FIRST_CHAT_PRIVATE/);assert.doesNotMatch(await A.text(),/A_SECOND_CHAT_PRIVATE/);
 await A.say("A_FIRST_CHAT_FOLLOWUP");
 assert.ok(A.posts.at(-1).history.some(m=>m.content==="A_FIRST_CHAT_PRIVATE"),"Only selected conversation context");
 assert.ok(!A.posts.at(-1).history.some(m=>m.content.includes("A_SECOND_CHAT_PRIVATE")));
 await A.switchProject(other);
 assert.doesNotMatch(await A.text(),/A_FIRST_CHAT_PRIVATE|A_SECOND_CHAT_PRIVATE|Legacy account A/);
 await A.say("A_OTHER_PROJECT_PRIVATE");
 assert.equal(A.posts.at(-1).viewContext.projectId,other);
 assert.deepEqual(A.posts.at(-1).history,[]);
 await A.switchProject(shared);
 assert.match(await A.text(),/A_FIRST_CHAT_PRIVATE/);assert.doesNotMatch(await A.text(),/A_OTHER_PROJECT_PRIVATE/);
 await B.say("B_ONLY_PRIVATE");
 assert.doesNotMatch(await B.text(),/A_FIRST_CHAT_PRIVATE|A_SECOND_CHAT_PRIVATE|Legacy account A/);
 const bHist=await B.history(shared);assert.equal(bHist.status,200);assert.match(bHist.data.history,/B_ONLY_PRIVATE/);assert.doesNotMatch(bHist.data.history,/A_FIRST_CHAT_PRIVATE/);
 const cross=await pb.evaluate(async({path,token})=>{const r=await fetch(path,{headers:{"X-PP-Chat-Session":token}});return r.status},{path:routePath(shared),token:A.getToken()});
 assert.equal(cross,401);
 const wrongWrite=await pb.evaluate(async token=>(await fetch("/api/assistant-history?session=1",{headers:{"X-PP-Chat-Session":token}})).status,A.getToken());
 assert.equal(wrongWrite,401);
 assert.equal((await B.history(other)).status,404);
 // Native model/storage writes must not erase the separate chat record.
 await pa.evaluate(async({key,shared})=>{
  const rows=JSON.parse(localStorage.getItem(key));rows.find(p=>p.id===shared).name="Account A project renamed";
  localStorage.setItem(key,JSON.stringify(rows));
  const r=await fetch("/api/db-storage",{cache:"no-store"});if(!r.ok)throw Error("native autosave failed");
 },{key,shared});
 const retained=await A.history(shared);assert.equal(retained.status,200);assert.match(retained.data.history,/A_FIRST_CHAT_PRIVATE/);assert.match(retained.data.history,/A_SECOND_CHAT_PRIVATE/);
 const models=await rawApi(pa,"/api/db-storage");assert.equal(models.status,200);
 const saved=JSON.parse(models.data.storage[key]);assert.equal(saved.length,2);assert.equal(saved.find(p=>p.id===shared).name,"Account A project renamed");assert.ok(saved.find(p=>p.id===shared).assistantChats.chats.length===3);
 for(const p of saved){assert.equal(p.model.orders.length,1);assert.equal(p.model.orders[0].id,"O1");assert.equal(p.lastPlan,null)}
 await A.boot(shared);assert.match(await A.text(),/A_FIRST_CHAT_PRIVATE/);
 // Log out and re-login with the SAME browser context as the other account.
 // This exercises real session cookies and persistence, not two local caches.
 const oldToken=A.getToken();
 assert.equal((await rawApi(pa,"/api/auth/logout","POST",{})).status,200);
 assert.equal((await rawApi(pa,"/api/auth/login","POST",b)).status,200);
 await A.boot(shared);
 assert.match(await A.text(),/B_ONLY_PRIVATE/);assert.doesNotMatch(await A.text(),/A_FIRST_CHAT_PRIVATE|Legacy account A/);
 const stale=await pa.evaluate(async({path,token})=>(await fetch(path,{headers:{"X-PP-Chat-Session":token}})).status,{path:routePath(shared),token:oldToken});
 assert.equal(stale,401);
 assert.equal((await rawApi(pa,"/api/auth/logout","POST",{})).status,200);
 assert.equal((await rawApi(pa,"/api/auth/login","POST",a)).status,200);
 await A.boot(shared);
 assert.match(await A.text(),/A_FIRST_CHAT_PRIVATE/);assert.doesNotMatch(await A.text(),/B_ONLY_PRIVATE/);
 assert.equal(await pa.locator("#ppAssistantChatHistory option").count(),3);
 assert.deepEqual(errors.filter(x=>/ppPrivateChat|ppAssistant|assistantState|CHAT_HISTORY/i.test(x)),[]);
 console.log("PRIVATE_PROJECT_CHAT_BROWSER_PASS",JSON.stringify({twoRealAccounts:true,sameProjectId:true,projectSwitch:true,newChat:true,archivedChats:true,reload:true,relogin:true,staleSessionRejected:true,modelPreserved:true,ordinaryAutosavePreserved:true,nativeSendContext:true}));
}finally{await browser.close()}
