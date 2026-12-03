import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

export function compareNative(candidate,prior,objective){
 const keys={duration:"duration_minutes",wait:"operator_wait_minutes",idle:"machine_idle_minutes",cycles:"batch_count"};
 const key=keys[objective];if(!key)return false;
 const a=Number(candidate?.[key]),b=Number(prior?.[key]);
 if(!Number.isFinite(a))return true;
 if(!Number.isFinite(b))return false;
 const EPS=0.01;
 if(a>b+EPS)return true;
 if(a<b-EPS)return false;
 const secondary={
  duration:["operator_wait_minutes","machine_idle_minutes","batch_count"],
  wait:["duration_minutes","machine_idle_minutes","batch_count"],
  idle:["duration_minutes","operator_wait_minutes","batch_count"],
  cycles:["duration_minutes","operator_wait_minutes","machine_idle_minutes"]
 }[objective]||[];
 let improved=false;
 for(const metric of secondary){
  const x=Number(candidate?.[metric]),y=Number(prior?.[metric]);
  if(!Number.isFinite(x)||!Number.isFinite(y))continue;
  if(x>y+EPS)return true;
  if(x<y-EPS)improved=true;
 }
 return !improved;
}

export function patchSource(source){
 if(typeof source!=="string")throw Error("GA bridge source must be text");
 if(source.includes("PP_GA_SECONDARY_TIEBREAK_V1"))return source;
 const compareAnchor="const compareNative=(candidate,prior,objective)=>{";
 assert.equal(source.split(compareAnchor).length,2,"Native objective comparator anchor drift");
 const compareEnd=source.indexOf("};\n  function keepNativeIncumbent",source.indexOf(compareAnchor));
 assert(compareEnd>0,"Native objective comparator end anchor drift");
 source=source.slice(0,source.indexOf(compareAnchor))+
  "const compareNative="+compareNative.toString()+";\n  "+
  source.slice(compareEnd+3);

 const rememberStart="const rememberWorkerBest = (raw,model,state) => {";
 const rememberEnd="\n  const publicCheckpoint =";
 assert.equal(source.split(rememberStart).length,2,"Verified best checkpoint anchor drift");
 const rs=source.indexOf(rememberStart),re=source.indexOf(rememberEnd,rs);
 assert(re>rs,"Verified best checkpoint end anchor drift");
 const remember=[
  "const rememberWorkerBest = (raw,model,state) => {",
  "    const checked=verifiedWorkerCheckpoint(raw,model);",
  "    if(checked){",
  "      const objective=checked?._pp_native_schedule_v1?.context?.objective||state.best?._pp_native_schedule_v1?.context?.objective||'duration';",
  "      if(!state.best||!compareNative(checked,state.best,objective))state.best=checked;",
  "      return true;",
  "    }",
  "    // Backwards compatibility: show an incomplete-but-owned progress preview,",
  "    // but never promote it to a verified terminal fallback.",
  "    const ordinary=publicPlan(raw,model);",
  "    if(owned(ordinary,model)){",
  "      if(state.best?._pp_verified_checkpoint_v1!==true)state.best=ordinary;",
  "      return true;",
  "    }",
  "    return false;",
  "  };"
 ].join("\n");
 source=source.slice(0,rs)+remember+source.slice(re);

 const candidateOld=/(const liveCandidate\s*=\s*publicPlan\(((?:status|data)\.candidate_preview)(?:,\s*model)?\);\s*)if\(owned\(liveCandidate,model\)\)state\.candidate=liveCandidate;/g;
 assert.match(source,candidateOld,"Candidate promotion anchor drift");
 const candidateNew=[
  "if(owned(liveCandidate,model)){",
  "        state.candidate=liveCandidate;",
  "        const checkedCandidate=verifiedWorkerCheckpoint(status.candidate_preview,model);",
  "        if(checkedCandidate){",
  "          const objective=checkedCandidate?._pp_native_schedule_v1?.context?.objective||state.best?._pp_native_schedule_v1?.context?.objective||'duration';",
  "          if(!state.best||!compareNative(checkedCandidate,state.best,objective)){",
  "            state.best=checkedCandidate;",
  "            console.info('PP_GA_SECONDARY_TIEBREAK_PROMOTED',{objective,duration_minutes:checkedCandidate.duration_minutes,operator_wait_minutes:checkedCandidate.operator_wait_minutes,machine_idle_minutes:checkedCandidate.machine_idle_minutes,batch_count:checkedCandidate.batch_count});",
  "          }",
  "        }",
  "      }"
 ].join("\n");
 source=source.replace(candidateOld,(_,prefix,preview)=>prefix+candidateNew.replace("status.candidate_preview",preview));

 const stopOld="const stoppedBest=checkedChoice(r.body.best_preview)||checkedChoice(job.best);";
 assert.equal(source.split(stopOld).length,2,"Stopped best selection anchor drift");
 const stopNew=[
  "const localBest=checkedChoice(job.best),remoteBest=checkedChoice(r.body.best_preview);",
  "      const stopObjective=remoteBest?._pp_native_schedule_v1?.context?.objective||localBest?._pp_native_schedule_v1?.context?.objective||'duration';",
  "      let stoppedBest=!localBest?remoteBest:!remoteBest?localBest:compareNative(remoteBest,localBest,stopObjective)?localBest:remoteBest;"
 ].join("\n");
 source=source.replace(stopOld,stopNew);
 const variantOld="if(checked)stoppedVariants.push({plan:publicChoice(checked)});";
 assert.equal(source.split(variantOld).length,2,"Stopped variants selection anchor drift");
 const variantNew=[
  "if(checked){",
  "          stoppedVariants.push({plan:publicChoice(checked)});",
  "          if(!stoppedBest||!compareNative(checked,stoppedBest,stopObjective))stoppedBest=checked;",
  "        }"
 ].join("\n");
 source=source.replace(variantOld,variantNew);

 const marker="/* PP_GA_SECONDARY_TIEBREAK_V1: primary objective first; Pareto-safe secondary metrics on ties. */\n";
 const anchor="const sameConstraints=";
 assert.equal(source.split(anchor).length,2,"Native schedule comparator insertion anchor drift");
 source=source.replace(anchor,marker+anchor);
 return source;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2);assert(input&&output);
 const before=readFileSync(input,"utf8"),after=patchSource(before);
 writeFileSync(output,after,{mode:0o600});
 console.log("GA_SECONDARY_TIEBREAK_PATCH_PASS");
}