import fs from "node:fs";
const files=process.argv.slice(2).filter(fs.existsSync);
for(const file of files){
 const name=file.split("/").pop(),src=fs.readFileSync(file,"utf8"),lines=src.split(/\r?\n/);
 console.log("\n=== INSPECT",name,"bytes",src.length,"lines",lines.length,"===");
 if(name==="auth-runtime.js"){
  for(const key of ["const ppAuthLoginPage","function ppLoginResponse","PP_LOGIN_PLAN_OPENAI_STYLE_V1"]){
   const i=src.indexOf(key);console.log("\n---",key,"at",i,"---");
   if(i>=0)console.log(src.slice(Math.max(0,i-120),Math.min(src.length,i+5600)));
  }
  for(const re of [/language/ig,/select/ig,/English/g,/Русский/g]){
   let m,n=0;while((m=re.exec(src))&&n++<20)console.log("AUTH_MATCH",re.source,m.index,src.slice(Math.max(0,m.index-240),m.index+360).replace(/\n/g," "));
  }
 }
 if(name==="python-ga-upstream.mjs"){
  for(const [a,b] of [[1,90],[350,450],[500,640],[820,920],[920,1080],[1080,1220],[1220,1400]]){
   console.log("\n--- LINES",a,b,"---");for(let i=a-1;i<Math.min(lines.length,b);i++)console.log(String(i+1).padStart(5),lines[i].slice(0,1000));
  }
  for(const re of [/spawn/ig,/python/ig,/worker/ig,/best_preview/ig,/fitness/ig,/score/ig,/objective/ig]){
   let m,n=0;while((m=re.exec(src))&&n++<30)console.log("UPSTREAM_MATCH",re.source,m.index,src.slice(Math.max(0,m.index-180),m.index+320).replace(/\n/g," "));
  }
 }
 if(name==="restart-optimizer-ui.js"){
  for(const key of ["function ppGaQualityFloorV1","const prefersNew","const floor="]){
   const i=src.indexOf(key);console.log("\n---",key,"at",i,"---");if(i>=0)console.log(src.slice(i,Math.min(src.length,i+8000)));
  }
 }
}