import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
function installPlanTabLabels(){
 if(window.__PP_PLAN_TAB_LABELS_V1__)return;
 const tabs=document.querySelector("#planView .tabs");
 if(!tabs)return;
 window.__PP_PLAN_TAB_LABELS_V1__=true;
 const labels=[
  {"Equipment Gantt":"Equipment","Гант оборудования":"Оборудование","Гантт оборудования":"Оборудование","Диаграмма Ганта оборудования":"Оборудование"},
  {"Employee Gantt":"Employee","Employees Gantt":"Employee","Гант сотрудников":"Сотрудники","Гантт сотрудников":"Сотрудники","Диаграмма Ганта сотрудников":"Сотрудники"}
 ];
 function rename(){
  for(let i=0;i<2;i++){
   const el=tabs.children[i];if(!el)continue;
   const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
   let node;
   while((node=walker.nextNode())){
    const old=node.nodeValue.trim(),next=labels[i][old];
    if(next&&typeof next==="string")node.nodeValue=node.nodeValue.replace(old,()=>next);
   }
  }
 }
 // The existing language switch can update the labels in place. Observe only
 // these six tab labels, not Gantt content, and never poll the document.
 let pending=false;
 new MutationObserver(()=>{
  if(pending)return;
  pending=true;queueMicrotask(()=>{pending=false;rename()});
 }).observe(tabs,{childList:true,subtree:true,characterData:true});
 rename();
}
function transform(html,script){
 if(typeof html!=="string"||html.includes('id="ppPlanTabLabelsScript"')||!html.includes('id="ppGanttOpenAiSdkStyle"'))return html;
 assertBody(html);
 return html.replace(/<\/body\s*>/i,()=>'<script id="ppPlanTabLabelsScript">('+script+')();</script></body>');
 function assertBody(value){if(!/<\/body\s*>/i.test(value))throw Error("Planning HTML body missing")}
}
export const patchPreview=html=>transform(html,installPlanTabLabels.toString());
export function patchSource(source){
 if(source.includes("/* PP_PLAN_TAB_LABELS_V1 */"))return source;
 assert(source.includes("PP_GANTT_OPENAI_SDK_V1"),"Existing Gantt surface missing");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppPlanTabLabelsOriginalHandler(req){")+"\n"+[
  "/* PP_PLAN_TAB_LABELS_V1 */",
  "const ppPlanTabLabelsJs="+JSON.stringify(installPlanTabLabels.toString())+";",
  "const ppPlanTabLabelsTransform="+transform.toString()+";",
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppPlanTabLabelsOriginalHandler(req);",
  ' if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppPlanTabLabelsTransform(html,ppPlanTabLabelsJs);",
  " const headers=new Headers(response.headers);",
  ' headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");',
  " return new Response(output,{status:response.status,statusText:response.statusText,headers});",
  "}",
  ""
 ].join("\n");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after);
 const src=readFileSync(before,"utf8"),out=patchSource(src);
 assert.equal(patchSource(out),out);
 const marker="__AUTH_BRIDGE_LITERAL_QA__";
 assert.equal(("/*prefix*/"+marker+"/*suffix*/").replace(marker,out),"/*prefix*/"+out+"/*suffix*/","Auth compiler must insert source literally");
 writeFileSync(after,out,{mode:0o600});
 console.log("PLAN_TAB_LABELS_SOURCE_PASS");
}
