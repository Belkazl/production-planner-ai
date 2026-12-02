import {createPythonGAUpstream} from "../../../new/python-ga-upstream.mjs";
import assert from "node:assert/strict";
const jobId="a".repeat(32),principal="one-account";
import {readFileSync} from "node:fs";
const fixture=JSON.parse(readFileSync(process.env.RUNNER_TEMP+"/candidate-metrics-fixture.json","utf8"));
const {model,plan}=fixture;
assert.equal(plan.valid,true);
assert.ok(model.orders.length===2);
const fields=["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"];
const first={sequence:1,...Object.fromEntries(fields.map(k=>[k,Number(plan[k])]))};
assert.ok(fields.every(k=>Number.isFinite(first[k])&&first[k]>=0));
const worse={...first,sequence:2,duration_minutes:first.duration_minutes+30,batch_count:first.batch_count+1,operator_wait_minutes:first.operator_wait_minutes+20,machine_idle_minutes:first.machine_idle_minutes+40};
let state="queued", seq=0,controller=null,readStatus=0,starts=0;
const send=(phase,pct)=>{
 if(!controller)return;
 state=phase;
 controller.enqueue(new TextEncoder().encode(
  "id: "+seq+"\nevent: progress\ndata: "+
  JSON.stringify({job_id:jobId,seq:seq++,status:phase,progress:pct,
   running:phase==="running",stage:phase==="running"?"optimizing":phase,candidate_metrics:phase==="running"?(pct<50?first:worse):null})+
  "\n\n"));
 if(phase==="completed")controller.close();
};
const fakeFetch=async(url,opt)=>{
 const u=new URL(url);
 if(u.pathname==="/internal/jobs"&&opt?.method==="POST"){
  starts++;return Response.json({job_id:jobId},{status:202});
 }
 if(u.pathname==="/internal/jobs/"+jobId+"/events"){
  return new Response(new ReadableStream({start(c){
   controller=c;
   send("queued",0);
   setTimeout(()=>send("running",31),140);
   setTimeout(()=>send("running",73),4200);
   setTimeout(()=>send("completed",100),5250);
  }}),{headers:{"content-type":"text/event-stream"}});
 }
 if(u.pathname==="/internal/jobs/"+jobId){
  readStatus++;
  return Response.json({
   job_id:jobId,status:state,progress:state==="completed"?100:state==="queued"?0:73,
   stage:state==="completed"?"completed":"optimizing",
   best_preview:plan,candidate_preview:null,candidate_metrics:state==="running"?worse:null,
   result:state==="completed"?plan:undefined,error:null
  });
 }
 throw Error("UNEXPECTED_FAKE_WORKER_ROUTE_"+u.pathname);
};
const store=new Map();
const upstream=createPythonGAUpstream({
 enabled:true,origin:"http://ga-worker.railway.internal:8080",token:"x".repeat(80),
 upstreamUrl:req=>req.url,sessionKey:async()=>principal,
 verifyLogin:async()=>true,readAccountModel:async()=>model,
 hashModel:()=> "model-hash-1",checkPlan:()=>true,
 stateStore:{
  load:async principal=>store.get(principal)||null,
  save:async(principal,state)=>store.set(principal,{job_id:state.id,
   model_hash:state.modelKey,status:state.state,best_preview:state.best,
   result:state.result,progress:state.progress,resume_state:state.resume_state})
 },
 fetchImpl:fakeFetch
});
const base="https://app.liftorbit.app";
// The browser opens its single SSE connection BEFORE the account POST
// has created a worker job. It must receive HTTP 200, not repeated 409s.
const sse=await upstream.fetch(new Request(base+"/api/plan-events",{method:"GET"}));
const idle=await upstream.fetch(new Request(base+"/api/plan-progress",{method:"GET"}));
assert.equal(idle.status,200);
const idleData=await idle.json();
assert.equal(idleData.running,false,"a connected SSE stream is not itself a running optimizer");
assert.equal(starts,0,"initial progress must not create a job");
assert.equal(sse.status,200);
assert.match(sse.headers.get("content-type"),/text\/event-stream/);
const start=await upstream.fetch(new Request(base+"/api/plan",{
 method:"POST",headers:{"content-type":"application/json"}
}),{body:JSON.stringify({__pp_async_start:true,generations:100,population:50})});
assert.equal(start.status,202);
assert.equal(starts,1);
const reader=sse.body.getReader(),decoder=new TextDecoder();
let buffer="",seen=[],deadline=Date.now()+12500;
while(Date.now()<deadline){
 const {value,done}=await reader.read();
 if(done)break;
 buffer+=decoder.decode(value,{stream:true});
 let index;
 while((index=buffer.indexOf("\n\n"))>=0){
  const frame=buffer.slice(0,index),lines=frame.split("\n");
  buffer=buffer.slice(index+2);
  const type=lines.find(x=>x.startsWith("event: "))?.slice(7);
  const data=lines.find(x=>x.startsWith("data: "))?.slice(6);
  if(type&&data){
   const event=JSON.parse(data);
   seen.push({type,data:event});
   if(type==="candidate_metrics"&&event.sequence===1){
    const status=await upstream.fetch(new Request(base+"/api/plan-progress",{method:"GET"}));
    assert.equal(status.status,200);
    const running=await status.json();
    assert.equal(running.running,true);
    assert.equal(running.job_id,jobId);
    assert.equal(running.candidate_preview,null);
    assert.equal(running.best_preview,null);
    assert.equal(running.result,null);
    assert.equal(running.candidate_metrics.job_id,jobId);
    assert.deepEqual(Object.keys(running.candidate_metrics.metrics).sort(),[...fields].sort());
    assert.equal(starts,1,"status requests do not create an extra optimizer");
    console.log("CANDIDATE_METRICS_REST_RUNNING_PASS");
   }
  }
 }
}
console.log("SSE_EARLY_STREAM_AUDIT",JSON.stringify({events:seen.map(x=>({type:x.type,percent:x.data?.percent,reason:x.data?.reason,ops:x.data?.plan?.operations?.length})),readStatus,state,starts}));
const statuses=seen.filter(x=>x.type==="progress").map(x=>x.data.percent);
const candidates=seen.filter(x=>x.type==="candidate_metrics");
const complete=seen.filter(x=>x.type==="complete");
assert.ok(statuses.includes(0)&&statuses.includes(31)&&statuses.includes(73));
assert.equal(statuses.at(-1),100);
assert.equal(complete.length,1);
assert.equal(complete[0].data.verified,true);
assert.equal(seen.filter(x=>x.type==="preview").length,0,"no intermediate Gantt traffic");
assert.deepEqual(candidates.map(x=>x.data.sequence),[1,2],"both distinct candidates, including worse");
assert.deepEqual(candidates.map(x=>x.data.metrics.duration_minutes),[first.duration_minutes,worse.duration_minutes]);
for(const {data} of candidates){
 assert.equal(data.job_id,jobId);
 assert.deepEqual(Object.keys(data).sort(),["job_id","metrics","sequence"]);
 assert.deepEqual(Object.keys(data.metrics).sort(),["batch_count","duration_minutes","machine_idle_minutes","operator_wait_minutes"]);
 assert.ok(Buffer.byteLength(JSON.stringify(data))<300);
}
const all=seen.map(x=>x.type);
assert.ok(all.indexOf("candidate_metrics")<all.indexOf("complete"));
const terminal=await upstream.fetch(new Request(base+"/api/plan-progress",{method:"GET"}));
assert.equal(terminal.status,200);
const full=await terminal.json();
assert.equal(full.success,true);
const setup=r=>r.is_setup===true||r.phase==="setup"||r.type==="setup";
const identities=p=>(p.operations||[]).filter(r=>!setup(r)).map(r=>[r.order,r.batch_id??r.batch,r.operation_id,r.start_min,r.end_min]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
assert.deepEqual(identities(full.result),identities(plan),"verified production operations unchanged");
assert.equal(full.result.duration_minutes,plan.duration_minutes);
assert.equal(full.result.batch_count,plan.batch_count);
const transitions=p=>new Set([...(p.operations||[]),...(p.generic_operations||[]),...(p.setup_operations||[])].filter(setup).map(r=>JSON.stringify([r.equipment_ids,r.start_min,r.end_min]))).size;
assert.ok(transitions(plan)>0);
assert.equal(transitions(full.result),transitions(plan),"all verified changeovers preserved");
console.log("CANDIDATE_METRICS_SSE_WORSE_CANDIDATE_AND_VERIFIED_FINAL_PASS",JSON.stringify({types:all,percent:statuses,candidates:candidates.map(x=>x.data.metrics),workerStatusReads:readStatus}));
