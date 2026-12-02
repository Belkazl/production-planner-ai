import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

/* Layout adapter only. Semantic colors, control components, type, spacing,
   and radii are taken from the same installed OpenAI Apps SDK UI revision
   used by the existing planning, equipment, and analytics screens. */
const css=String.raw`
body.projects-mode,
body.projects-mode .shell,
body.projects-mode .main,
body.projects-mode #sectionView {
 background:var(--color-surface-secondary)!important;
}
body.projects-mode #sectionView{
 border:0!important;box-shadow:none!important;
}
#sectionView .pm-wrap{
 color-scheme:light;box-sizing:border-box;min-width:0;
 background:transparent!important;color:var(--color-text)!important;
 font-family:var(--font-sans);font-size:var(--font-text-sm-size);
 line-height:var(--font-text-sm-line-height);
}
#sectionView .pm-wrap .pm-head{
 display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
 gap:calc(var(--spacing)*4);margin-bottom:calc(var(--spacing)*5);
}
#sectionView .pm-wrap .pm-title{min-width:0;flex:1 1 270px}
#sectionView .pm-wrap .pm-title h1{
 margin:0 0 var(--spacing);
 font:var(--font-heading-lg-weight) var(--font-heading-lg-size)/var(--font-heading-lg-line-height) var(--font-sans)!important;
 color:var(--color-text)!important;letter-spacing:normal;
}
#sectionView .pm-wrap .pm-title p{
 margin:0;color:var(--color-text-secondary)!important;
 font:var(--font-weight-normal) var(--font-text-sm-size)/var(--font-text-sm-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap :is(.pm-toolbar,.pm-head-actions){
 display:flex;align-items:center;flex-wrap:wrap;gap:calc(var(--spacing)*2);
 min-width:0;background:transparent!important;
}
#sectionView .pm-wrap .pm-toolbar{margin-bottom:calc(var(--spacing)*4)}
#sectionView .pm-wrap :is(.pm-count,.pm-note){
 color:var(--color-text-secondary)!important;
 font:var(--font-weight-normal) var(--font-text-sm-size)/var(--font-text-sm-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-note{margin-top:calc(var(--spacing)*4)}
#sectionView .pm-wrap .pm-toolbar>.pp-sdk-InputContainer{
 box-sizing:border-box;width:min(420px,100%);min-width:0;flex:0 1 420px;
}
#sectionView .pm-wrap .pp-sdk-InputContainer>input#pmSearch.pp-sdk-Input{
 box-sizing:border-box;width:100%!important;min-width:0;max-width:none;
 background:transparent!important;border:0!important;box-shadow:none!important;outline:0!important;
 color:var(--color-text)!important;font-family:var(--font-sans)!important;
 font-size:var(--font-text-sm-size)!important;font-weight:var(--font-weight-normal)!important;
}
#sectionView .pm-wrap .pm-grid{
 display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));
 gap:calc(var(--spacing)*4);align-items:stretch;min-width:0;
}
#sectionView .pm-wrap .pm-card{
 box-sizing:border-box;display:flex;flex-direction:column;gap:calc(var(--spacing)*3);
 min-width:0;padding:calc(var(--spacing)*4);margin:0;
 border:1px solid var(--color-border)!important;border-radius:var(--radius-2xl)!important;
 background:var(--color-surface-elevated)!important;box-shadow:none!important;
 color:var(--color-text)!important;
}
#sectionView .pm-wrap .pm-card.active{border-color:var(--color-text-secondary)!important}
#sectionView .pm-wrap .pm-card-top{display:flex;align-items:flex-start;gap:calc(var(--spacing)*3);min-width:0}
#sectionView .pm-wrap .pm-icon{
 flex:0 0 var(--control-size-xl);width:var(--control-size-xl);height:var(--control-size-xl);
 display:grid;place-items:center;box-sizing:border-box;
 border-radius:var(--radius-lg)!important;background:var(--color-background-primary-soft)!important;
 color:var(--color-text)!important;box-shadow:none!important;
 font:var(--font-weight-semibold) var(--font-text-md-size)/var(--font-text-md-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-name{min-width:0;flex:1}
#sectionView .pm-wrap .pm-name h3{
 margin:0 0 var(--spacing);color:var(--color-text)!important;
 font:var(--font-weight-semibold) var(--font-text-md-size)/var(--font-text-md-line-height) var(--font-sans)!important;
 white-space:normal;overflow-wrap:anywhere;letter-spacing:normal;
}
#sectionView .pm-wrap .pm-name small{
 color:var(--color-text-secondary)!important;
 font:var(--font-weight-normal) var(--font-text-xs-size)/var(--font-text-xs-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-status{
 color:var(--color-text-secondary)!important;
 font:var(--font-weight-medium) var(--font-text-xs-size)/var(--font-text-xs-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-status.ready{color:var(--color-text-success)!important}
#sectionView .pm-wrap .pm-status.ready::before{background:var(--color-text-success)!important}
#sectionView .pm-wrap .pm-stats{
 display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--spacing);margin:0;
}
#sectionView .pm-wrap .pm-stat{
 min-width:0;padding:calc(var(--spacing)*2);
 background:var(--color-surface-secondary)!important;border:0!important;
 border-radius:var(--radius-lg)!important;box-shadow:none!important;
 color:var(--color-text-secondary)!important;
 font:var(--font-weight-normal) var(--font-text-xs-size)/var(--font-text-xs-line-height) var(--font-sans)!important;
 white-space:normal;overflow-wrap:anywhere;
}
#sectionView .pm-wrap .pm-stat b{
 display:block;color:var(--color-text)!important;font-variant-numeric:tabular-nums;
 font:var(--font-weight-semibold) var(--font-text-md-size)/var(--font-text-md-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-last{
 display:flex;justify-content:space-between;align-items:center;gap:var(--spacing);
 padding:calc(var(--spacing)*3) 0 0;margin-top:auto;
 border-top:1px solid var(--color-border)!important;color:var(--color-text-secondary)!important;
 font:var(--font-weight-normal) var(--font-text-sm-size)/var(--font-text-sm-line-height) var(--font-sans)!important;
}
#sectionView .pm-wrap .pm-last b{color:var(--color-text)!important;font-weight:var(--font-weight-semibold);font-variant-numeric:tabular-nums}
#sectionView .pm-wrap .pm-actions{
 display:flex;flex-wrap:wrap;align-items:center;gap:calc(var(--spacing)*1.5);
 margin:0;min-width:0;
}
#sectionView .pm-wrap button.pp-sdk-Button{
 box-sizing:border-box;border:0!important;background:transparent!important;box-shadow:none!important;
 min-width:0;min-height:0;max-height:none;margin:0;
 font-family:var(--font-sans);color:var(--button-text-color)!important;--scale:0.98;
}
#sectionView .pm-wrap button.pp-sdk-Button .pp-sdk-ButtonInner{pointer-events:none}
#sectionView .pm-wrap .pm-actions button.pp-sdk-Button{flex:0 0 auto;white-space:nowrap}
#sectionView .pm-wrap .pm-actions button[data-action=open]{flex:1 1 76px}
#sectionView .pm-wrap .pm-head-actions button.pp-sdk-Button{flex:0 0 auto}
@media(max-width:600px){
 #sectionView .pm-wrap .pm-head-actions{width:100%}
 #sectionView .pm-wrap .pm-toolbar>.pp-sdk-InputContainer{flex:1 1 180px}
 #sectionView .pm-wrap .pm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;

function installProjectsSdk(){
 if(window.__PP_PROJECTS_SDK_V1__)return;
 const section=document.getElementById("sectionView");if(!section)return;
 window.__PP_PROJECTS_SDK_V1__=true;
 let pending=false;
 function enhance(){
  pending=false;
  const root=section.querySelector(".pm-wrap");if(!root)return;
  for(const b of root.querySelectorAll("button.pm-btn")){
   if(!b.classList.contains("pp-sdk-Button")){
    b.classList.add("pp-sdk-Button");
    b.dataset.size=b.closest(".pm-head-actions")?"xl":"md";
    b.dataset.variant=(b.id==="pmCreate"||b.dataset.action==="open")?"solid":"outline";
    b.dataset.color=b.dataset.action==="delete"?"danger":"primary";
    b.dataset.pill="";
   }
   if(!b.querySelector(":scope>.pp-sdk-ButtonInner")){
    const inner=document.createElement("span");inner.className="pp-sdk-ButtonInner";
    while(b.firstChild)inner.append(b.firstChild);b.append(inner);
   }
   b.toggleAttribute("data-disabled",b.disabled);
  }
  const input=root.querySelector("#pmSearch");
  if(input&&!input.parentElement.classList.contains("pp-sdk-InputContainer")){
   const wrap=document.createElement("div");wrap.className="pp-sdk-InputContainer";
   wrap.dataset.size="xl";wrap.dataset.variant="outline";wrap.dataset.pill="";
   input.classList.add("pp-sdk-Input");
   input.before(wrap);wrap.append(input);
   input.addEventListener("focus",()=>wrap.dataset.focused="true");
   input.addEventListener("blur",()=>wrap.removeAttribute("data-focused"));
  }
  if(input){
   input.parentElement.toggleAttribute("data-disabled",input.disabled);
   if(document.activeElement===input)input.parentElement.dataset.focused="true";
  }
 }
 const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(enhance)}};
 new MutationObserver(schedule).observe(section,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled"]});
 document.addEventListener("change",e=>{if(e.target?.id==="ppLanguageSelect")schedule()});
 schedule();
}
function transform(html,css,script){
 if(typeof html!=="string"||!html.includes("PP_HEADER_SIDEBAR_SDK_V1")||html.includes('id="ppProjectsSdkStyle"'))return html;
 const style=id=>{
  const tag='<style id="'+id+'">',a=html.indexOf(tag),b=html.indexOf("</style>",a+tag.length);
  if(a<0||b<0)throw Error("Missing installed SDK style: "+id);return html.slice(a+tag.length,b);
 };
 const vars=(s,anchor,last=false)=>{
  const at=last?s.lastIndexOf(anchor):s.indexOf(anchor),a=s.indexOf("{",at),b=s.indexOf("}",a);
  if(at<0||a<0||b<0)throw Error("Missing SDK semantic tokens");
  return s.slice(a+1,b);
 };
 const toolbar=style("ppEquipmentSdkToolbarStyle"),cut=toolbar.indexOf("/* LiftOrbit adapter:");
 if(cut<0)throw Error("Missing SDK Button source boundary");
 const buttons=toolbar.slice(0,cut).replaceAll("#sectionView .pp-sdk-equipment-toolbar","#sectionView .pm-wrap");
 const equipment=style("ppEquipmentSDKStyle");
 const inputTokens=vars(equipment,"#sectionView:has(.pp-sdk-equipment-table)");
 const analyticsTokens=vars(style("ppAnalyticsSdkStyle"),"#sectionView [data-pp-analytics-dashboard]{",true);
 const headerTokens=vars(style("ppHeaderSidebarSdkStyle"),".top.pp-sdk-header,.side.pp-sdk-sidebar,#ppProtectedAccount.pp-sdk-header-account{");
 const inputRules=equipment.split("\n").filter(l=>l.startsWith("#sectionView .pp-sdk-equipment-table .pp-sdk-InputContainer")).map(l=>l.replaceAll("#sectionView .pp-sdk-equipment-table","#sectionView .pm-wrap")).join("\n");
 const allTokens=inputTokens+headerTokens+analyticsTokens;
 const required=["--control-size-xl:","--color-surface-secondary:","--color-surface-elevated:","--radius-lg:","--radius-2xl:","--font-text-xs-line-height:","--font-heading-lg-size:"];
 const missing=required.filter(k=>!allTokens.includes(k));
 if(!buttons.includes("pp-sdk-ButtonInner")||!equipment.includes(".pp-sdk-InputContainer")||!analyticsTokens.includes("--color-surface-secondary")||missing.length)throw Error("SDK component contract changed: "+JSON.stringify({button:buttons.includes("pp-sdk-ButtonInner"),input:equipment.includes(".pp-sdk-InputContainer"),surface:analyticsTokens.includes("--color-surface-secondary"),missing}));
 const shared="body.projects-mode{color-scheme:light;"+analyticsTokens+"}\n#sectionView .pm-wrap{"+inputTokens+headerTokens+analyticsTokens+"}\n";
 if(html.split("</head>").length!==2||html.split("</body>").length!==2)throw Error("Projects SDK HTML anchors");
 return html.replace("</head>",()=>'<style id="ppProjectsSdkStyle">/* PP_PROJECTS_SDK_V1 - reuse installed OpenAI SDK CSS */\n'+buttons+"\n"+shared+"\n"+inputRules+"\n"+css+"</style></head>").replace("</body>",()=>'<script id="ppProjectsSdkJs">('+script+')();</script></body>');
}
export function patchPreview(html){return transform(html,css,installProjectsSdk.toString())}
export function patchSource(source){
 assert(!source.includes("function ppProjectsSdkPage("),"Projects SDK already installed");
 const anchor="const assistantHtml=";
 assert.equal(source.split(anchor).length,2,"Existing authenticated page chain");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].includes("ppHeaderSidebarSdkPage(")&&lines[i].trimEnd().endsWith(";"),"Current shared SDK chain");
 lines[i]=lines[i].replace(anchor,anchor+"ppProjectsSdkPage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppProjectsSdkPage(html){return ("+transform.toString()+")(html,"+JSON.stringify(css)+","+JSON.stringify(installProjectsSdk.toString())+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
