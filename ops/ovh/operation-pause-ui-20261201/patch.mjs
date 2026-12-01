import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
const overlay=readFileSync(new URL("./pause_overlay.js",import.meta.url),"utf8");
const css=String.raw`
#sectionView .pp-operation-pause-setting{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding-block:12px;margin-bottom:8px;font-size:14px;line-height:20px}
#sectionView .pp-operation-pause-setting .pp-check{color:var(--color-text,inherit)!important;font-weight:400}
#sectionView .pp-operation-pause-setting .pp-operation-pause-hint{margin-inline-start:26px;color:var(--color-text-secondary,#5d5d5d);font-size:12px;line-height:18px}
#planView :is(.pg2-bar,.pp3-bar).pp-has-operation-pause{isolation:isolate;overflow:hidden}
#planView .pp-operation-pause-segment{display:block;position:absolute;top:0;bottom:0;z-index:2;pointer-events:none;overflow:hidden;background:#9ca3af;color:#fff;container-type:inline-size}
#planView .pp-operation-pause-label{display:none;position:absolute;inset:0;text-align:center;align-content:center;white-space:nowrap;overflow:hidden;font:500 11px/1.2 inherit;font-family:inherit;font-size:11px;font-weight:500;line-height:1.2}
@container (min-width:64px){#planView .pp-operation-pause-label{display:block}}
`;
function defaultPause(o){
 if(Object.prototype.hasOwnProperty.call(o,"allow_interrupt"))return o.allow_interrupt===true;
 if(o.allow_split===true)return true;
 return ["OP_PACK","PACK_OP","OP_SORT","SORT_OP"].includes(String(o.id||"").toUpperCase())||
 ["packaging","packing","упаковка","qa packing","sorting","sorting and quality control","quality control","сортировка и контроль","сортировка","контроль качества","qa sorting"].includes(String(o.name||"").trim().toLowerCase());
}
function localizePauseSettings(){
 const section=document.getElementById("sectionView");
 if(!section)return;
 let pending=false;
 function update(){
  pending=false;
  const ru=String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
  for(const item of section.querySelectorAll(".pp-operation-pause-setting")){
   const label=item.querySelector(".pp-operation-pause-caption"),hint=item.querySelector(".pp-operation-pause-hint");
   const title=ru?"Разрешить прерывание операции":"Allow operation to pause";
   const desc=ru?"Продолжать после рабочих перерывов без разделения партии.":"Resume after work breaks without splitting the batch.";
   if(label&&label.textContent!==title)label.textContent=title;
   if(hint&&hint.textContent!==desc)hint.textContent=desc;
  }
 }
 const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(update)}};
 new MutationObserver(schedule).observe(section,{childList:true,subtree:true});
 document.addEventListener("change",e=>{if(e.target?.id==="ppLanguageSelect")schedule()});
 schedule();
}
function transform(html,css,overlay,defaults,locale){
 if(typeof html!=="string"||!html.includes('id="ppTechProcessJs"')||html.includes('id="ppOperationPauseUiStyle"'))return html;
 function once(s,a,b){if(s.split(a).length!==2)throw Error("Pause UI native anchor: "+a.slice(0,120));return s.replace(a,()=>b)}
 const start='<script id="ppTechProcessJs">',a=html.indexOf(start),b=html.indexOf("</script>",a+start.length);
 if(a<0||b<0)throw Error("Pause UI editor script boundary");
 let editor=html.slice(a+start.length,b);
 editor=once(editor,'<div class="pp-op-body"><div class="pp-op-title">','<div class="pp-op-body"><div class="pp-operation-pause-setting" translate="no"><label class="pp-check"><input type="checkbox" data-of="allow_interrupt" '+ "'+((" + defaults + ")(o)?'checked':'')+'" + '><span class="pp-operation-pause-caption">Разрешить прерывание операции</span></label><div class="pp-operation-pause-hint">Продолжать после рабочих перерывов без разделения партии.</div></div><div class="pp-op-title">');
 // The renderer builds an HTML string inside a single-quoted JS expression.
 // Keep the new setting in the native operation collector and normal save path.
 editor=once(editor,"parallel_allowed:o.querySelector('[data-of=parallel_allowed]').checked,","parallel_allowed:o.querySelector('[data-of=parallel_allowed]').checked,allow_interrupt:o.querySelector('[data-of=allow_interrupt]').checked,");
 html=html.slice(0,a+start.length)+editor+html.slice(b);
 if(html.split("</head>").length!==2||html.split("</body>").length!==2)throw Error("Pause UI page boundaries");
 return html.replace("</head>",()=>'<style id="ppOperationPauseUiStyle">'+css+'</style></head>').replace("</body>",()=>'<script id="ppOperationPauseUiScript">'+overlay+'\nppInstallOperationPauseOverlay();('+locale+')();</script></body>');
}
export function patchPreview(html){return transform(html,css,overlay,defaultPause.toString(),localizePauseSettings.toString())}
export function patchSource(source){
 assert(!source.includes("function ppOperationPauseUiPage("),"Pause UI already installed");
 // The later shell and sidebar releases wrap the same authenticated page
 // expression. Accept only the reviewed chain entrypoints and a single match.
 const known=["ppSidebarIconGapPage","ppHeaderSidebarSdkPage","ppAssistantSdkPage"];
 const matches=known.map(name=>"const assistantHtml="+name+"(").filter(anchor=>source.includes(anchor));
 assert.equal(matches.length,1,"Recognized authenticated SDK page chain");
 const anchor=matches[0];
 assert.equal(source.split(anchor).length,2,"Unique authenticated SDK page chain");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].trimEnd().endsWith(";"));
 const wrap=anchor.replace("const assistantHtml=","const assistantHtml=ppOperationPauseUiPage(");
 lines[i]=lines[i].replace(anchor,wrap).replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppOperationPauseUiPage(html){return ("+transform.toString()+")(html,"+[css,overlay,defaultPause.toString(),localizePauseSettings.toString()].map(JSON.stringify).join(",")+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
}
