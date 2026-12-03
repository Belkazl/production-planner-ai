import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import postcss from "postcss";
const dir=new URL("./",import.meta.url);
const file=new URL("dist/sdk-datetime.css",dir);
const css=readFileSync(file,"utf8");
const root=postcss.parse(css);
const host=':is(#pp-dt-specificity,.pp-dt-root,[data-radix-popper-content-wrapper],body > :has(> [data-radix-popper-content-wrapper]))';
// LiftOrbit already has unlayered CSS. Keep all SDK declarations, but scope
// and flatten cascade layers so they cannot reset the rest of the application.
root.walkAtRules("layer",rule=>{if(rule.nodes)rule.replaceWith(...rule.nodes);else rule.remove()});
root.walkRules(rule=>{
 for(let p=rule.parent;p;p=p.parent){
  if(p.type==="rule"||(p.type==="atrule"&&/keyframes$/.test(p.name)))return;
 }
 const next=[];
 for(const raw of rule.selectors){
  let s=raw.trim();
  if(s===":root"||s===":host"||s==="html"||s==="body"||s===":where([data-theme])"){next.push(host);continue}
  if(s.includes(":root")||s.includes(":host")){next.push(s.replace(/:root|:host/g,host));continue}
  if(s==="*"||s.startsWith("::")){next.push(s==="*"?host:host+s);next.push(host+" "+s);continue}
  next.push(host+" "+s);
 }
 rule.selectors=[...new Set(next)];
});
const output=root.toString()+"\n"+readFileSync(new URL("adapter.css",dir),"utf8");
const uncompiled=[];
root.walkAtRules(rule=>{if(["import","theme","mixin"].includes(rule.name))uncompiled.push(rule.toString().slice(0,200))});
if(uncompiled.length)throw Error("Uncompiled SDK CSS directives: "+JSON.stringify(uncompiled.slice(0,12)));
if(!output.includes("CalendarWrapper")||!output.includes("SelectControl")||!output.includes("--color-text:"))throw Error("Missing official component CSS");
writeFileSync(file,output);
console.log("OPENAI_SDK_DATETIME_SCOPED_CSS_PASS",output.length);
