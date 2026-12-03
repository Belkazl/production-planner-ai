import assert from "node:assert/strict";
import {compareNative,patchSource} from "./patch-ga.mjs";
const base={duration_minutes:1000,operator_wait_minutes:100,machine_idle_minutes:250,batch_count:42};
const sameDurationBetterIdle={...base,machine_idle_minutes:220};
const sameDurationWorseIdle={...base,machine_idle_minutes:270};
const sameDurationBetterAndWorse={...base,machine_idle_minutes:220,operator_wait_minutes:105};
assert.equal(compareNative(sameDurationBetterIdle,base,"duration"),false,"equal duration + lower idle must promote");
assert.equal(compareNative(sameDurationWorseIdle,base,"duration"),true,"equal duration + higher idle must preserve incumbent");
assert.equal(compareNative(sameDurationBetterAndWorse,base,"duration"),true,"a secondary regression blocks promotion");
assert.equal(compareNative({...base,duration_minutes:999},base,"duration"),false,"strict primary improvement always wins");
assert.equal(compareNative({...base,duration_minutes:1001,machine_idle_minutes:1},base,"duration"),true,"primary regression is never traded for secondary improvement");
assert.equal(compareNative({...base,duration_minutes:1000.005,machine_idle_minutes:220},base,"duration"),false,"sub-0.01 minute primary noise is treated as equal");
assert.equal(compareNative({...base,duration_minutes:1000.02,machine_idle_minutes:220},base,"duration"),true,"primary difference above display precision is respected");
assert.equal(compareNative({...base,duration_minutes:1000,machine_idle_minutes:250,operator_wait_minutes:100,batch_count:42},base,"duration"),true,"identical metrics do not replace incumbent");
assert.equal(compareNative({...base,duration_minutes:1000,machine_idle_minutes:220},base,"balanced"),false,"balanced objective remains unchanged");
assert.equal(compareNative({...base,duration_minutes:NaN,machine_idle_minutes:1},base,"duration"),true,"missing candidate primary metric fails closed");

const fixture=[
 "const compareNative=(candidate,prior,objective)=>{const keys={duration:'duration_minutes'};return false;};",
 "  function keepNativeIncumbent(candidate,prior,objective,modelKey,owns){if(!candidate)return prior;return candidate;}",
 "const sameConstraints=()=>true;",
 "const rememberWorkerBest = (raw,model,state) => {const checked=verifiedWorkerCheckpoint(raw,model);if(checked){state.best=checked;return true}return false;};",
 "  const publicCheckpoint = (plan,model) => plan;",
 "    if(data.candidate_preview){const liveCandidate=publicPlan(data.candidate_preview);if(owned(liveCandidate,model))state.candidate=liveCandidate;}",
 "    if(status.best_preview){if(!rememberWorkerBest(status.best_preview,model,state))console.warn('discard')}",
 "    if(status.candidate_preview){const liveCandidate=publicPlan(status.candidate_preview,model);if(owned(liveCandidate,model))state.candidate=liveCandidate;else{state.candidate=null;}}",
 "      const stoppedBest=checkedChoice(r.body.best_preview)||checkedChoice(job.best);",
 "      const stoppedVariants=[];",
 "      for(const row of (Array.isArray(r.body.variants)?r.body.variants:[]).slice(0,30)){",
 "        const checked=checkedChoice(row?.plan||row);",
 "        if(checked)stoppedVariants.push({plan:publicChoice(checked)});",
 "      }"
].join("\n");
const patched=patchSource(fixture);
assert.ok(patched.includes("PP_GA_SECONDARY_TIEBREAK_V1"));
assert.ok(patched.includes("PP_GA_SECONDARY_TIEBREAK_PROMOTED"));
assert.ok(patched.includes("verifiedWorkerCheckpoint(data.candidate_preview,model)"));
assert.ok(patched.includes("verifiedWorkerCheckpoint(status.candidate_preview,model)"));
assert.ok(patched.includes("let stoppedBest="));
assert.ok(patched.includes("if(!stoppedBest||!compareNative(checked,stoppedBest,stopObjective))"));
assert.equal(patchSource(patched),patched,"GA bridge patch must be idempotent");
console.log("GA_SECONDARY_TIEBREAK_UNIT_PASS");
