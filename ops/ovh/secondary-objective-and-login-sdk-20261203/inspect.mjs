import fs from "node:fs";
const files=process.argv.slice(2);
const patterns={
 "auth-runtime.js":[/ppAuthLoginPage/,/ppLoginResponse/,/select/i,/language/i,/localStorage/i],
 "python-ga-upstream.mjs":[/fitness/i,/score/i,/objective/i,/best/i,/candidate/i,/duration/i,/idle/i,/wait/i,/sort\(/i,/max\(/i,/min\(/i],
 "full_runtime_adapter.py":[/fitness/i,/score/i,/objective/i,/best/i,/candidate/i,/duration/i,/idle/i,/wait/i,/sort\(/i,/max\(/i,/min\(/i],
 "restart-optimizer-ui.js":[/prefersNew/,/keyFor/,/ppGaQualityFloor/,/duration_minutes/,/operator_wait_minutes/,/machine_idle_minutes/]
};
for(const file of files){
 const name=file.split("/").pop(),src=fs.readFileSync(file,"utf8"),lines=src.split(/\r?\n/);
 console.log("\n=== INSPECT",name,"bytes",src.length,"lines",lines.length,"===");
 if(name==="auth-runtime.js"){
  for(const key of ["const ppAuthLoginPage","function ppLoginResponse","PP_LOGIN_PLAN_OPENAI_STYLE_V1"]){
   const i=src.indexOf(key);console.log("\n---",key,"at",i,"---");
   if(i>=0)console.log(src.slice(Math.max(0,i-250),Math.min(src.length,i+6500)));
  }
 }
 const regs=patterns[name]||[];
 let hits=[];
 for(let i=0;i<lines.length;i++)if(regs.some(re=>re.test(lines[i])))hits.push(i);
 const keep=new Set();
 for(const i of hits.slice(0,120))for(let j=Math.max(0,i-3);j<=Math.min(lines.length-1,i+5);j++)keep.add(j);
 let out=[...keep].sort((a,b)=>a-b);
 if(out.length>600)out=out.slice(0,600);
 for(const i of out)console.log(String(i+1).padStart(5),lines[i].slice(0,1200));
 console.log("MATCHES",hits.length,"PRINTED_LINES",out.length);
}