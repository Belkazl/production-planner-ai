import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
// Reuse the already installed OpenAI Apps SDK UI native-field tokens.
// Apply the same control and label layout to both native optimizer settings.
const css=`
#planView .pp-sdk-optimizer-setting {
  display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;
  flex:0 0 auto!important;flex-wrap:nowrap!important;gap:calc(var(--spacing)*2)!important;
  background:transparent!important;border:0!important;box-shadow:none!important;
  border-radius:0!important;padding:0!important;margin:0!important;
  min-height:var(--control-size-xl)!important;height:auto!important;max-width:100%;
  color:var(--color-text-secondary)!important;font-family:var(--font-sans)!important;
  font-size:var(--font-text-sm-size)!important;font-weight:var(--font-weight-normal)!important;
  line-height:var(--font-text-sm-line-height)!important;white-space:nowrap!important;
}
#planView .pp-sdk-optimizer-setting-label {
  display:inline-block!important;flex:0 0 auto!important;white-space:nowrap!important;
  background:transparent!important;border:0!important;padding:0!important;margin:0!important;
  color:var(--color-text-secondary)!important;font-family:var(--font-sans)!important;
  font-size:var(--font-text-sm-size)!important;font-weight:var(--font-weight-normal)!important;
  line-height:var(--font-text-sm-line-height)!important;
}
#planView select.pp-sdk-optimizer-select.pp-sdk-plan-native-field {
  box-sizing:border-box!important;flex:0 0 auto!important;
  width:var(--pp-sdk-optimizer-select-width,240px)!important;
  min-width:var(--pp-sdk-optimizer-select-width,240px)!important;
  max-width:none!important;
  height:var(--control-size-xl)!important;min-height:var(--control-size-xl)!important;
  padding:0 calc(var(--control-gutter-lg)*var(--control-gutter-pill-scaling))!important;
  font-family:var(--font-sans)!important;font-size:var(--control-font-size-md)!important;
  font-weight:var(--font-weight-normal)!important;line-height:var(--font-text-sm-line-height)!important;
  color:var(--color-text)!important;background:var(--color-surface-elevated)!important;
  border:1px solid var(--input-outline-border-color)!important;border-radius:var(--radius-full)!important;
  appearance:auto!important;box-shadow:none!important;margin:0!important;
}
#planView select.pp-sdk-optimizer-select:focus{outline:0!important;border-color:var(--input-outline-border-color-focus)!important}
#planView select.pp-sdk-optimizer-select:focus-visible{outline:2px solid var(--color-ring)!important;outline-offset:2px}
#planView select.pp-sdk-optimizer-select:disabled{opacity:.5;cursor:not-allowed}
`;
function install(){
 if(window.__PP_OPTIMIZER_SETTINGS_SDK_V1__)return;
 window.__PP_OPTIMIZER_SETTINGS_SDK_V1__=true;
 let pending=false;
 const run=()=>{
  pending=false;
  const plan=document.getElementById("planView"),depth=document.getElementById("ppOptimizerDepthSelect");
  if(!plan||!depth)return;
  const objective=[...plan.querySelectorAll("select")].find(s=>s!==depth&&
    [...s.options].some(o=>o.value==="duration")&&[...s.options].some(o=>["cycles","wait","idle","balanced"].includes(o.value)));
  if(!objective)return;
  const controls=[objective,depth],labels=[null,document.getElementById("ppOptimizerDepthLabel")];
  const canvas=document.createElement("canvas").getContext("2d");
  let width=240;
  if(canvas){
   canvas.font="400 14px "+(getComputedStyle(plan).fontFamily||"system-ui");
   for(const s of controls)for(const o of s.options)width=Math.max(width,Math.ceil(canvas.measureText(o.textContent.trim()).width)+64);
  }
  for(const [i,s] of controls.entries()){
   if(!s.classList.contains("pp-sdk-optimizer-select"))s.classList.add("pp-sdk-optimizer-select","pp-sdk-plan-native-field");
   const v=width+"px";if(s.style.getPropertyValue("--pp-sdk-optimizer-select-width")!==v)s.style.setProperty("--pp-sdk-optimizer-select-width",v);
   let label=labels[i]||[...plan.querySelectorAll("label")].find(l=>l.htmlFor&&l.htmlFor===s.id);
   let group=s.parentElement;
   // Find the narrow common control wrapper, not the entire Gantt header.
   for(let p=s.parentElement;p&&p!==plan&&!p.matches(".gantt-head");p=p.parentElement){
    if(p.querySelectorAll("select").length!==1)break;
    const siblings=[...p.children].filter(e=>e!==s&&!e.contains(s)&&e.textContent.trim());
    const local=label&&p.contains(label)?label:siblings.find(e=>/^(optimi[sz]e for|optimization depth|оптимизировать|глубина оптимизации)/i.test(e.textContent.trim()));
    if(local){label=local;group=p;break}
    if(p!==s.parentElement&&p.querySelector("button"))break;
   }
   if(group&&group.querySelectorAll("select").length===1)group.classList.add("pp-sdk-optimizer-setting");
   if(label&&label!==group&&!label.contains(s))label.classList.add("pp-sdk-optimizer-setting-label");
  }
 };
 const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(run)}};
 const start=()=>{const p=document.getElementById("planView");if(p)new MutationObserver(schedule).observe(p,{childList:true,subtree:true,characterData:true});schedule()};
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
 document.addEventListener("change",e=>{if(e.target?.id==="ppLanguageSelect")schedule()});
 window.addEventListener("resize",schedule);
}
function transform(html,css,script){
 if(typeof html!=="string"||!html.includes("PP_PLAN_PRODUCTION_SDK_V1")||html.includes("PP_OPTIMIZER_SETTINGS_SDK_V1"))return html;
 if(html.split("</head>").length!==2||html.split("</body>").length!==2)throw Error("Optimizer SDK HTML anchors");
 return html.replace("</head>",()=>'<style id="ppOptimizerSettingsSdkStyle">/* PP_OPTIMIZER_SETTINGS_SDK_V1 */\n'+css+"</style></head>").replace("</body>",()=>'<script id="ppOptimizerSettingsSdkScript">('+script+')();</script></body>');
}
export function patchPreview(html){return transform(html,css,install.toString())}
export function patchSource(source){
 const anchor="function ppPlanProductionSdkPage(html){";
 assert(source.includes("PP_PLAN_PRODUCTION_SDK_V1"),"Plan SDK must already exist");
 assert(!source.includes("PP_OPTIMIZER_SETTINGS_SDK_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Existing Plan SDK transform");
 return source.replace(anchor,"function ppPlanProductionSdkOriginalPage(html){")+"\nfunction ppPlanProductionSdkPage(html){return ("+transform.toString()+")(ppPlanProductionSdkOriginalPage(html),"+JSON.stringify(css)+","+JSON.stringify(install.toString())+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
