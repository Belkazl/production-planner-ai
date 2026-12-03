import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const css = "#sectionView [data-pp-analytics-dashboard] [data-pp-ana-icon-heading]{display:flex;align-items:center;gap:0;min-width:0}"+
 "#sectionView [data-pp-analytics-dashboard] [data-pp-ana-icon-heading]>svg[data-pp-ana-solar-icon]{display:block!important;box-sizing:border-box;width:20px!important;height:20px!important;flex:0 0 20px;align-self:center;margin:0 8px 0 0!important;color:inherit;pointer-events:none}"+
 "#sectionView [data-pp-analytics-dashboard] [data-pp-ana-icon-heading]>small{margin-inline-start:4px}";

function installAnalyticsSolarIcons(){
 if(window.__PP_ANALYTICS_SOLAR_ICONS_V1__)return;
 const section=document.getElementById("sectionView");
 if(!section)return;
 window.__PP_ANALYTICS_SOLAR_ICONS_V1__=true;
 let pending=false;
 function iconKey(h){
  const text=h.textContent.trim().replace(/\s+/g," ").toLowerCase();
  if(/^(order deadlines|сроки (выполнения |отгрузки )?заказов|сроки отгрузки|дедлайны заказов)/i.test(text))return "plan";
  if(/^(potential bottlenecks|bottlenecks|(?:потенциальные |возможные )?узкие места)/i.test(text))return "production";
  if(/^(resource utilization|загрузка ресурсов|использование ресурсов|утилизация ресурсов)/i.test(text)||h.closest(".pp-util-explainer"))return "analytics";
  const group=h.closest("[data-util-group]")?.dataset.utilGroup;
  if(group==="equipment"||/^(equipment|оборудование)(\s*\(|$)/i.test(text))return "equipment";
  if(group==="employees"||/^(employees|сотрудники|персонал)(\s*\(|$)/i.test(text))return "employees";
  if(/^(material consumption|расход материалов|потребление материалов)/i.test(text))return "materials";
  if(h.closest("[data-pp-ship-analytics]")&&h===h.closest("[data-pp-ship-analytics]").querySelector("h3"))return "plan";
  return null;
 }
 function enhance(){
  pending=false;
  const dash=section.querySelector("[data-pp-analytics-dashboard]");
  if(!dash)return;
  for(const heading of dash.querySelectorAll("h2,h3,h4")){
   const key=iconKey(heading);
   const old=[...heading.querySelectorAll(":scope > svg[data-pp-ana-solar-icon]")];
   if(!key){for(const i of old)i.remove();heading.removeAttribute("data-pp-ana-icon-heading");continue}
   const src=document.querySelector('.side [data-pp-solar-holder="'+key+'"] svg[data-pp-solar-icon]');
   if(!src)continue;
   if(old.length===1&&old[0].dataset.ppAnaSolarIcon===key&&old[0].innerHTML===src.innerHTML&&heading.firstElementChild===old[0]&&heading.dataset.ppAnaIconHeading===key)continue;
   for(const i of old)i.remove();
   const icon=src.cloneNode(true);
   icon.removeAttribute("data-pp-solar-icon");
   icon.removeAttribute("class");
   icon.removeAttribute("style");
   icon.removeAttribute("role");
   icon.removeAttribute("tabindex");
   icon.removeAttribute("id");
   icon.setAttribute("aria-hidden","true");
   icon.setAttribute("focusable","false");
   icon.setAttribute("width","20");
   icon.setAttribute("height","20");
   icon.dataset.ppAnaSolarIcon=key;
   heading.dataset.ppAnaIconHeading=key;
   heading.prepend(icon);
  }
 }
 function schedule(){if(!pending){pending=true;requestAnimationFrame(enhance)}}
 new MutationObserver(schedule).observe(section,{subtree:true,childList:true,characterData:true});
 const sidebar=document.querySelector(".side");
 if(sidebar)new MutationObserver(schedule).observe(sidebar,{subtree:true,childList:true});
 document.getElementById("ppLanguageSelect")?.addEventListener("change",schedule);
 schedule();
}
function transform(html,css,js){
 if(typeof html!=="string"||html.includes('id="ppAnalyticsSolarIconsScript"'))return html;
 if(!html.includes('id="ppAnalyticsSdkStyle"'))return html;
 if(!/<\/head\s*>/i.test(html)||!/<\/body\s*>/i.test(html))throw Error("Analytics HTML anchors missing");
 return html.replace(/<\/head\s*>/i,()=>'<style id="ppAnalyticsSolarIconsStyle">'+css+'</style></head>')
  .replace(/<\/body\s*>/i,()=>'<script id="ppAnalyticsSolarIconsScript">('+js+')();</script></body>');
}
export const patchPreview=html=>transform(html,css,installAnalyticsSolarIcons.toString());
export function patchSource(source){
 if(source.includes("/* PP_ANALYTICS_SOLAR_ICONS_V1 */"))return source;
 assert(source.includes("PP_ANALYTICS_SDK_V1")&&source.includes("PP_HEADER_SIDEBAR_SDK_V1"),"Existing analytics and sidebar SDK styles required");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppAnalyticsSolarIconsOriginalHandler(req){")+"\n"+[
  "/* PP_ANALYTICS_SOLAR_ICONS_V1 */",
  "const ppAnalyticsSolarIconsCss="+JSON.stringify(css)+";",
  "const ppAnalyticsSolarIconsJs="+JSON.stringify(installAnalyticsSolarIcons.toString())+";",
  "const ppAnalyticsSolarIconsTransform="+transform.toString()+";",
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppAnalyticsSolarIconsOriginalHandler(req);",
  ' if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppAnalyticsSolarIconsTransform(html,ppAnalyticsSolarIconsCss,ppAnalyticsSolarIconsJs);",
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
 writeFileSync(after,out,{mode:0o600});
 console.log("ANALYTICS_SOLAR_ICONS_SOURCE_PATCH_PASS");
}
