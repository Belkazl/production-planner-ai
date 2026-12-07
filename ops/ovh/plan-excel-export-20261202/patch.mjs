import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const runtime=["shortage.js","shortage-ui.js","runtime.js"].map(f=>readFileSync(new URL("./"+f,import.meta.url),"utf8")).join("\n");
export function patchSource(source){
 if(source.includes("PP_PLAN_EXCEL_SHORTAGE_V3"))return source;
 if(source.includes("__PP_PLAN_EXCEL_V1__")){
  // Replace only the installed Excel IIFE, not any later optimizer/UI patches.
  const marker=";(function ppPlanExcelExport(){";
  assert.equal(source.split(marker).length,2,"Existing Excel module missing or duplicated");
  const a=source.indexOf(marker);
  const tail='if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();\n})();';
  const b=source.indexOf(tail,a);
  assert(b>a,"Existing Excel module terminator drift");
  return source.slice(0,a)+runtime+source.slice(b+tail.length);
 }
 assert(source.includes("ppOptimizerStartOver")&&source.includes("PP_FRESH_RESET_TRANSPORT_V1"),"Current optimizer runtime is required");
 return source+"\n"+runtime+"\n";
}
export function patchPreview(html){
 if(typeof html!=="string"||html.includes("PP_PLAN_EXCEL_SHORTAGE_V3"))return html;
 const re=/(<script\b[^>]*id=["']pp-restart-optimizer-ui["'][^>]*>)([\s\S]*?)(<\/script\s*>)/i;
 if(!re.test(html))return html;
 return html.replace(re,(_,a,s,b)=>a+patchSource(s)+b);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [from,to]=process.argv.slice(2);assert(from&&to);
 writeFileSync(to,patchSource(readFileSync(from,"utf8")),{mode:0o600});
 console.log("PLAN_EXCEL_EXPORT_PATCH_PASS");
}
