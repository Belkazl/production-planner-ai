import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import vm from "node:vm";

// Modify only the existing optimization depth owner. The optimizer, SSE,
// final-plan selection, stop and continuation transport stay unchanged.
export function depthRange(source){
 const marker="(function installOptimizerDepth(){";
 assert.equal(source.split(marker).length,2,"Exactly one native depth owner required");
 const start=source.indexOf(marker),end=source.indexOf("\n})();",start);
 assert(end>start,"Depth owner terminator missing");
 return [start,end+6];
}
export function depthOwner(source){const [a,b]=depthRange(source);return source.slice(a,b)}
export function patch(source){
 const [a,b]=depthRange(source),old=source.slice(a,b);
 assert(old.includes("quick:Object.freeze({generations:3,population:6})"),"Preserve Quick 3x6");
 assert(old.includes("standard:Object.freeze({generations:6,population:6})"),"Preserve Standard 6x6");
 if(old.includes("PP_THREE_DEPTH_PRESETS_V1")){
  assert(old.includes("thorough:Object.freeze({generations:12,population:6})"));
  assert(!/\bmaximum\s*:/.test(old),"Maximum must not remain a preset or label");
  return source;
 }
 const edits=[
  ['  thorough:Object.freeze({generations:180,population:48}),\n  maximum:Object.freeze({generations:360,population:64})',
   '  thorough:Object.freeze({generations:12,population:6}) // PP_THREE_DEPTH_PRESETS_V1'],
  ['  thorough:["Тщательная","Thorough"],\n  maximum:["Максимальная","Maximum"]',
   '  thorough:["Тщательная","Thorough"]'],
  [' const validMode=m=>Object.hasOwn(modes,m)?m:"standard";',
   ' const validMode=m=>m==="maximum"?"thorough":Object.hasOwn(modes,m)?m:"standard";'],
  ['      if(scope!==key||revision!==expectedRevision||!Object.hasOwn(modes,get.result))return;\n      selection=get.result;render();',
   '      if(scope!==key||revision!==expectedRevision||!(Object.hasOwn(modes,get.result)||get.result==="maximum"))return;\n      selection=validMode(get.result);render();']
 ];
 let next=old;
 for(const [from,to] of edits){
  assert.equal(next.split(from).length,2,"Unexpected depth source drift: "+from);
  next=next.replace(from,()=>to);
 }
 assert(!/\bmaximum\s*:/.test(next),"Maximum option or label still exists");
 let reverse=next;
 for(const [from,to] of [...edits].reverse())reverse=reverse.replace(to,()=>from);
 assert.equal(reverse,old,"Only four scoped depth changes permitted");
 new vm.Script(next);
 return source.slice(0,a)+next+source.slice(b);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after);
 const old=readFileSync(before,"utf8"),next=patch(old);
 assert.notEqual(next,old,"Expected new depth change");
 assert.equal(patch(next),next);
 new vm.Script(next);
 writeFileSync(after,next,{mode:0o600});
 console.log("THREE_DEPTH_EXACT_SOURCE_PASS");
}
