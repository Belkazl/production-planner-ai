import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
// Modify the actual route-label constructor, not the generic text walker.
// The native app explicitly requires the underlying Russian text for routing.
function transform(html){
 if(typeof html!=="string"||html.includes("PP_PLAN_TAB_LABELS_NATIVE_V3")||!html.includes('id="ppGanttOpenAiSdkStyle"'))return html;
 const matches=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>/\bid=["']ppLanguageUiJs["']/.test(m[1]));
 if(matches.length!==1)throw Error("Native localization script missing");
 const match=matches[0];
 let source=match[2];
 function once(anchor,replacement){
  if(source.split(anchor).length!==2)throw Error("Native route label anchor drift: "+anchor);
  source=source.replace(anchor,()=>replacement);
 }
 once(' const ru=child.nodeValue.trim();\n const en=translate(ru);',[
  ' const ru=child.nodeValue.trim();',
  ' /* PP_PLAN_TAB_LABELS_NATIVE_V3: preserve the DOM text that the chart router uses. */',
  ' const shortTab=el.matches("#planView .tabs > div")?(',
  '  /^(Гантт? оборудования)$/.test(ru)?{en:"Equipment",ru:"Оборудование"}:',
  '  /^(Гантт? сотрудников)$/.test(ru)?{en:"Employee",ru:"Сотрудники"}:null):null;',
  ' const en=shortTab?shortTab.en:translate(ru);'
 ].join("\n"));
 once(' label.dataset.ppEn=en;',' label.dataset.ppEn=en;\n if(shortTab)label.dataset.ppRu=shortTab.ru;');
 once(' el.dataset.ppEnLabel=en;\n el.setAttribute("aria-label",lang==="en"?en:ru);',' el.dataset.ppEnLabel=en;\n if(shortTab)el.dataset.ppRuLabel=shortTab.ru;\n el.setAttribute("aria-label",lang==="en"?en:(shortTab?.ru||ru));');
 once('   el.setAttribute("aria-label",lang==="en"?el.dataset.ppEnLabel:el.textContent.trim());','   el.setAttribute("aria-label",lang==="en"?el.dataset.ppEnLabel:(el.dataset.ppRuLabel||el.textContent.trim()));');
 const offset=match.index+match[0].indexOf(">")+1;
 let out=html.slice(0,offset)+source+html.slice(offset+match[2].length);
 // Mirror the native English route-label technique for Russian, without
 // touching its hidden text, the Gantt renderers, or any other route.
 const css=[
  'html[lang="ru"] #planView .tabs > div > .pp-i18n-route-label[data-pp-ru]{font-size:0!important}',
  'html[lang="ru"] #planView .tabs > div > .pp-i18n-route-label[data-pp-ru]::before{content:none!important}',
  'html[lang="ru"] #planView .tabs > div > .pp-i18n-route-label[data-pp-ru]::after{content:attr(data-pp-ru)!important;font-size:var(--pp-lang-font-size,14px)!important;font-weight:inherit;white-space:nowrap;visibility:visible}'
 ].join("\n");
 if(!/<\/head\s*>/i.test(out)||!/<\/body\s*>/i.test(out))throw Error("Planning HTML anchors missing");
 out=out.replace(/<\/head\s*>/i,()=>'<style id="ppPlanTabLabelsStyle">'+css+'</style></head>');
 return out.replace(/<\/body\s*>/i,()=>'<script id="ppPlanTabLabelsScript">window.__PP_PLAN_TAB_LABELS_V1__=true;</script></body>');
}
export const patchPreview=html=>transform(html);
export function patchSource(source){
 if(source.includes("/* PP_PLAN_TAB_LABELS_V1 */"))return source;
 assert(source.includes("PP_GANTT_OPENAI_SDK_V1"),"Existing Gantt surface missing");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppPlanTabLabelsOriginalHandler(req){")+"\n"+[
  "/* PP_PLAN_TAB_LABELS_V1 */",
  "const ppPlanTabLabelsTransform="+transform.toString()+";",
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppPlanTabLabelsOriginalHandler(req);",
  ' if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppPlanTabLabelsTransform(html);",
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
