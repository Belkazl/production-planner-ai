import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const root=process.argv[2];
const source=readFileSync(root+"/restart-optimizer-ui.js","utf8");
const start=source.indexOf(";(function ppGaQualityFloorV1(){");
const end=source.indexOf("\n})();",source.indexOf("window.__PP_GA_OBJECTIVE_FLOOR_V1__={",start));
assert(start>=0&&end>start,"actual UI comparator bounds");
const wrapper=source.slice(start,end+6);
const base={integrity_version:"resource-integrity-v1",valid:true,partial:false,duration_minutes:13340,batch_count:124,operator_wait_minutes:736278,machine_idle_minutes:154812,operations:[{order:"QA",equipment_ids:["E"]}],resume_state:{id:"old"}};
const good={...base,operator_wait_minutes:735483,machine_idle_minutes:154797,operations:[{order:"QA",equipment_ids:["E"],id:"improved"}],resume_state:{id:"new"}};
let result=good,deadline=0;
const project={id:"p",revision:1,model:{orders:[{id:"QA"}],equipment:[{id:"E"}]},lastPlan:base};
const storage={getItem:k=>k==="prodplan.project.active.v2"?"p":JSON.stringify([project])};
const win={location:{href:"https://app.liftorbit.app/"},__ppOptimizerObjectiveAtStart:"duration",__PP_ORDER_SHIP_BY_V1__:{compare:()=>deadline},fetch:async()=>new Response(JSON.stringify({ok:true,running:false,success:true,phase:"completed",result,best_preview:result}),{headers:{"content-type":"application/json"}})};
vm.runInNewContext(wrapper,{window:win,localStorage:storage,URL,Response,Headers,console});
async function fetchResult(){return (await (await win.fetch("/api/plan-progress")).json()).result}
assert.deepEqual(await fetchResult(),good,"equal deadline must retain full improved plan");
result={...good,operator_wait_minutes:736500};
assert.deepEqual((await fetchResult()).operations,base.operations,"reject a secondary regression");
result=good;deadline=1;
assert.deepEqual((await fetchResult()).operations,base.operations,"deadline regression remains rejected");
deadline=-1;assert.deepEqual(await fetchResult(),good);
deadline=null;assert.deepEqual(await fetchResult(),good);
const bridge=readFileSync(root+"/python-ga-upstream.mjs","utf8");
const a=bridge.indexOf("const previousResult=continuing&&current?.state==='completed'"),b=bridge.indexOf("const r=await call(principal,'/internal/jobs','POST',{model,options:args});",a);
assert(a>=0&&b>a);
const testBridge=new Function("continuing","current","modelKey","args","model","normalizeBatchGenome",bridge.slice(a,b)+"\nreturn args._pp_server_continuation_floor;");
const genome={version:1,order_sequence:["QA"],partitions:[{order_id:"QA",sizes:[1]}]};
const prior={...base,batch_genome:genome};
const job={state:"completed",modelKey:"same",result:prior};
const supplied={resume_plan:{batch_genome:genome},_pp_server_continuation_floor:{duration_minutes:1}};
const expected=Object.fromEntries(["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"].map(k=>[k,base[k]]));
assert.deepEqual(testBridge(true,job,"same",supplied,{},x=>x),expected);
const legacy={...prior};delete legacy.integrity_version;
assert.equal(testBridge(true,{...job,result:legacy},"same",{...supplied},{},x=>x),undefined,"A legacy unverified score cannot become the continuation floor");
project.lastPlan=legacy;result={...good,duration_minutes:base.duration_minutes+100};deadline=0;
assert.deepEqual(await fetchResult(),result,"A verified plan must replace a legacy unverified plan regardless of its old score");
project.lastPlan=base;result=good;
assert.equal(testBridge(false,job,"same",{...supplied},{},x=>x),undefined);
assert.equal(testBridge(true,job,"different",{...supplied},{},x=>x),undefined);
const d0=bridge.indexOf("/* PP_GA_SERVER_DEADLINE_BEST_V3 */");
const d1=bridge.indexOf("\n    function keepNativeIncumbent",d0);
assert(d0>=0&&d1>d0);
const rankSource=readFileSync(new URL("./rank.js",import.meta.url),"utf8");
const reject=new Function(rankSource+"\n"+bridge.slice(d0,d1)+"\nreturn compareNative;")();
const dated={start:"2026-12-04T08:00:00",orders:[{id:"A",ship_by:"2026-12-05T08:30"},{id:"B",ship_by:"2026-12-07T10:30"}]};
const p0={...base,duration_minutes:16232,operator_wait_minutes:1010098,machine_idle_minutes:195301,operations:[{order:"A",end_min:1000},{order:"B",end_min:3000}]};
const p1={...p0,operator_wait_minutes:1002769,machine_idle_minutes:195197};
const tradeoff={...p0,operator_wait_minutes:1002700,machine_idle_minutes:195500};
assert.equal(reject(p1,p0,"duration",dated,p0),false);
const legacyDated={...p0};delete legacyDated.integrity_version;
assert.equal(reject({...p1,duration_minutes:p0.duration_minutes+100},legacyDated,"duration",dated,legacyDated),false);
assert.equal(reject(legacyDated,p1,"duration",dated,p1),true);
assert.equal(reject(p0,p1,"duration",dated,p0),true);
assert.equal(reject(p1,tradeoff,"duration",dated,p0),false);
assert.equal(reject({...p1,duration_minutes:16231,operations:[{order:"A",end_min:1500},p0.operations[1]]},p0,"duration",dated,p0),true);
const datedFloor=testBridge(true,{...job,result:{...p0,batch_genome:genome}},"same",{...supplied},dated,x=>x);
assert.deepEqual(datedFloor.operations,[{order:"A",end_min:1000,phase:"process"},{order:"B",end_min:3000,phase:"process"}]);
// Locate the real parser by its unique patched body, independent of
// the legacy declaration syntax and parameter names. Evaluate its full
// declaration, not a reconstruction of its validation logic.
const parserMarker="// Maintain the legacy read-only API shape without promoting it to a verified plan.";
const marker=bridge.indexOf(parserMarker);
assert(marker>=0&&bridge.indexOf(parserMarker,marker+1)<0,"unique patched reader marker");
const declarations=[...bridge.slice(0,marker).matchAll(/(?:\b(?:async\s+)?function\s+ppReadCandidateMetrics\s*\([^)]*\)|\b(?:const|let|var)\s+ppReadCandidateMetrics\s*=\s*(?:(?:async\s+)?function(?:\s+[\w$]+)?\s*\([^)]*\)|(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>))\s*\{/g)];
assert.equal(declarations.length,1,"locate actual reader declaration: "+bridge.slice(Math.max(0,marker-550),marker));
const declaration=declarations[0],open=declaration.index+declaration[0].lastIndexOf("{");
let depth=1,close=open+1;
for(;close<bridge.length&&depth;close++){
 if(bridge[close]==="{")depth++;
 if(bridge[close]==="}")depth--;
}
assert.equal(depth,0,"balanced reader body");
assert(marker>open&&marker<close,"marker belongs to actual reader");
const parse=new Function(rankSource+"\n"+bridge.slice(declaration.index,close)+";\nreturn ppReadCandidateMetrics;")();
assert.equal(typeof parse,"function");
const raw={sequence:8,duration_minutes:16232,batch_count:124,operator_wait_minutes:1002769,machine_idle_minutes:195197};
const oldWire=parse(raw);
assert.equal(oldWire.sequence,8);
assert.equal(oldWire.verified_best,undefined);
assert.equal(oldWire.ship_by,undefined);
const summary={total:2,on_time:2,late:0,not_planned:0};
const checkedWire=parse({...raw,verified_best:true,ship_by:summary});
assert.deepEqual(checkedWire,{...oldWire,verified_best:true,ship_by:summary});
assert.equal(parse({...raw,verified_best:true,ship_by:{...summary,on_time:1}}),null);
assert.equal(parse({...raw,verified_best:false,ship_by:summary}),null);
assert(source.includes("PP_GA_UI_VERIFIED_METRICS_V3"));
console.log("GA_VERIFIED_METRIC_COMPATIBILITY_PASS");
console.log("GA_ACTUAL_UI_AND_TRUSTED_BRIDGE_REFERENCE_REGRESSION_PASS");

const core=new Function(rankSource+"\nreturn {ppPriorityRank,ppPriorityCompare,ppPriorityNormalize}")();
const keys=["deadlines","duration","cycles","wait","idle"];
const perms=xs=>xs.length?xs.flatMap(x=>perms(xs.filter(y=>y!==x)).map(rest=>[x,...rest])):[[]];
const short={...p0,duration_minutes:16231,operations:[{order:"A",end_min:1500},p0.operations[1]]};
for(const order of perms(keys)){
 const shorterWins=order.indexOf("duration")<order.indexOf("deadlines");
 assert.equal(core.ppPriorityCompare(short,p0,dated,order)<0,shorterWins);
 assert.equal(reject(short,p0,"duration",dated,p0,order),!shorterWins);
 assert.equal(reject(p0,short,"duration",dated,p0,order),shorterWins);
}
assert.equal(core.ppPriorityNormalize(["duration","wait","idle","cycles","cycles"]),null);
assert.deepEqual(parse({...raw,verified_best:true,ship_by:summary,optimization_priorities:keys}).optimization_priorities,keys);
assert(source.includes("PP_PRIORITY_UI_TRANSPORT_V1"));
assert(source.includes("window.__PP_PRIORITY_ORDER_V1__?.compare?.(candidate,prior)"));
const stop=readFileSync(root+"/stop-ui.js","utf8");
assert(stop.includes("PP_PRIORITY_STOP_RANK_V1")&&stop.includes("priorityStopCompare(a.plan,b.plan)"));
console.log("PP_PRIORITY_ACTUAL_BRIDGE_ALL_120_ORDERS_PASS");


// The real bridge can keep an earlier verified worker checkpoint when it
// ranks at least as well as the final result. Evidence must travel with it.
const keepStart=bridge.indexOf("function keepNativeIncumbent(",d1);
const keepEnd=bridge.indexOf("\n}\n",keepStart);
assert(keepStart>=0&&keepEnd>keepStart);
const keep=new Function("compareNative","sameConstraints",bridge.slice(keepStart,keepEnd+2)+"\nreturn keepNativeIncumbent;")(reject,()=>true);
const effective={...dated,technical_processes:[{id:"P"}]};
const context={model_key:"same",pin_key:"none"};
const native={version:"integrated-native-setup-v1-20261125",context};
const finished={...p1,_pp_native_schedule_v1:native,input_model:effective,resume_state:{version:2,batch_genome:{version:1,order_sequence:["A","B"],partitions:[{order_id:"A",sizes:[1]},{order_id:"B",sizes:[1]}]}},order_deadlines:[{order_id:"A",status:"on_time"}]};
const betterCheckpoint={...finished,duration_minutes:finished.duration_minutes-1,
 operations:[{order:"A",end_min:900},{order:"B",end_min:3000}],
 order_deadlines:[{order_id:"A",status:"on_time",completion_min:900}]};
const retained=keep(finished,betterCheckpoint,"duration","same",()=>true,dated,null,keys);
assert.equal(retained.duration_minutes,betterCheckpoint.duration_minutes);
assert.deepEqual(retained.operations,betterCheckpoint.operations);
assert.deepEqual(retained.input_model,effective);
assert.deepEqual(retained.order_deadlines,betterCheckpoint.order_deadlines);
assert.deepEqual(retained.resume_state,betterCheckpoint.resume_state);
const orderOnly={...betterCheckpoint,resume_state:{version:1,order_sequence:["A","B"]}};
assert.equal(keep(finished,orderOnly,"duration","same",()=>true,dated,null,keys),finished);
const missing={...betterCheckpoint};delete missing.input_model;
assert.equal(keep(finished,missing,"duration","same",()=>true,dated,null,keys),finished);
assert.equal(keep(finished,betterCheckpoint,"duration","different",()=>true,dated,null,keys),finished);
console.log("RESOURCE_INTEGRITY_RETAINED_PLAN_EVIDENCE_PASS");
