import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const runtime=readFileSync(new URL("./runtime.js",import.meta.url),"utf8");
export function patchSource(source){
 if(source.includes("__PP_PLAN_EXCEL_V1__"))return source;
 assert(source.includes("ppOptimizerStartOver")&&source.includes("PP_FRESH_RESET_TRANSPORT_V1"),"Current optimizer runtime is required");
 return source+"\n"+runtime+"\n";
}
export function patchPreview(html){
 if(typeof html!=="string"||html.includes("__PP_PLAN_EXCEL_V1__"))return html;
 const re=/(<script\b[^>]*id=["']pp-restart-optimizer-ui["'][^>]*>)([\s\S]*?)(<\/script\s*>)/i;
 if(!re.test(html))return html;
 return html.replace(re,(_,a,s,b)=>a+patchSource(s)+b);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [from,to]=process.argv.slice(2);assert(from&&to);
 writeFileSync(to,patchSource(readFileSync(from,"utf8")),{mode:0o600});
 console.log("PLAN_EXCEL_EXPORT_PATCH_PASS");
}
