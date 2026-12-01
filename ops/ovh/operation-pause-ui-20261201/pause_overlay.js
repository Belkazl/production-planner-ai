/* Actual idle intervals inside a single logical operation. No plan mutation. */
function ppOperationPauseIntervals(row){
 const eps=3e-6;
 if(!row||row.is_setup===true||row.phase==="setup"||row.type==="setup"||
    !Array.isArray(row.work_intervals)||row.work_intervals.length<2)return [];
 const start=Number(row.start_min),end=Number(row.end_min),duration=end-start;
 const work=Number(row.work_duration_min),pause=Number(row.pause_duration_min);
 if(![start,end,work,pause].every(Number.isFinite)||duration<=0||work<=0||pause<=eps||
    Math.abs(duration-work-pause)>eps)return [];
 let last=start,total=0;
 const gaps=[];
 for(const [i,w] of row.work_intervals.entries()){
  if(!w||w.start_min==null||w.end_min==null)return [];
  const a=Number(w.start_min),b=Number(w.end_min);
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||a<last-eps||b>end+eps||
     (!i&&Math.abs(a-start)>eps))return [];
  if(a-last>eps)gaps.push({start:last,end:a,left:100*(last-start)/duration,width:100*(a-last)/duration});
  last=b;total+=b-a;
 }
 if(Math.abs(last-end)>eps||Math.abs(total-work)>eps||
    Math.abs(gaps.reduce((s,g)=>s+g.end-g.start,0)-pause)>eps)return [];
 return gaps;
}
function ppInstallOperationPauseOverlay(){
 if(window.__PP_OPERATION_PAUSE_OVERLAY_V1__)return;
 window.__PP_OPERATION_PAUSE_OVERLAY_V1__=true;
 const root=document.getElementById("planView");
 if(!root)return;
 const painted=new WeakMap();
 let scheduled=false;
 const ru=()=>String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
 function render(){
  scheduled=false;
  const russian=ru();
  const word=russian?"Перерыв":"Break";
  const minutes=value=>new Intl.NumberFormat(russian?"ru":"en",{maximumFractionDigits:2}).format(value)+(russian?" мин":" min");
  for(const bar of root.querySelectorAll(".pg2-bar,.pp3-bar")){
   const row=bar.__ppOperation;
   const gaps=ppOperationPauseIntervals(row);
   const signature=JSON.stringify([russian,gaps]);
   const prev=painted.get(bar);
   if(prev?.signature===signature)continue;
   if(prev){
    for(const segment of bar.querySelectorAll(":scope > .pp-operation-pause-segment"))segment.remove();
    bar.title=prev.title;
    if(prev.aria===null)bar.removeAttribute("aria-label");else bar.setAttribute("aria-label",prev.aria);
   }
   const title=bar.title,aria=bar.getAttribute("aria-label");
   painted.set(bar,{signature,title,aria});
   bar.classList.toggle("pp-has-operation-pause",gaps.length>0);
   if(!gaps.length)continue;
   const label=word+": "+minutes(gaps.reduce((sum,g)=>sum+g.end-g.start,0));
   for(const g of gaps){
    const segment=document.createElement("span");
    segment.className="pp-operation-pause-segment";
    segment.style.left=g.left+"%";segment.style.width=g.width+"%";
    segment.dataset.startMin=String(g.start);segment.dataset.endMin=String(g.end);
    segment.setAttribute("aria-hidden","true");
    const text=document.createElement("span");text.className="pp-operation-pause-label";
    text.textContent=word;segment.append(text);bar.append(segment);
   }
   bar.title=[title,label].filter(Boolean).join(" · ");
   bar.setAttribute("aria-label",[aria||title,label].filter(Boolean).join(" · "));
  }
 }
 const schedule=()=>{if(!scheduled){scheduled=true;requestAnimationFrame(render)}};
 new MutationObserver(records=>{
  if(records.some(r=>!(r.target.nodeType===1?r.target:r.target.parentElement)?.closest?.(".pp-operation-pause-segment")))schedule();
 }).observe(root,{childList:true,subtree:true});
 document.addEventListener("change",e=>{if(e.target?.id==="ppLanguageSelect")schedule()});
 schedule();
}
