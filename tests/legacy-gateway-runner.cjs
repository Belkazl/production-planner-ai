// Test-only local historical gateway. Never contact an external upstream.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const {spawn,spawnSync}=require("node:child_process");
const {once}=require("node:events");
const path=require("node:path");
const fixture=fs.readFileSync(path.join(__dirname,"fixtures/legacy-gateway-upstream.html"));
const build=()=>{for(const file of ["build-bridge.ts","feature-stop.ts","gantt-details.ts","order-accordion.ts"]){const r=spawnSync("bun",["run",file],{stdio:"inherit"});assert.equal(r.status,0,"build "+file);}};
const listen=async server=>{server.listen(0,"127.0.0.1");await once(server,"listening");return server.address().port};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const task=process.argv[2];assert(["orders","gantt","inspect","runtime"].includes(task),"unknown QA task");
 if(process.argv[3]!=="--built")build();
 const upstream=http.createServer((req,res)=>{
  if(req.method==="GET"&&req.url==="/"){res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(fixture);return}
  // The fixture is read-only. Unexpected requests must not proxy elsewhere.
  res.writeHead(404,{"content-type":"application/json"});res.end(JSON.stringify({ok:false,error:"unexpected_fixture_request"}));
 });
 let gateway;
 try{
  const upstreamPort=await listen(upstream);
  const reservation=http.createServer();const port=await listen(reservation);await new Promise(r=>reservation.close(r));
  const upstreamUrl="http://127.0.0.1:"+upstreamPort;
  const origin="http://127.0.0.1:"+port;
  const env={...process.env,PORT:String(port),APS_UPSTREAM:upstreamUrl};
  gateway=spawn("bun",["run","index.ts"],{env,stdio:"inherit"});
  let ready=false;
  for(let i=0;i<60;i++){
   assert.equal(gateway.exitCode,null,"local gateway exited");
   try{const h=await fetch(origin+"/__bridge_health",{signal:AbortSignal.timeout(1000)});const j=await h.json();if(h.ok&&j.ok){assert.equal(j.upstream,upstreamUrl);ready=true;break}}catch(e){if(e.code==="ERR_ASSERTION")throw e}
   await sleep(250);
  }
  assert(ready,"local gateway failed readiness");
  // Exercise the historical progress, Gantt, stop and order injection paths.
  // Unrelated upstream HTML transforms require a retired application and
  // are intentionally outside this component-contract fixture's scope.
  const url=origin+"/?ppOptGuard=off&ppStrict=off&ppMotion=off&ppEquipFix=off&ppPoll=off&ppKpi=off";
  const res=await fetch(url,{signal:AbortSignal.timeout(10000)});assert.equal(res.status,200);
  const html=await res.text();
  for(const marker of ["ppRealOptProgressV1","ppStopOptimizationV1","pp-gantt-operation-details-script","pp-order-stacked-accordion","ppGanttToolV2","__ppOperation=o","__ppMaterialEvent"])assert(html.includes(marker),"missing injected asset "+marker);
  if(task==="runtime"||task==="inspect")fs.writeFileSync("/tmp/ga-gantt.html",html);
  if(task!=="runtime"){
   const script={orders:"tests/order-layout-browser.cjs",gantt:"tests/gantt-browser.cjs",inspect:"tools/inspect-order-layout.cjs"}[task];
   const child=spawn(process.execPath,[script],{stdio:"inherit",env:{...process.env,PP_QA_URL:url}});
   const [code]=await once(child,"exit");assert.equal(code,0,task+" browser regression");
  }
  console.log("LOCAL_LEGACY_GATEWAY_QA_PASS",task);
 }finally{
  if(gateway&&gateway.exitCode===null){gateway.kill("SIGTERM");await Promise.race([once(gateway,"exit"),sleep(3000)]);if(gateway.exitCode===null)gateway.kill("SIGKILL")}
  upstream.closeAllConnections();await new Promise(r=>upstream.close(r));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
