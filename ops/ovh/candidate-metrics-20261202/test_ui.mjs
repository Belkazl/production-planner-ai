import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {readCandidateMetrics} from "./stage_transport.mjs";
const code=readFileSync(new URL("./metrics_ui.js",import.meta.url),"utf8");
const mkClass=()=>{const s=new Set();return {add:(...x)=>x.forEach(k=>s.add(k)),remove:(...x)=>x.forEach(k=>s.delete(k)),contains:k=>s.has(k)}};
const ids=["durDelta","cyclesDelta","waitDelta","idleDelta"];
const nodes=Object.fromEntries(ids.map(k=>[k,{textContent:"",classList:mkClass()}]));
const baseline={valid:true,operations:[{order:"A"}],duration_minutes:13340,batch_count:124,operator_wait_minutes:737863,machine_idle_minutes:154947};
let p={id:"P",revision:1,lastPlan:baseline,model:{orders:[{id:"A"}]}};
let paints=0,renders=0,display;
const world={console,Intl,URL,Response,document:{
 documentElement:{lang:"en",classList:mkClass()},head:{appendChild(){}},
 createElement:()=>({}),getElementById:k=>nodes[k]||null,querySelector:()=>null
 },localStorage:{getItem:k=>k==="prodplan.project.active.v2"?p.id:JSON.stringify([p])},
 location:{href:"https://app.liftorbit.app/",origin:"https://app.liftorbit.app"},
 addEventListener(){},fetch:async()=>Response.json({ok:true}),
 renderKpisWithDelta(m){renders++;display=m},renderPlan(){paints++}
};
world.window=world;
const originalFetch=world.fetch;
vm.runInContext(code,vm.createContext(world));
assert.equal(world.fetch,originalFetch,'candidate rendering must not modify the native startup transport');
const api=world.__PP_CANDIDATE_METRICS_V1__,job="a".repeat(32);
api.start();
const metrics={duration_minutes:13000,batch_count:128,operator_wait_minutes:750000,machine_idle_minutes:148000};
assert(api.receive({job_id:job,sequence:1,metrics}));
assert.equal(nodes.durDelta.textContent,"−340 min (−2.55%)");
assert.equal(nodes.cyclesDelta.textContent,"+4 cycles (+3.23%)");
assert.equal(nodes.waitDelta.textContent,"+12137 min (+1.64%)");
assert.equal(nodes.idleDelta.textContent,"−6947 min (−4.48%)");
assert(nodes.cyclesDelta.classList.contains("pp-candidate-bad"));
assert(nodes.durDelta.classList.contains("pp-candidate-good"));
assert(!api.receive({job_id:job,sequence:1,metrics}),"duplicate");
assert(!api.receive({job_id:"b".repeat(32),sequence:2,metrics}),"foreign job");
assert(api.receive({job_id:job,sequence:2,metrics:{...metrics,duration_minutes:14000}}));
assert.equal(nodes.durDelta.textContent,"+660 min (+4.95%)");
assert.equal(display.duration_minutes,14000);
assert.equal(p.lastPlan.duration_minutes,13340);
assert.equal(paints,0);
p={...p,revision:2};
assert(!api.receive({job_id:job,sequence:3,metrics}),"changed model");
api.clear();p={...p,lastPlan:null};
api.start();
const zero={duration_minutes:100,batch_count:4,operator_wait_minutes:0,machine_idle_minutes:0};
assert(api.receive({job_id:"c".repeat(32),sequence:1,metrics:zero}));
assert.equal(nodes.waitDelta.textContent,"0 min (0%)");
assert(api.receive({job_id:"c".repeat(32),sequence:2,metrics:{...zero,operator_wait_minutes:5}}));
assert.equal(nodes.waitDelta.textContent,"+5 min (—)");
assert(!api.receive({job_id:"c".repeat(32),sequence:3,metrics:{...zero,duration_minutes:NaN}}));
assert.equal(paints,0);
assert.deepEqual(Object.keys(readCandidateMetrics({sequence:1,...metrics,operations:[{}]}).metrics),Object.keys(metrics));
assert.equal(readCandidateMetrics({sequence:1,...metrics,batch_count:-1}),null);
console.log("CANDIDATE_METRICS_UI_DELTA_WORSE_FIXED_BASELINE_ZERO_AND_NO_GANTT_PASS",JSON.stringify({renders,paints}));
