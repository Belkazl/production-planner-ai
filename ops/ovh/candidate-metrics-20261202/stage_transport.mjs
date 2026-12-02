import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

function once(s,a,b,label){
 assert.equal(s.split(a).length,2,"candidate metrics contract: "+label);
 return s.replace(a,()=>b);
}
function range(s,a,b,replacement,label){
 const i=s.indexOf(a),j=s.indexOf(b,i+a.length);
 assert(i>=0&&j>i&&s.indexOf(a,i+a.length)<0,"candidate metrics range: "+label);
 return s.slice(0,i)+replacement+s.slice(j);
}
export function readCandidateMetrics(raw){
 const keys=["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"];
 if(!raw||!Number.isSafeInteger(raw.sequence)||raw.sequence<1||
   !keys.every(k=>typeof raw[k]==="number"&&Number.isFinite(raw[k])&&raw[k]>=0)||
   !Number.isInteger(raw.batch_count))return null;
 return {sequence:raw.sequence,metrics:Object.fromEntries(keys.map(k=>[k,raw[k]]))};
}
export function patchBridge(source){
 assert(!source.includes("const ppReadCandidateMetrics="),"already installed");
 const helper="  const ppReadCandidateMetrics="+readCandidateMetrics.toString()+";\n";
 source=once(source,"  async function stream(req){",helper+"  async function stream(req){","stream owner");
 // Never request a full candidate or best snapshot on a timer for display.
 // Internal best checkpoints and terminal verification remain untouched.
 source=range(source,"        const sendPreview=async()=>{","        const task=(async()=>{",
   "        let lastMetricSequence=0;\n","old preview request");
 const timer=/^[ \t]*previewTimer=setInterval\(\(\)=>\{void sendPreview\(\)\},\d+\);\s*\n/m;
 assert(timer.test(source),"old preview timer");
 source=source.replace(timer,"");
 // The deployed SSE bridge also invokes its old preview routine immediately
 // after connecting. Remove the call as well as the periodic timer.
 source=source.replace(/^[ \t]*(?:(?:void|await)\s+)?sendPreview\(\);?[ \t]*\r?\n/gm,"");
 // Preserve compatibility with a revision that calls it inline. No request,
 // allocation, timer, or schedule can be produced by this retired routine.
 if(/\bsendPreview\s*\(/.test(source)){
  source=once(source,"        let lastMetricSequence=0;",
    "        let lastMetricSequence=0;\n        const sendPreview=async()=>{};","retired inline preview caller");
 }

 source=once(source,'                if(phase==="queued"||phase==="running"){',
   '                if(phase==="queued"||phase==="running"){\n'+
   '                  const metric=ppReadCandidateMetrics(data.candidate_metrics);\n'+
   '                  if(metric&&metric.sequence>lastMetricSequence){\n'+
   '                    lastMetricSequence=metric.sequence;\n'+
   '                    emit("candidate_metrics",{job_id:job.id,...metric});\n'+
   '                  }\n',"candidate event");
 // The normal authenticated polling fallback exposes only metrics while
 // running. Explicit Stop/confirmation reads may still obtain the verified
 // incumbent. Finished schedules continue through the existing contract.
 const anchor='candidate_preview:running?(state.candidate||null):null,';
 source=once(source,anchor,
   'candidate_preview:null,candidate_metrics:running?(()=>{const m=ppReadCandidateMetrics(status.candidate_metrics);return m?{job_id:state.id,...m}:null})():null,',
   "progress metrics fallback");
 // Preserve the installed incumbent expression (including newer checkpoint
 // guards), changing only its public visibility in the running-status result.
 const marker="candidate_preview:null,candidate_metrics:";
 const stop=source.indexOf(marker);
 assert(stop>=0&&source.indexOf(marker,stop+marker.length)<0,"unique candidate status");
 const key="best_preview:";
 const begin=source.lastIndexOf(key,stop);
 assert(begin>=0&&stop-begin<2000,"adjacent incumbent expression");
 const expr=source.slice(begin+key.length,stop).trim();
 assert(expr.endsWith(","),"incumbent property delimiter");
 const original=expr.slice(0,-1).trim();
 // A full expression may contain nested commas or multiple lines.
 // Compile without evaluating it to reject accidental adjacent properties.
 new Function("return ("+original+");");
 source=source.slice(0,begin)+
   'best_preview:running&&!["ppStopConfirm","ppForce"].some(k=>new URL(req.url).searchParams.has(k))?null:('+original+'),'+
   source.slice(stop);
 return source;
}
export function patchUI(source,ui){
 assert(!source.includes("function ppCandidateMetricsOnly()"),"already installed");
 const start=' stream.addEventListener("preview",e=>{';
 const end=' stream.addEventListener("complete",e=>{';
 source=range(source,start,end,
  ' stream.addEventListener("candidate_metrics",e=>{\n'+
  '  if(!active)return;\n'+
  '  let msg;try{msg=JSON.parse(e.data)}catch{return}\n'+
  '  if(jobId&&msg.job_id!==jobId)return;\n'+
  '  if(!jobId)jobId=msg.job_id;\n'+
  '  window.dispatchEvent(new CustomEvent("pp:candidate-metrics",{detail:msg}));\n'+
  ' });\n',"SSE candidate listener");
 // Disable the old automatic switch and its whole-document observer.
 const auto="(function ppAutomaticIntermediatePreviewV1(){";
 const i=source.indexOf(auto);
 if(i>=0){
  assert(source.indexOf(auto,i+auto.length)<0,"unique automatic preview owner");
  const j=source.indexOf("})();",i);
  assert(j>i,"automatic preview boundary");
  source=source.slice(0,i)+
   '(function ppAutomaticIntermediatePreviewV1(){window.__PP_AUTO_INTERMEDIATE_PREVIEW_V1__={installed:true,selected:"metrics",switches:0,refresh:()=>{}}})();'+source.slice(j+5);
 }else{
  // Later production UI revisions have removed the obsolete auto switch.
  // SSE no longer contains any schedule payload, so do not reintroduce it.
  assert(source.includes("function ppOneSseProgressAndGantt()"),"SSE owner required");
  console.log("CANDIDATE_METRICS_LEGACY_AUTO_SWITCH_ABSENT");
 }
 return source+"\n"+ui+"\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after,"stage_transport.mjs BEFORE AFTER");
 mkdirSync(after,{recursive:true});
 writeFileSync(resolve(after,"python-ga-upstream.mjs"),patchBridge(readFileSync(resolve(before,"python-ga-upstream.mjs"),"utf8")));
 writeFileSync(resolve(after,"restart-optimizer-ui.js"),patchUI(readFileSync(resolve(before,"restart-optimizer-ui.js"),"utf8"),readFileSync(new URL("./metrics_ui.js",import.meta.url),"utf8")));
 console.log("CANDIDATE_METRICS_TRANSPORT_STAGE_PASS");
}
