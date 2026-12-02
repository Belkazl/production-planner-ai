import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

// Extend the actual Equipment SDK enhancer; reuse its exact trigger, option,
// menu, keyboard interaction, selection indicator and native event dispatch.
export function patchPreview(html){
 if(typeof html!=="string"||html.includes("PP_SHARED_PLANNER_SELECTS_V1"))return html;
 if(!html.includes("PP_OPTIMIZER_SETTINGS_SDK_V1")||!html.includes("PP_HEADER_SIDEBAR_SDK_V1"))return html;
 const block=(page,tag,id,edit)=>{
  const anchor='<'+tag+' id="'+id+'">',a=page.indexOf(anchor);
  assert(a>=0,"Missing shared SDK block "+id);
  const b=page.indexOf('</'+tag+'>',a+anchor.length);
  assert(b>a,"Missing shared SDK end "+id);
  return page.slice(0,a+anchor.length)+edit(page.slice(a+anchor.length,b))+page.slice(b);
 };
 const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error("Shared SDK source anchor: "+a.slice(0,120));return s.replace(a,()=>b)};
 let out=block(html,"script","ppEquipmentSDKScript",s=>{
  const marker="let t=s.nextElementSibling;";
  const at=s.indexOf(marker);
  if(at<0||s.indexOf(marker,at+1)>=0){
   console.log("SDK_SELECT_CONTRACT",s.split("\n").filter(l=>/select|SelectControl|synchronize|enhance|schedule/.test(l)).map(l=>l.slice(0,350)).join("\n").slice(0,9000));
   throw Error("Existing select trigger marker not unique");
  }
  const head=s.lastIndexOf("for(",at);
  const endHead=s.indexOf("{",head);
  const header=s.slice(head,endHead+1);
  if(head<0||endHead>at||!header.includes("querySelectorAll")||!header.includes("select")){
   console.log("SDK_SELECT_CONTRACT",s.slice(Math.max(0,at-600),at+1000));
   throw Error("Existing SDK select loop header drift");
  }
  const tail=/synchronize\(s,\s*t\);\s*\}\s*\}\s*const schedule\s*=/g;
  tail.lastIndex=at;
  const match=tail.exec(s);
  if(!match){console.log("SDK_SELECT_TAIL",s.slice(at,at+4500));throw Error("Existing shared SDK select loop tail")}
  const end=match.index;
  const loopEnd=s.indexOf("}",end)+1;
  const body=s.slice(endHead+1,end)+"synchronize(s,t);\n";
  s=s.slice(0,endHead+1)+"\n   enhanceSelect(s);\n  }"+s.slice(loopEnd);
  const shared=`
 function enhanceSelect(s){__EXISTING_SELECT_BODY__}
 function sharedSelects(){
  const plan=document.getElementById("planView"),depth=document.getElementById("ppOptimizerDepthSelect");
  const objective=plan&&[...plan.querySelectorAll("select")].find(s=>s!==depth&&
    [...s.options].some(o=>o.value==="duration")&&[...s.options].some(o=>["cycles","wait","idle","balanced"].includes(o.value)));
  return [[document.getElementById("ppLanguageSelect"),"language"],[objective,"objective"],[depth,"depth"]].filter(([s])=>s&&s.isConnected);
 }
 let pendingShared=null;
 function sharedVisible(t){
  if(!t?.isConnected||!t.getClientRects().length)return false;
  const r=t.getBoundingClientRect();
  return r.width>0&&r.height>0&&getComputedStyle(t).visibility==="visible";
 }
 function repositionShared(){
  if(!open?.trigger?.dataset.ppSharedSelect)return;
  const {menu,trigger}=open;
  if(!sharedVisible(trigger))return;
  const rect=trigger.getBoundingClientRect(),h=menu.getBoundingClientRect().height;
  const spacing=getComputedStyle(menu).getPropertyValue("--spacing").trim();
  const space=spacing.endsWith("rem")?parseFloat(spacing)*parseFloat(getComputedStyle(document.documentElement).fontSize):parseFloat(spacing)||4;
  menu.style.setProperty("--pp-sdk-trigger-width",rect.width+"px");
  menu.style.left=Math.max(space,Math.min(rect.left,innerWidth-rect.width-space))+"px";
  menu.style.top=Math.max(space,rect.bottom+space+h<=innerHeight?rect.bottom+space:rect.top-h-space)+"px";
 }
 function enhanceShared(){
  // Language and Gantt refreshes may replace a native select and its sibling
  // while a user is choosing an option. Reattach the same shared menu to the
  // live control; never dispatch to the detached select or change its value.
  if(open?.trigger?.dataset.ppSharedSelect&&(!open.trigger.isConnected||!open.select.isConnected)){
   const key=open.trigger.dataset.ppSharedSelect;
   pendingShared={key,until:performance.now()+2400};
   close();
  }
  for(const [s,key] of sharedSelects()){
   enhanceSelect(s);
   const t=s.nextElementSibling;
   if(!t?.classList.contains("pp-sdk-SelectControl"))continue;
   if(t.dataset.ppSharedSelect!==key)t.dataset.ppSharedSelect=key;
   const scope=key==="language"?s.closest(".pp-language-control"):s.closest(".pp-sdk-optimizer-setting");
   const labelEl=key==="depth"?document.getElementById("ppOptimizerDepthLabel"):key==="language"?scope?.querySelector(".pp-language-label"):scope?.querySelector(".pp-sdk-optimizer-setting-label");
   const fallback=key==="language"?"Language":key==="objective"?"Optimize for":"Optimization depth";
   const name=labelEl?.textContent?.trim()||s.getAttribute("aria-label")||fallback;
   if(t.getAttribute("aria-label")!==name)t.setAttribute("aria-label",name);
   if(key!=="language"){
    const width=s.style.getPropertyValue("--pp-sdk-optimizer-select-width")||"240px";
    if(t.style.getPropertyValue("--pp-sdk-shared-width")!==width)t.style.setProperty("--pp-sdk-shared-width",width);
   }
   if(s.disabled&&open?.select===s){pendingShared=null;close();}
   if(pendingShared?.key===key&&s.disabled)pendingShared=null;
   if(pendingShared?.key===key&&sharedVisible(t)&&!s.disabled){
    pendingShared=null;show(s,t);
   }
  }
  if(open?.trigger?.dataset.ppSharedSelect){
   if(!sharedVisible(open.trigger)){pendingShared=null;close();}
   else repositionShared();
  }
  if(pendingShared){
   const plan=document.getElementById("planView");
   if(performance.now()>pendingShared.until||(pendingShared.key!=="language"&&!sharedVisible(plan)))pendingShared=null;
   else schedule();
  }
 }
`.replace("__EXISTING_SELECT_BODY__",()=>body);
  s=once(s," function enhance(){",shared+"\n function enhance(){");
  s=once(s,"  scheduled=false;const section=", "  scheduled=false;enhanceShared();const section=");
  const chooseAnchor=/const\s+choose\s*=\s*\(\s*\)\s*=>\s*\{/g;
  if([...s.matchAll(chooseAnchor)].length!==1){
   console.log("SDK_CHOOSE_CONTRACT",s.split("\n").filter(l=>/choose|s\.value|addEventListener\("click"|const start/.test(l)).map(l=>l.slice(0,600)).join("\n").slice(0,6000));
   throw Error("Shared SDK choose handler not unique");
  }
  s=s.replace(chooseAnchor,m=>m+"if(s.disabled||!s.isConnected){close();return}");
  // A span inside a label must not activate the hidden native select after
  // its custom click handler. Equipment lives in a td; the planner/header
  // controls can be inside labels, causing a second browser-native picker.
  const triggerClick=/t\.addEventListener\("click",\s*\(\)\s*=>\s*show\(s,\s*t\)\)/g;
  if([...s.matchAll(triggerClick)].length!==1)throw Error("Shared SDK trigger click anchor drift");
  s=s.replace(triggerClick,'t.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();show(s,t)})');
  // Keep the existing SDK lifecycle for Equipment. For shared header/Plan
  // controls, an unrelated layout scroll must not close a live dropdown.
  const scrollGuard='if(open&&!open.menu.contains(e.target))close()';
  s=once(s,scrollGuard,'if(open&&!open.menu.contains(e.target)){if(open.trigger.dataset.ppSharedSelect){repositionShared();schedule()}else close()}');
  const resizeGuard='window.addEventListener("resize",()=>close(),{passive:true})';
  s=once(s,resizeGuard,'window.addEventListener("resize",()=>{if(open?.trigger?.dataset.ppSharedSelect){repositionShared();schedule()}else close()},{passive:true})');
  const watch=`
  document.addEventListener("pointerdown",()=>{pendingShared=null},true);
  document.addEventListener("keydown",e=>{if(e.key==="Escape"||e.key==="Tab")pendingShared=null},true);
  new MutationObserver(ms=>{
   const current=sharedSelects().map(([s])=>s);
   const selector="#ppLanguageSelect,#ppOptimizerDepthSelect,#planView select";
   if(ms.some(m=>{
    const target=m.target.nodeType===1?m.target:m.target.parentElement;
    if(current.some(s=>s===target||s.contains(target)))return true;
    if(target?.matches?.(".pp-language-label,#ppOptimizerDepthLabel,.pp-sdk-optimizer-setting-label"))return true;
    return m.type==="childList"&&[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches(selector+",[data-pp-shared-select]")||n.querySelector(selector+",[data-pp-shared-select]")));
   }))schedule();
  }).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["disabled","selected","value","label","style","class","hidden","aria-label"]});
`;
  s=once(s," const start=()=>{"," const start=()=>{"+watch);
  return s;
 });
 out=block(out,"style","ppEquipmentSDKStyle",css=>{
  const tokenAnchor=/\.pp-sdk-MenuList\s*\{\s*color-scheme\s*:\s*light\s*;/g;
  if([...css.matchAll(tokenAnchor)].length!==1)throw Error("Original SDK token declaration not unique");
  return css.replace(tokenAnchor,m=>m.replace(".pp-sdk-MenuList",".pp-sdk-MenuList, #planView .pp-sdk-optimizer-setting, #ppProtectedAccount .pp-language-control"));
 });
 const css=`
/* PP_SHARED_PLANNER_SELECTS_V1: layout adapter only; shared SDK component CSS unchanged. */
#planView select.pp-sdk-optimizer-select.pp-sdk-plan-native-field.pp-sdk-native-select,
#ppProtectedAccount #ppLanguageSelect.pp-sdk-native-select{
 position:absolute!important;opacity:0!important;pointer-events:none!important;
 width:1px!important;min-width:0!important;max-width:1px!important;
 height:1px!important;min-height:0!important;max-height:1px!important;
 padding:0!important;clip-path:inset(50%);margin:0!important;
}
#planView .pp-sdk-SelectControl[data-pp-shared-select],
#ppProtectedAccount .pp-sdk-SelectControl[data-pp-shared-select]{
 box-sizing:border-box;min-width:0;color:var(--color-text);font-family:var(--font-sans);background:transparent;
 --select-control-font-weight:var(--font-weight-normal);
}
#planView .pp-sdk-SelectControl[data-pp-shared-select]{
 width:var(--pp-sdk-shared-width,240px);min-width:var(--pp-sdk-shared-width,240px);
}
#ppProtectedAccount .pp-sdk-SelectControl[data-pp-shared-select="language"]{
 width:auto;min-width:110px;max-width:150px;flex-shrink:0;
}
@media(max-width:650px){
 #ppProtectedAccount .pp-sdk-SelectControl[data-pp-shared-select="language"]{min-width:90px;max-width:110px}
}
`;
 assert.equal(out.split("</head>").length,2,"Shared select style insertion");
 return out.replace("</head>",()=>'<style id="ppSharedPlannerSelectStyle">'+css+"</style></head>");
}
export function patchSource(source){
 // Apply after the existing outermost page transform (including the header
 // and sidebar), just as the browser candidate is applied to the full page.
 const anchor="const assistantHtml=";
 assert(source.includes("PP_OPTIMIZER_SETTINGS_SDK_V1")&&source.includes("PP_HEADER_SIDEBAR_SDK_V1"),"Existing style prerequisites missing");
 assert(!source.includes("PP_SHARED_PLANNER_SELECTS_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Current authenticated page transform");
 const lines=source.split("\n"),index=lines.findIndex(l=>l.includes(anchor));
 assert(lines[index].trimEnd().endsWith(";"),"Authenticated page assignment");
 lines[index]=lines[index].replace(anchor,anchor+"ppSharedPlannerSelectPage(").replace(/;\s*$/,");");
 const script=patchPreview.toString().replace("function patchPreview(html){","function patchPreview(html){\n const assert=Object.assign((v,m)=>{if(!v)throw Error(m||'assertion')},{equal:(a,b,m)=>{if(a!==b)throw Error(m||'assertion')}});");
 return lines.join("\n")+"\nfunction ppSharedPlannerSelectPage(html){return ("+script+")(html);}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
