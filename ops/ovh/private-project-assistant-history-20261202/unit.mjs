import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {server} from "./patch.mjs";
const require=createRequire(import.meta.url);
const accounts=new Map([["session=A",{storage:{"prodplan.projects.v2":JSON.stringify([{id:"same",chatHtml:'<div class="bubble me">Legacy A</div>'},{id:"only-A"}]),canary:"a"}}],["session=B",{storage:{"prodplan.projects.v2":JSON.stringify([{id:"same"}]),canary:"b"}}]]);
let assistantCalls=0;
const original=async req=>{
 const account=accounts.get(req.headers.get("cookie")),path=new URL(req.url).pathname;
 if(!account)return Response.json({ok:false,error:"authentication_required"},{status:401});
 if(path==="/api/db-storage"){
  if(req.method==="POST"){const body=await req.json();account.storage=structuredClone(body.storage);return Response.json({ok:true})}
  return Response.json(account)
 }
 if(path==="/api/assistant"){assistantCalls++;return Response.json({ok:true,reply:"Test"})}
 return new Response("ok");
};
const {handler,session}=new Function("require","ppPrivateChatOriginalHandler","ppRequireSameOrigin","ppPrivateChatHtml",server+"\nreturn {handler:ppAuthenticatedHandler,session:ppChatSession};")(require,original,req=>req.headers.get("origin")==="https://app.liftorbit.app",html=>html);
const make=(cookie,path,method="GET",body,token,origin="https://app.liftorbit.app")=>{
 const url="https://app.liftorbit.app"+path;
 const req=new Request(url,{method,headers:{cookie,origin,"content-type":"application/json","sec-fetch-site":"same-origin"},...(body?{body:JSON.stringify(body)}:{})});
 req.headers.set("x-pp-chat-session",token??session(req));return req;
};
const path="/api/assistant-history?projectId=same";
const tokenA=session(make("session=A",path));
const tokenB=session(make("session=B",path));
const call=async(...args)=>{const r=await handler(make(...args));return {status:r.status,body:await r.json()}};
const a=await call("session=A",path);
assert.equal(a.status,200);assert.equal(a.body.history,null);assert.match(a.body.legacy,/Legacy A/);
const b=await call("session=B",path);assert.equal(b.body.legacy,null);
const text=JSON.stringify({version:1,active:"x",chats:[{id:"x",title:"A only",createdAt:"",messages:[{role:"user",content:"A only",at:""}]}]});
const write={projectId:"same",expected:a.body.etag,history:text};
assert.equal((await call("session=A",path,"POST",write)).status,405);
const snapshot=structuredClone(accounts.get("session=A").storage);
const projects=JSON.parse(snapshot["prodplan.projects.v2"]);
projects[0].assistantChats=JSON.parse(text);
snapshot["prodplan.projects.v2"]=JSON.stringify(projects);
assert.equal((await call("session=A","/api/db-storage","POST",{storage:snapshot},tokenA)).status,200);
assert.equal((await call("session=B",path)).body.history,null);
assert.equal((await call("session=B","/api/assistant-history?projectId=only-A")).status,404);
assert.equal((await call("session=B",path,"GET",undefined,tokenA)).status,401);
assert.equal((await call("session=B",path,"POST",write,tokenA)).status,401);
assert.equal((await call("session=B","/api/db-storage","POST",{storage:snapshot},tokenA)).status,401);
assert.equal((await call("session=A",path,"POST",write,tokenA,"https://other.invalid")).status,405);
assert.equal((await call("session=A","/api/assistant","POST",{},tokenB)).status,401);
assert.equal(assistantCalls,0);
assert.equal((await call("session=A","/api/assistant","POST",{},tokenA)).status,200);
assert.equal(assistantCalls,1);
const planner=await call("session=A","/api/db-storage");
assert.equal(planner.body.storage.canary,"a");assert.equal(planner.body.storage["pp.assistant.chats.v1.same"],undefined);
assert.equal(JSON.stringify(JSON.parse(planner.body.storage["prodplan.projects.v2"])[0].assistantChats),text);
assert.equal((await call("session=A",path)).body.history,text);
assert.equal((await call("session=B",path)).body.history,null);
console.log("PRIVATE_CHAT_SERVER_ISOLATION_PASS",JSON.stringify({sameProjectId:true,crossAccountRead:false,crossAccountWrite:false,staleSessionRejected:true,independentStorageWriteRejected:true,nativeStoragePreserved:true,legacyScoped:true}));
