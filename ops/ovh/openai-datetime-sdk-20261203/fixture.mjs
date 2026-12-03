import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
async function verifySearchFrameChain(searchField,phase,index){
 const frame=await searchField.evaluate(input=>{
  const search=input.closest('[class*="Search"]');
  if(!search)throw Error("Official SDK Search container not found");
  const owner=search.querySelector('[data-variant="outline"][data-has-start-adornment]');
  if(!owner||!owner.contains(input))throw Error("Official SDK Input.Container not found");
  const snap=(node,pseudo)=>{
   const s=getComputedStyle(node,pseudo);
   const widths=["Top","Right","Bottom","Left"].map(x=>s["border"+x+"Width"]);
   const styles=["Top","Right","Bottom","Left"].map(x=>s["border"+x+"Style"]);
   return {display:s.display,borders:widths,styles,shadow:s.boxShadow,outline:s.outlineStyle,outlineWidth:s.outlineWidth,content:pseudo?s.content:undefined};
  };
  const chain=[];
  for(let n=input;n;n=n.parentElement){
   chain.push({tag:n.tagName,cls:typeof n.className==="string"?n.className:"",owner:n===owner,
    main:snap(n),before:snap(n,"::before"),after:snap(n,"::after")});
   if(n===search)break;
  }
  return {chain,ownerWidth:owner.getBoundingClientRect().width,inputWidth:input.getBoundingClientRect().width};
 });
 const hasBorder=s=>s.borders.some((n,i)=>parseFloat(n)>0&&s.styles[i]!=="none"&&s.styles[i]!=="hidden");
 const paints=s=>s.display!=="none"&&s.display!=="contents"&&(hasBorder(s)||s.shadow!=="none"||(s.outline!=="none"&&parseFloat(s.outlineWidth)>0));
 const actual=frame.chain.filter(node=>paints(node.main));
 assert.equal(actual.length,1,JSON.stringify({phase,index,frame}));
 assert.equal(actual[0].owner,true,JSON.stringify({phase,index,frame}));
 assert.equal((actual[0].main.shadow.match(/inset/g)||[]).length,1,JSON.stringify({phase,index,frame}));
 for(const node of frame.chain){
  for(const p of [node.before,node.after]){
   if(p.content!=="none"&&p.content!=="normal")assert.equal(paints(p),false,JSON.stringify({phase,index,node}));
  }
 }
 assert.ok(frame.ownerWidth>=140&&frame.inputWidth>=60,JSON.stringify({phase,index,frame}));
 console.log("OPENAI_DATETIME_SEARCH_FRAME_CHAIN_PASS",JSON.stringify({phase,index,chain:frame.chain.map(x=>({cls:x.cls,owner:x.owner,display:x.main.display,borders:x.main.borders,shadow:x.main.shadow}))}));
}
async function verifyTimeMenu(page,index){
 const menu=page.locator(".pp-dt-time-options-menu:visible");
 await menu.waitFor({state:"visible"});
 const metrics=await menu.evaluate((el,index)=>{
  const box=el.getBoundingClientRect();
  const search=el.querySelector('input[role="combobox"]');
  const options=[...el.querySelectorAll(".pp-dt-time-option")];
  const labels=options.map(o=>{
   const label=o.querySelector(".pp-dt-time-option-label");
   const range=document.createRange();range.selectNodeContents(label);
   const text=range.getBoundingClientRect(),outer=o.getBoundingClientRect();
   let left=box.left,right=box.right;
   for(let p=label.parentElement;p&&p!==el;p=p.parentElement){
    const c=getComputedStyle(p),r=p.getBoundingClientRect();
    if(/hidden|clip|auto|scroll/.test(c.overflowX)){left=Math.max(left,r.left+p.clientLeft);right=Math.min(right,r.left+p.clientLeft+p.clientWidth)}
   }
   return {value:label.textContent,visibleWidth:Math.max(0,Math.min(text.right,right)-Math.max(text.left,left)),textWidth:text.width,textHeight:text.height,rowWidth:outer.width};
  });
  const list=options[0]?.parentElement;
  return {index,width:box.width,search:search?.getBoundingClientRect().width,count:labels.length,scrollWidth:list?.scrollWidth,clientWidth:list?.clientWidth,labels};
 },index);
 assert.equal(metrics.count,index===0?24:60,JSON.stringify(metrics));
 assert.ok(metrics.width>=179&&metrics.width<=181,JSON.stringify(metrics));
 assert.ok(metrics.search>=60,JSON.stringify(metrics));
 assert.ok(metrics.scrollWidth<=metrics.clientWidth+1,JSON.stringify(metrics));
 for(const label of metrics.labels){
  assert.match(label.value,/^\d\d$/);
  assert.ok(label.textWidth>=12&&label.textHeight<=24&&label.rowWidth>=100&&label.visibleWidth>=label.textWidth-1,JSON.stringify({metrics:{...metrics,labels:undefined},label}));
 }
 const searchField=menu.locator('input[role="combobox"]');
 await searchField.focus();
 const border=await searchField.evaluate(input=>{
  const outer=input.closest('[data-variant="outline"][data-has-start-adornment]');
  if(!outer)throw Error("Official SDK Input.Container not found");
  const a=getComputedStyle(input),b=getComputedStyle(outer);
  const widths=s=>[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth];
  return {inputBorders:widths(a),inputShadow:a.boxShadow,inputOutline:a.outlineStyle,inputRadius:a.borderRadius,
    inputBackground:a.backgroundColor,inputPaddingLeft:a.paddingLeft,outerBorders:widths(b),outerOutline:b.outlineStyle,
    outerShadow:b.boxShadow,outerRadius:b.borderRadius,focused:document.activeElement===input};
 });
 assert.ok(border.focused,JSON.stringify(border));
 assert.deepEqual(border.inputBorders,["0px","0px","0px","0px"],JSON.stringify(border));
 assert.equal(border.inputShadow,"none",JSON.stringify(border));
 assert.equal(border.inputOutline,"none",JSON.stringify(border));
 assert.equal(border.inputRadius,"0px",JSON.stringify(border));
 assert.equal(border.inputBackground,"rgba(0, 0, 0, 0)",JSON.stringify(border));
 assert.equal(border.inputPaddingLeft,"0px",JSON.stringify(border));
 assert.deepEqual(border.outerBorders,["0px","0px","0px","0px"],JSON.stringify(border));
 assert.equal(border.outerOutline,"none",JSON.stringify(border));
 assert.equal((border.outerShadow.match(/inset/g)||[]).length,1,JSON.stringify(border));
 assert.notEqual(border.outerRadius,"0px",JSON.stringify(border));
 // Let legacy DOM decoration and delayed CSS/focus transitions finish.
 await page.waitForTimeout(900);
 await verifySearchFrameChain(searchField,"settled-focused",index);
 await searchField.blur();
 await page.waitForTimeout(180);
 await verifySearchFrameChain(searchField,"settled-unfocused",index);
 // Reproduce the reported nested outline even when an old decorator
 // wraps the real SDK search input after its initial render.
 await searchField.evaluate(input=>{
  const wrapper=document.createElement("span");
  wrapper.className="pp-sdk-InputContainer pp-dt-legacy-wrap-test";
  wrapper.dataset.variant="outline";wrapper.dataset.pill="";
  wrapper.style.cssText="display:flex;border:1px solid red!important;box-shadow:0 0 0 1px red!important;border-radius:9999px!important;outline:1px solid red!important;background:white!important;padding:12px!important";
  // A legacy class, rather than inline !important, models real app CSS.
  wrapper.removeAttribute("style");
  input.before(wrapper);wrapper.append(input);
 });
 const hostileStyle=await page.addStyleTag({content:'html body .pp-dt-legacy-wrap-test{display:flex!important;border:1px solid red!important;box-shadow:0 0 0 1px red!important;border-radius:9999px!important;outline:1px solid red!important;background:white!important;padding:12px!important}.pp-dt-legacy-wrap-test::before{content:"";position:absolute;inset:0;border:1px solid red!important}'});
 try{
  await verifySearchFrameChain(searchField,"legacy-nested-wrapper",index);
  assert.equal(await searchField.evaluate(input=>getComputedStyle(input.parentElement).display),"contents");
 }finally{
  await searchField.evaluate(input=>{const wrapper=input.parentElement;wrapper.before(input);wrapper.remove()});
  await hostileStyle.evaluate(el=>el.remove());
 }
 await searchField.focus();
 console.log("OPENAI_DATETIME_SEARCH_SINGLE_OUTLINE_PASS",JSON.stringify({index,...border}));
 console.log("OPENAI_DATETIME_NUMERIC_MENU_LAYOUT_PASS",JSON.stringify({...metrics,labels:metrics.labels.slice(0,2)}));
}
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1200,height:850},timezoneId:"Europe/Ljubljana",locale:"en-US"});
 const errors=[],messages=[];page.on("pageerror",e=>{errors.push(e.message);console.log("PICKER_PAGE_ERROR",e.stack||e.message)});page.on("console",m=>{if(m.type()==="error")messages.push(m.text().slice(0,500))});
 await page.route("https://datetime-fixture.invalid/",route=>route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><html></html>"}));
 await page.goto("https://datetime-fixture.invalid/");
 await page.setContent('<html lang="en"><head><style>body{font-family:Arial;margin:24px}button{background:red}#untouched{height:31px;background:rgb(10,20,30)}.pp-sdk-InputContainer{border:1px solid red;border-radius:20px;display:inline-flex;width:280px;height:40px}form{display:flex;flex-direction:column;align-items:flex-start;gap:14px}input{width:176px;height:40px}html body input[type=text]{border:1px solid #999!important;border-radius:9999px!important;background:white!important;padding:0 12px!important}html body input[type=text]:focus{box-shadow:0 0 0 1px #999!important;outline:1px solid #999!important}</style></head><body><button id="untouched">Original button</button><form><label>Planning start <input id="date" type="date" value="2026-11-30" min="2026-11-01" max="2026-12-31" required></label><label>Planning time <input id="time" type="time" value="08:00" required></label><div class="pp-sdk-InputContainer"><input id="delivery" type="datetime-local" value="2026-12-02T10:00"></div><input id="disabled" type="time" value="09:00" disabled><input id="range" type="time" value="08:00" min="08:00" max="18:00" step="900"><label>Real planning date <input id="ppPlanningStartDate" type="date" value="2026-11-30"></label><label>Real planning time <input id="ppPlanningStartTime" type="time" value="08:00"></label><div id="dynamic"></div></form></body></html>');
 await page.evaluate(()=>{window.changes=[];for(const name of ["input","change"])document.addEventListener(name,e=>{if(e.target instanceof HTMLInputElement&&e.target.id)window.changes.push([e.target.id,name,e.target.value])});document.querySelector("form").addEventListener("submit",e=>{e.preventDefault();throw Error("Picker submitted the form")})});
 await page.addStyleTag({content:readFileSync(new URL("./dist/sdk-datetime.css",import.meta.url),"utf8")});
 await page.addScriptTag({content:readFileSync(new URL("./dist/sdk-datetime.js",import.meta.url),"utf8")});
 const host=id=>page.locator("#"+id+" + .pp-dt-root");
 const date=id=>host(id).locator(".pp-dt-date-trigger");
 const time=id=>host(id).locator(".pp-dt-time-trigger");
 const native=id=>page.locator("#"+id);
 try{await page.waitForFunction(()=>window.__PP_DATE_TIME_SDK__?.inspect().length===7&&window.__PP_DATE_TIME_SDK__.inspect().every(e=>e.ready),null,{timeout:10000})}catch(e){console.log("PICKER_FIXTURE_MOUNT_DIAGNOSTICS",JSON.stringify({errors,messages,dom:await page.evaluate(()=>({state:window.__PP_DATE_TIME_SDK__?.inspect(),inputs:[...document.querySelectorAll("input")].map(i=>({type:i.type,id:i.id,rect:i.getBoundingClientRect().toJSON(),host:i.nextElementSibling?.outerHTML.slice(0,450)}))}))}));throw e}
 assert.equal(await date("date").innerText(),"30.11.2026");
 assert.equal(await time("time").innerText(),"08:00");
 for(const id of ["ppPlanningStartDate","ppPlanningStartTime"]){
  assert.equal(await host(id).locator('button[aria-label="Clear current value"]').count(),0,"Mandatory planning controls cannot be cleared");
 }
 assert.equal(await date("delivery").locator('button[aria-label="Clear current value"]').count(),1,"Optional date can still be cleared");
 assert.equal(await time("delivery").locator('button[aria-label="Clear current value"]').count(),0,"Avoid duplicate clear buttons in combined fields");
 assert.equal(await native("date").getAttribute("type"),"date");
 assert.equal(await native("time").getAttribute("type"),"time");
 assert.equal(await native("delivery").getAttribute("type"),"datetime-local");
 assert.equal(await native("date").getAttribute("aria-hidden"),"true");
 assert.equal(await page.locator("#untouched").evaluate(b=>getComputedStyle(b).backgroundColor),"rgb(10, 20, 30)","SDK CSS must not leak");
 for(const trigger of [date("date"),time("time"),date("delivery"),time("delivery")]){
  const state=await trigger.evaluate(e=>({height:e.getBoundingClientRect().height,radius:getComputedStyle(e).borderRadius,font:getComputedStyle(e).fontSize,weight:getComputedStyle(e).fontWeight}));
  assert.equal(state.height,40,JSON.stringify(state));assert.equal(state.radius,"9999px",JSON.stringify(state));assert.equal(state.font,"14px",JSON.stringify(state));
 }
 const calendar=page.locator('[data-calendar]:visible');
 await date("date").click();await calendar.waitFor({state:"visible"});
 const panel=calendar.locator("..").locator("..").locator("..");
 const dimensions=await calendar.evaluate(el=>({width:el.getBoundingClientRect().width,selected:!!el.querySelector("[data-is-selected]"),bg:getComputedStyle(el.querySelector("[data-is-selected] button")).backgroundColor}));
 console.log("OFFICIAL_DATE_CALENDAR_STYLE",JSON.stringify(dimensions));
 assert.equal(dimensions.selected,true);assert.ok(dimensions.width>=200);assert.notEqual(dimensions.bg,"rgb(255, 0, 0)");
 await calendar.locator("button").filter({hasText:/^15$/}).click();
 await page.waitForFunction(()=>document.getElementById("date").value==="2026-11-15");
 await calendar.waitFor({state:"hidden",timeout:5000});
 async function choosePart(index,v){
  const part=page.locator(".pp-dt-time-part-"+index+":visible");
  await part.click();
  await verifyTimeMenu(page,index);
  const option=page.getByRole("option",{name:v,exact:true}).filter({visible:true});
  await option.click();
  await page.waitForFunction(({index,v})=>document.querySelector(".pp-dt-time-part-"+index)?.textContent.trim()===v,{index,v});
 }
 async function chooseTime(id,h,m){
  await time(id).click();
  await page.locator(".pp-dt-time-panel:visible").waitFor();
  await choosePart(0,h);await choosePart(1,m);
  await page.locator(".pp-dt-time-panel:visible").getByRole("button",{name:"Apply",exact:true}).click();
 }
 await chooseTime("time","19","15");
 await page.waitForFunction(()=>document.getElementById("time").value==="19:15");
 await page.locator(".pp-dt-time-panel:visible").waitFor({state:"hidden",timeout:5000});
 await chooseTime("delivery","17","25");
 await page.waitForFunction(()=>document.getElementById("delivery").value==="2026-12-02T17:25");
 await page.locator(".pp-dt-time-panel:visible").waitFor({state:"hidden",timeout:5000});
 await date("delivery").click();
 await calendar.waitFor({state:"visible"});
 await calendar.locator("button").filter({hasText:/^8$/}).click();
 await page.waitForFunction(()=>document.getElementById("delivery").value==="2026-12-08T17:25");
 await calendar.waitFor({state:"hidden",timeout:5000});
 // Exact required native value and events are preserved, not converted to UTC.
 const changes=await page.evaluate(()=>window.changes);
 for(const id of ["date","time","delivery"]){assert.ok(changes.some(x=>x[0]===id&&x[1]==="input"));assert.ok(changes.some(x=>x[0]===id&&x[1]==="change"))}
 assert.equal(await time("disabled").getAttribute("aria-disabled"),"true");
 await time("disabled").click({force:true});assert.equal(await page.locator(".pp-dt-time-panel:visible").count(),0);
 await chooseTime("range","07","00");
 assert.equal(await native("range").inputValue(),"08:00","minimum time must remain authoritative");
 await page.keyboard.press("Escape");await page.locator(".pp-dt-time-panel:visible").waitFor({state:"hidden",timeout:5000});
 await page.evaluate(()=>{document.getElementById("date").value="2026-12-03";document.getElementById("dynamic").innerHTML='<label>New break <input id="dynamic-time" type="time" value="12:30"></label>'});
 await page.waitForFunction(()=>document.querySelector("#date + .pp-dt-root .pp-dt-date-trigger")?.textContent.includes("03.12.2026")&&document.querySelector("#dynamic-time + .pp-dt-root[data-ready]"));
 assert.equal(await time("dynamic-time").innerText(),"12:30");
 await page.evaluate(()=>document.getElementById("dynamic").replaceChildren());
 await page.waitForFunction(()=>!window.__PP_DATE_TIME_SDK__.inspect().some(e=>e.id==="dynamic-time"));
 await page.waitForTimeout(650);
 const before=await page.evaluate(()=>window.__PP_DATE_TIME_SDK__.stats());
 const frameTest=await page.evaluate(async()=>{
  const area=document.createElement("div");area.style.cssText="position:absolute;left:-20000px;top:0;width:800px;height:300px;contain:strict";
  document.body.append(area);
  const start=performance.now();
  for(let f=0;f<18;f++){
   const fragment=document.createDocumentFragment();
   for(let i=0;i<650;i++){
    const bar=document.createElement("div");bar.className="synthetic-gantt-bar";
    const text=document.createElement("span");text.textContent="OP-"+i;bar.append(text);fragment.append(bar);
   }
   area.replaceChildren(fragment);
   await new Promise(requestAnimationFrame);
  }
  area.remove();return {frames:18,mutations:11700,elapsedMs:Math.round(performance.now()-start)};
 });
 await page.waitForTimeout(750);
 const after=await page.evaluate(()=>window.__PP_DATE_TIME_SDK__.stats());
 assert.equal(before.fullScans,1);
 assert.equal(after.fullScans,before.fullScans,"No repeated global DOM scans");
 assert.equal(after.renders,before.renders,"Unrelated Gantt DOM churn must not rerender picker roots");
 assert.ok(after.checked-before.checked<=2,"Unrelated Gantt DOM changes must not reconcile date/time controls: "+JSON.stringify({before,after}));
 console.log("OPENAI_DATETIME_GANTT_ISOLATION_PASS",JSON.stringify({frameTest,before,after}));
 assert.deepEqual(errors,[]);
 console.log("OPENAI_SDK_DATETIME_FIXTURE_INTERACTION_AND_NATIVE_VALIDATION_PASS");
}finally{await browser.close()}
