import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
// Integrate with the existing translation pass instead of competing with
// its MutationObserver. No new polling, observers, or tab event listeners.
function translatePlanTab(parent,node,lang){
 const tab=parent.closest("#planView .tabs > div");
 if(!tab)return false;
 const index=Array.prototype.indexOf.call(tab.parentElement.children,tab);
 if(index!==0&&index!==1)return false;
 const wanted=lang==="ru"?["Оборудование","Сотрудники"][index]:["Equipment","Employee"][index];
 if(tab.textContent.trim()!==wanted){
  // Keep the original tab element, markup, selection classes and handlers.
  const walk=document.createTreeWalker(tab,NodeFilter.SHOW_TEXT);
  const nodes=[];
  let t;
  while((t=walk.nextNode())){
   if(!t.parentElement?.closest("svg,script,style")&&t.nodeValue.trim())nodes.push(t);
  }
  if(nodes.length){
   if(nodes[0].nodeValue!==wanted)nodes[0].nodeValue=wanted;
   for(const extra of nodes.slice(1))extra.nodeValue="";
  }
 }
 return true;
}
function transform(html,translate){
 if(typeof html!=="string"||html.includes("PP_PLAN_TAB_LABELS_NATIVE_V2")||!html.includes('id="ppGanttOpenAiSdkStyle"'))return html;
 const matches=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>/\bid=["']ppLanguageUiJs["']/.test(m[1]));
 if(matches.length!==1)throw Error("Native localization script missing");
 const match=matches[0],source=match[2];
 const anchor=' if(parent.closest("#messages")&&!String(node.nodeValue||"").trim().startsWith("Демо «"))return;';
 if(source.split(anchor).length!==2)throw Error("Native text translation anchor drift");
 const addition="\n /* PP_PLAN_TAB_LABELS_NATIVE_V2 */\n if(("+translate+")(parent,node,lang))return;\n";
 const offset=match.index+match[0].indexOf(">")+1;
 const updated=source.replace(anchor,()=>addition+anchor);
 const out=html.slice(0,offset)+updated+html.slice(offset+source.length);
 // Mark the integrated version separately without any DOM observer.
 return out.replace(/<\/body\s*>/i,()=>'<script id="ppPlanTabLabelsScript">window.__PP_PLAN_TAB_LABELS_V1__=true;</script></body>');
}
export const patchPreview=html=>transform(html,translatePlanTab.toString());
export function patchSource(source){
 if(source.includes("/* PP_PLAN_TAB_LABELS_V1 */"))return source;
 assert(source.includes("PP_GANTT_OPENAI_SDK_V1"),"Existing Gantt surface missing");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppPlanTabLabelsOriginalHandler(req){")+"\n"+[
  "/* PP_PLAN_TAB_LABELS_V1 */",
  "const ppPlanTabLabelsJs="+JSON.stringify(translatePlanTab.toString())+";",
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
