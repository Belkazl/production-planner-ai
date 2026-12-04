import assert from "node:assert/strict";
import vm from "node:vm";
import {createHash,webcrypto} from "node:crypto";
import {patch,client} from "./patch.mjs";
const mockSource='function ppVerifyLogin(){return true;} function ppRequireSameOrigin(req){return req.headers.get("origin")==="https://app.liftorbit.app"} function ppSecureSessionKey(req){return "account-scope-only"} async function ppAuthenticatedHandler(req){return next(req)}';
const patched=patch(mockSource);
assert.equal(patch(patched),patched);
async function fixture(secret=true){
 const sent=[];let reply;
 const ctx=vm.createContext({
  next:()=>reply,Buffer,URL,Request,Response,Headers,AbortSignal,console,
  require(name){if(name==="node:fs")return {readFileSync(){if(!secret)throw Error("absent");return "synthetic_mock_secret"}};if(name==="node:crypto")return {createHash};throw Error("unexpected require")},
  fetch:async(url,init)=>{sent.push({url:String(url),data:JSON.parse(init.body)});return new Response(null,{status:204})}
 });
 vm.runInContext(patched,ctx);
 const invoke=async(path,data,{method="POST",status=200,consent=true,cross=false,marker,html=false}={})=>{
  const headers={"sec-fetch-site":cross?"cross-site":"same-origin",origin:"https://app.liftorbit.app",cookie:"auth_session=never-send-this; _ga=GA1.2.12345.67890; _ga_4907YG5CNY=GS2.1.s12345$o1"};
  if(consent)headers["X-LiftOrbit-GA4-Consent"]="v1:999.888:777";
  if(marker)headers["X-LiftOrbit-GA4-Project"]=marker;
  const req=new Request("https://app.liftorbit.app"+path,{method,headers});
  reply=new Response(html?data:JSON.stringify(data),{status,headers:{"content-type":html?"text/html":"application/json","content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'"}});
  const res=await ctx.ppAuthenticatedHandler(req);
  const output=await res.text();
  await new Promise(resolve=>setTimeout(resolve,10));
  if(!html)assert.equal(output,JSON.stringify(data),"Original API response must remain byte-identical");
  return output;
 };
 return {invoke,sent};
}
const off=await fixture(false);
assert(!((await off.invoke("/",'<html><head></head><body id="loginPanel"></body></html>',{method:"GET",html:true})).includes("lo-ga4-planner-runtime")));
await off.invoke("/api/auth/register",{ok:true});
assert.equal(off.sent.length,0);
const on=await fixture();
const page=await on.invoke("/",'<html><head></head><body id="loginPanel"></body></html>',{method:"GET",html:true});
assert(page.includes("lo-ga4-planner-runtime")&&!page.includes("synthetic_mock_secret")&&!page.includes("googletagmanager.com"));
await on.invoke("/api/auth/register",{ok:true},{consent:false});
await on.invoke("/api/auth/register",{ok:true},{cross:true});
await on.invoke("/api/auth/register",{ok:false},{status:400});
assert.equal(on.sent.length,0);
await on.invoke("/api/auth/register",{ok:true,private:"never-send-this"});
const marker="12345678-1234-1234-1234-123456789012:1";
await on.invoke("/api/db-storage",{ok:false},{marker});
await on.invoke("/api/db-storage",{ok:true},{marker});
await on.invoke("/api/db-storage",{ok:true},{marker});
await on.invoke("/api/db-storage",{ok:true});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-a",joined:false},{status:202});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-a",joined:true},{status:202});
await on.invoke("/api/plan-progress?ppNoCache=1",{ok:true,running:false,success:false,phase:"cancelled",job_id:"job-a"},{method:"GET"});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-b",joined:false},{status:202});
const result={ok:true,running:false,success:true,phase:"completed",job_id:"job-b",result:{valid:true,operations:[{private:"never-send-this"}]}};
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET",consent:false});
await on.invoke("/api/plan-progress?ppNoCache=1",{...result,job_id:"other-job"},{method:"GET"});
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET"});
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET"});
assert.deepEqual(on.sent.map(x=>x.data.events[0].name),["sign_up","project_created","optimization_started","optimization_started","optimization_completed"]);
for(const {url,data} of on.sent){
 assert(url.startsWith("https://region1.google-analytics.com/mp/collect?"));
 assert.equal(data.client_id,"12345.67890");assert.equal(data.events[0].params.session_id,"GS2.1.s12345$o1");
 assert(!/never-send-this|account-scope-only|job-[ab]|synthetic_mock_secret/.test(JSON.stringify(data)));
 assert.deepEqual(Object.keys(data).sort(),["client_id","consent","events"]);
 assert.equal(data.consent.ad_personalization,"DENIED");
}
assert.equal(on.sent[1].data.events[0].params.first_project,1);
async function browserFixture(choice){
 const calls=[],listeners={},storage=new Map(),sessionStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 if(choice)sessionStorage.setItem("liftorbit-analytics-choice-v1",JSON.stringify({choice,until:Date.now()+86400000,...(choice==="yes"?{id:"123.456"}:{})}));
 const window={fetch:async(input,init)=>{calls.push({input,headers:new Headers(init?.headers)});return new Response(JSON.stringify({ok:true}))},addEventListener(){}};
 const doc={readyState:"loading",addEventListener:(k,v)=>listeners[k]=v};
 vm.runInNewContext(client,{window,document:doc,location:{origin:"https://app.liftorbit.app",href:"https://app.liftorbit.app/"},sessionStorage,localStorage:{getItem:()=>"[]",setItem(){throw Error("Account storage must never be written")}},indexedDB:{open(){throw Error("unavailable")}},crypto:webcrypto,URL,Request,Response,Headers,Uint32Array,Date,JSON});
 await new Promise(resolve=>setTimeout(resolve,10));
 await window.fetch("/api/auth/register",{method:"POST"});
 await window.fetch("/api/assistant",{method:"POST"});
 await window.fetch("https://example.com/api/auth/register",{method:"POST"});
 listeners.click({isTrusted:true,target:{closest:()=>true}});
 await window.fetch("/api/db-storage",{method:"POST",body:JSON.stringify({storage:{"prodplan.projects.v2":JSON.stringify([{id:"first-private-project"}])}})});
 return calls;
}
for(const choice of [null,"no"]){const c=await browserFixture(choice);assert(c.every(x=>!x.headers.has("X-LiftOrbit-GA4-Consent")))}
const c=await browserFixture("yes");
assert(c[0].headers.has("X-LiftOrbit-GA4-Consent"));
assert(!c[1].headers.has("X-LiftOrbit-GA4-Consent")&&!c[2].headers.has("X-LiftOrbit-GA4-Consent"));
assert.match(c[3].headers.get("X-LiftOrbit-GA4-Project"),/^[a-f0-9-]{36}:1$/);
console.log("GA4_PLANNER_UNIT_PASS");
