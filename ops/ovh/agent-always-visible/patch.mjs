import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
function install(){
 if(window.__PP_AGENT_ALWAYS_VISIBLE_V1__)return;
 window.__PP_AGENT_ALWAYS_VISIBLE_V1__=true;
 let pending=false;
 function refresh(){
  pending=false;
  const input=document.getElementById("chatInput");
  const messages=document.getElementById("messages");
  if(!input||!messages)return;
  let panel=input.parentElement;
  while(panel&&panel!==document.body&&!panel.contains(messages))panel=panel.parentElement;
  if(!panel||panel===document.body)return;
  const active=!document.body.classList.contains("projects-mode")&&!document.getElementById("ppDocumentsView")?.getClientRects().length;
  if(!active)return;
  for(let n=panel;n&&n!==document.body;n=n.parentElement){
   if(n.hidden)n.hidden=false;
   if(n.getAttribute("aria-hidden")==="true")n.removeAttribute("aria-hidden");
   const s=getComputedStyle(n);
   if(s.display==="none")n.style.setProperty("display",n===panel?"flex":"block","important");
   if(s.visibility==="hidden")n.style.setProperty("visibility","visible","important");
  }
  if(panel.getBoundingClientRect().width<240)panel.style.setProperty("min-width","280px","important");
 }
 function schedule(){if(!pending){pending=true;requestAnimationFrame(refresh)}}
 new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style","hidden","aria-hidden"]});
 addEventListener("resize",schedule);document.addEventListener("click",schedule);schedule();
}
function transform(html,script){
 if(typeof html!=="string"||!html.includes("PP_ASSISTANT_SDK_V1")||html.includes("PP_AGENT_ALWAYS_VISIBLE_V1"))return html;
 return html.replace("</body>",()=>'<script id="ppAgentAlwaysVisible">('+script+')();</script></body>');
}
export function patchPreview(html){return transform(html,install.toString())}
export function patchSource(source){
 const lines=source.split("\n");
 const matches=lines.map((l,i)=>({l,i})).filter(x=>/const assistantHtml=pp\w+Page\(/.test(x.l));
 assert.equal(matches.length,1,"authenticated assistant rendering chain");
 const {l,i}=matches[0];assert(l.trimEnd().endsWith(";"));assert(!source.includes("function ppAgentAlwaysVisiblePage("));
 lines[i]=l.replace("const assistantHtml=","const assistantHtml=ppAgentAlwaysVisiblePage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppAgentAlwaysVisiblePage(html){return ("+transform.toString()+")(html,"+JSON.stringify(install.toString())+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
