import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import vm from "node:vm";

// PP_TAB_OPTIMIZATION_PROGRESS_V1: the existing SSE meter is the sole
// source of truth. No new transport, timer, progress estimator or plan logic.
export function patch(source){
 const marker=";(function ppOneSseProgressAndGantt(){";
 assert.equal(source.split(marker).length,2,"SSE owner missing or duplicated");
 const pos=source.indexOf(marker);
 const end=source.indexOf("\n})();",pos);
 assert(end>pos,"SSE owner terminator missing");
 const original=source.slice(pos,end+6);
 assert(original.includes("one-native-ga-sse-no-client-status-poll"),"Expected approved SSE runtime");
 if(original.includes("function ppSyncOptimizationTitle()"))return source;
 function replace(text,a,b){
  assert.equal(text.split(a).length,2,"SSE source drift: "+a);
  return text.replace(a,()=>b);
 }
 const helper='function ppSyncOptimizationTitle(){\n'+
  ' const title=completed?"✓ 100% — LiftOrbit":active?Math.max(0,Math.min(99,Math.floor(percent)))+"% — LiftOrbit":"LiftOrbit";\n'+
  ' if(document.title!==title)document.title=title;\n'+
  '}\n';
 let next=replace(original,"function ensureMeter(){",helper+"function ensureMeter(){\n ppSyncOptimizationTitle();");
 next=replace(next,"hideFog();detachMeter();","hideFog();detachMeter();ppSyncOptimizationTitle();");
 new vm.Script(next);
 return source.slice(0,pos)+next+source.slice(end+6);
}

function unit(source){
 const next=patch(source);
 assert.notEqual(source,next);
 assert.equal(patch(next),next);
 const helper=next.match(/function ppSyncOptimizationTitle\(\)\{[\s\S]*?\n\}/)?.[0];
 assert(helper);
 const document={title:"LiftOrbit"};
 const ctx={document,active:false,completed:false,percent:0};
 vm.createContext(ctx);
 vm.runInContext(helper,ctx);
 const check=(active,completed,percent,title)=>{
  Object.assign(ctx,{active,completed,percent});ctx.ppSyncOptimizationTitle();assert.equal(document.title,title);
 };
 check(false,false,0,"LiftOrbit");
 check(true,false,0,"0% — LiftOrbit");
 check(true,false,67,"67% — LiftOrbit");
 check(true,false,100,"99% — LiftOrbit");
 check(false,true,100,"✓ 100% — LiftOrbit");
 check(false,false,0,"LiftOrbit");
 check(true,false,0,"0% — LiftOrbit");
 check(false,false,72,"LiftOrbit");
 console.log("TAB_PROGRESS_UNIT_PASS");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after);
 const source=readFileSync(before,"utf8");
 unit(source);
 writeFileSync(after,patch(source),{mode:0o600});
 console.log("TAB_PROGRESS_SOURCE_PASS");
}
