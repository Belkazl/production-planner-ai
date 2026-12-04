import assert from "node:assert/strict";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {patch,oldClient,oldServer,client,server} from "./patch.mjs";
const fixtureSource='function ppRequireSameOrigin(req){return req.headers.get("origin")==="https://app.liftorbit.app"} function ppSecureSessionKey(){return "synthetic-private-account"} async function loGa4OriginalAuthenticatedHandler(req){return next(req)}\nconst LO_GA4_CLIENT_BASE64='+JSON.stringify(Buffer.from(oldClient).toString("base64"))+';\n'+oldServer;
const patched=patch(fixtureSource);
assert.equal(patch(patched),patched);
assert(patched.includes(Buffer.from(client).toString("base64")));
assert(patched.includes(server));
assert.throws(()=>patch(fixtureSource.replace('const loGa4Jobs=new Map(),loGa4Seen=new Map();','const loGa4Jobs = new Map(),loGa4Seen=new Map();')),/anchor drift/);
async function fixture(secret=true){
 const sent=[];let reply;
 const ctx=vm.createContext({
  next:()=>reply,Buffer,URL,Request,Response,Headers,AbortSignal,console,
  require(name){if(name==="node:fs")return {readFileSync(){if(!secret)throw Error("absent");return "synthetic_mock_secret"}};if(name==="node:crypto")return {createHash};throw Error("unexpected require")},
  fetch:async(url,init)=>{sent.push({url:String(url),data:JSON.parse(init.body)});return new Response(null,{status:204})}
 });
 vm.runInContext(patched,ctx);
 const invoke=async(path,data,{method="POST",status=200,consent=true,cross=false,marker,page=false,ms=0,nonce="12345678-1234-1234-1234-123456789012",html=false,cookie=true}={})=>{
  const headers={"sec-fetch-site":cross?"cross-site":"same-origin",origin:"https://app.liftorbit.app",cookie:cookie?"auth_session=never-send-this; _ga=GA1.2.12345.67890; _ga_4907YG5CNY=GS2.1.s12345$o1":"auth_session=never-send-this"};
  if(consent)headers["X-LiftOrbit-GA4-Consent"]="v1:999.888:777";
  if(ms!==null)headers["X-LiftOrbit-GA4-Engagement"]=nonce+":"+ms;
  if(marker)headers["X-LiftOrbit-GA4-Project"]=marker;
  if(page)headers["X-LiftOrbit-GA4-Pageview"]="1";
  reply=new Response(html?data:JSON.stringify(data),{status,headers:{"content-type":html?"text/html":"application/json","content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'"}});
  const res=await ctx.ppAuthenticatedHandler(new Request("https://app.liftorbit.app"+path,{method,headers}));
  const output=await res.text();
  await new Promise(resolve=>setTimeout(resolve,10));
  if(!html)assert.equal(output,JSON.stringify(data),"Original API response must remain byte-identical");
  assert.equal(res.status,status);
  return output;
 };
 return {invoke,sent};
}
const off=await fixture(false);
await off.invoke("/api/auth/register",{ok:true},{ms:300});
assert.equal(off.sent.length,0);
const on=await fixture();
const page=await on.invoke("/",'<html><head></head><body id="loginPanel"></body></html>',{method:"GET",html:true});
assert(page.includes("LIFTORBIT_GA4_ENGAGEMENT_V2")&&!page.includes("synthetic_mock_secret")&&!page.includes("googletagmanager.com"));
await on.invoke("/api/auth/me",{error:"authentication_required"},{method:"GET",status:401,page:true,consent:false,ms:1000});
await on.invoke("/api/auth/me",{error:"unavailable"},{method:"GET",status:503,page:true,ms:1000});
await on.invoke("/api/auth/me",{ok:true},{method:"GET",page:false,ms:1000});
await on.invoke("/api/auth/register",{ok:true},{consent:false,ms:200});
await on.invoke("/api/auth/register",{ok:true},{cross:true,ms:200});
await on.invoke("/api/auth/register",{ok:false},{status:400,ms:200});
assert.equal(on.sent.length,0);
await on.invoke("/api/auth/me",{error:"authentication_required"},{method:"GET",status:401,page:true,ms:1200});
await on.invoke("/api/auth/me",{error:"authentication_required"},{method:"GET",status:401,page:true,ms:1500});
await on.invoke("/api/auth/register",{ok:true,private:"never-send-this"},{ms:4300});
const marker="12345678-1234-1234-1234-123456789012:1";
await on.invoke("/api/db-storage",{ok:false},{marker,ms:4500});
await on.invoke("/api/db-storage",{ok:true},{marker,ms:5000});
await on.invoke("/api/db-storage",{ok:true},{marker,ms:5100});
await on.invoke("/api/db-storage",{ok:true},{ms:5200});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-a",joined:false},{status:202,ms:6500});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-a",joined:true},{status:202,ms:6600});
await on.invoke("/api/plan-progress?ppNoCache=1",{ok:true,running:false,success:false,phase:"cancelled",job_id:"job-a"},{method:"GET",ms:8000});
await on.invoke("/api/plan",{ok:true,started:true,job_id:"job-b",joined:false},{status:202,ms:9000});
const result={ok:true,running:false,success:true,phase:"completed",job_id:"job-b",result:{valid:true,operations:[{private:"never-send-this"}]}};
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET",consent:false,ms:9500});
await on.invoke("/api/plan-progress?ppNoCache=1",{...result,job_id:"other-job"},{method:"GET",ms:9700});
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET",ms:10000});
await on.invoke("/api/plan-progress?ppNoCache=1",result,{method:"GET",ms:11000});
assert.deepEqual(on.sent.map(x=>x.data.events[0].name),["page_view","sign_up","project_created","optimization_started","optimization_started","optimization_completed"]);
assert.deepEqual(on.sent.map(x=>x.data.events[0].params.engagement_time_msec),[1200,3100,700,1500,2500,1000]);
for(const {url,data} of on.sent){
 assert(url.startsWith("https://region1.google-analytics.com/mp/collect?"));
 assert.equal(data.client_id,"12345.67890");assert.equal(data.events[0].params.session_id,"GS2.1.s12345$o1");
 assert(!/never-send-this|synthetic-private-account|job-[ab]|synthetic_mock_secret|12345678-1234-1234-1234-123456789012/.test(JSON.stringify(data)));
 assert.deepEqual(Object.keys(data).sort(),["client_id","consent","events"]);
 assert.equal(data.consent.ad_personalization,"DENIED");
}
assert.equal(on.sent[2].data.events[0].params.first_project,1);
await on.invoke("/api/auth/register",{ok:true},{ms:9800});
assert.equal(on.sent.at(-1).data.events[0].params.engagement_time_msec,0,"Out-of-order responses must not double-count");
await on.invoke("/api/auth/register",{ok:true},{ms:null,cookie:false});
assert.equal(on.sent.at(-1).data.events[0].params.session_id,"777");
assert.equal(on.sent.at(-1).data.events[0].params.engagement_time_msec,undefined);
console.log("GA4_ENGAGEMENT_UNIT_PASS");
