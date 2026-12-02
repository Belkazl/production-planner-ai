import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [from,to]=process.argv.slice(2);
let s=readFileSync(from,"utf8");
function one(a,b){assert.equal(s.split(a).length,2,"source drift: "+a);s=s.replace(a,b)}
one('function resetVisiblePlan(){',`function resetVisiblePlan(){
 const id=localStorage.getItem("prodplan.project.active.v2");
 if(id)localStorage.removeItem("pp.kpi.first-best.v1."+String(id).slice(0,170));
 try{if(typeof previousKpiMetrics!=="undefined")previousKpiMetrics=null}catch(_){}
 document.documentElement.classList.add("pp-kpi-no-reference");
 for(const key of ["durDelta","cyclesDelta","waitDelta","idleDelta"]){
  const node=document.getElementById(key);if(node)node.textContent="";
 }
`);
one('function readyContinue(){\n const p=project();\n if(!p)return;',`function readyContinue(){
 const p=project();
 if(!p)return;
 if(window.__ppFreshRestartPending===true||
 (window.__ppFreshRestartMode===true&&String(window.__ppFreshRestartProject)===String(p.id)&&!window.__ppFreshReferencePlan))return;`);
one(' const show=!!entry?.compare;',` const fresh=window.__ppFreshRestartPending===true||
  (window.__ppFreshRestartMode===true&&String(window.__ppFreshRestartProject)===String(project?.id)&&!window.__ppFreshReferencePlan);
 const show=!fresh&&!!entry?.compare;`);
one('function markContinue(){\n const project=currentProject();\n if(!project)return;',`function markContinue(){
 const project=currentProject();
 if(!project)return;
 if(window.__ppFreshRestartPending===true||
 (window.__ppFreshRestartMode===true&&String(window.__ppFreshRestartProject)===String(project.id)&&!window.__ppFreshReferencePlan))return;`);
writeFileSync(to,s);
console.log("FRESH_KPI_RESET_PATCH_PASS");
