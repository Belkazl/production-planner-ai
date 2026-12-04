/* LIFTORBIT_GA4_PLANNER_V1. Keep the existing authentication and optimization handler authoritative. */
const loGa4Id="G-4907YG5CNY";
const loGa4Secret=(()=>{
 try{
  const x=require("node:fs").readFileSync("/run/secrets/liftorbit_ga4_mp","utf8").trim();
  return /^[A-Za-z0-9_-]{10,256}$/.test(x)?x:"";
 }catch{return ""}
})();
const loGa4Jobs=new Map(),loGa4Seen=new Map();
let loGa4InFlight=0;
function loGa4Cookie(req,name){
 const raw=req.headers.get("cookie")||"";
 if(raw.length>8192)return "";
 const all=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(name+"="));
 if(all.length!==1)return "";
 return all[0].slice(name.length+1);
}
function loGa4Context(req){
 if(!loGa4Secret||req.headers.get("sec-fetch-site")!=="same-origin")return null;
 if(req.method==="POST"&&(req.headers.get("origin")!=="https://app.liftorbit.app"||!ppRequireSameOrigin(req)))return null;
 const h=(req.headers.get("x-liftorbit-ga4-consent")||"").match(/^v1:(\d{1,20}\.\d{1,20}):(\d{1,15})$/);
 if(!h)return null;
 // Only read analytics cookies; never mutate cookies or send an auth/session/account token.
 const cid=loGa4Cookie(req,"_ga").match(/^GA\d+\.\d+\.(\d{1,20}\.\d{1,20})$/)?.[1];
 const sid=loGa4Cookie(req,"_ga_4907YG5CNY");
 // A session cookie is an officially supported Measurement Protocol session_id format.
 const gaSession=/^GS[12]\.\d+\.[A-Za-z0-9.$_-]{1,180}$/.test(sid)?sid:null;
 return {client_id:cid||h[1],session_id:cid&&gaSession?gaSession:h[2],browser_id:h[1]};
}
function loGa4Trim(map,max){
 const now=Date.now();
 for(const [k,v] of map)if(v.until<=now)map.delete(k);
 while(map.size>=max)map.delete(map.keys().next().value);
}
function loGa4Send(context,name,extra={}){
 if(!loGa4Secret||!context||loGa4InFlight>=8||
 !["sign_up","project_created","optimization_started","optimization_completed"].includes(name))return;
 const params={session_id:context.session_id,page_location:"https://app.liftorbit.app/"};
 if(name==="sign_up")params.method="email";
 if(name==="project_created")params.first_project=extra.first_project===1?1:0;
 const body={client_id:context.client_id,consent:{ad_user_data:"DENIED",ad_personalization:"DENIED"},events:[{name,params}]};
 const url=new URL("https://region1.google-analytics.com/mp/collect");
 url.searchParams.set("measurement_id",loGa4Id);url.searchParams.set("api_secret",loGa4Secret);
 loGa4InFlight++;
 // Do not await analytics, retry jobs, log URLs or alter the original response.
 void fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(5000)}).then(
  r=>{if(!r.ok)console.warn("LO_GA4_DELIVERY_REJECTED",r.status);if(r.body)void r.body.cancel().catch(()=>{})},
  ()=>console.warn("LO_GA4_DELIVERY_UNAVAILABLE")
 ).finally(()=>loGa4InFlight--);
}
function loGa4Once(key,context,name,extra){
 loGa4Trim(loGa4Seen,4096);if(loGa4Seen.has(key))return;
 loGa4Seen.set(key,{until:Date.now()+86400000});loGa4Send(context,name,extra);
}
function loGa4PlanValid(p){return !!p&&p.valid!==false&&Array.isArray(p.operations)&&p.operations.length>0;}
function loGa4Observe(req,res,context){
 if(!context||!res.ok)return;
 const u=new URL(req.url),path=u.pathname;
 // Save acknowledgements are authoritative in the native DB persistence shim.
 if(req.method==="POST"&&path==="/api/db-storage"){
  const m=(req.headers.get("x-liftorbit-ga4-project")||"").match(/^([a-f0-9-]{36}):([01])$/i);
  if(m&&res.headers.get("content-type")?.toLowerCase().includes("application/json")){
   try{void res.clone().json().then(data=>{if(data?.ok!==false)loGa4Once("project:"+context.browser_id+":"+m[1],context,"project_created",{first_project:Number(m[2])})}).catch(()=>{})}catch{}
  }
  return;
 }
 const register=req.method==="POST"&&path==="/api/auth/register";
 const start=req.method==="POST"&&path==="/api/plan";
 const progress=req.method==="GET"&&path==="/api/plan-progress"&&(u.searchParams.has("ppNoCache")||u.searchParams.has("ppReconnect")||u.search==="");
 if(!register&&!start&&!progress)return;
 const sessionKey=start||progress?ppSecureSessionKey(req):"";
 loGa4Trim(loGa4Jobs,1024);
 if(progress&&!loGa4Jobs.has(sessionKey))return;
 if(!res.headers.get("content-type")?.toLowerCase().includes("application/json"))return;
 // Read only a clone of the existing response, never the request's credentials/model.
 let clone;try{clone=res.clone()}catch{return}
 void clone.json().then(data=>{
  if(register){
   if(res.status===200&&data?.ok!==false&&(data?.ok===true||res.headers.has("set-cookie")))
    loGa4Send(context,"sign_up");
   return;
  }
  if(start){
   if(res.status===202&&data?.ok===true&&data.started===true&&typeof data.job_id==="string"&&/^[A-Za-z0-9_.:-]{1,160}$/.test(data.job_id)){
    if(data.joined===true)return;
    const job={id:data.job_id,browser_id:context.browser_id,until:Date.now()+86400000};
    loGa4Jobs.set(sessionKey,job);
    loGa4Once("start:"+sessionKey+":"+job.id,context,"optimization_started");
   }else if(res.status===200&&data?.ok===true&&loGa4PlanValid(data)){
    loGa4Send(context,"optimization_started");loGa4Send(context,"optimization_completed");
   }
   return;
  }
  const job=loGa4Jobs.get(sessionKey);
  if(!job||job.browser_id!==context.browser_id||data?.job_id!==job.id)return;
  if(data.ok===true&&data.success===true&&data.running===false&&data.phase==="completed"&&loGa4PlanValid(data.result)){
   loGa4Once("complete:"+sessionKey+":"+job.id,context,"optimization_completed");
   loGa4Jobs.delete(sessionKey);
  }else if(data.running===false&&["cancelled","failed","timed_out","invalid","stale","interrupted"].includes(data.phase)){
   loGa4Jobs.delete(sessionKey);
  }
 }).catch(()=>{});
}
function loGa4Inject(html){
 if(typeof html!=="string"||html.includes('id="lo-ga4-planner-runtime"')||
 !/<head\b[^>]*>/i.test(html)||(!html.includes('id="loginPanel"')&&!html.includes("projectManagerJsV2")))return html;
 const code=Buffer.from(LO_GA4_CLIENT_BASE64,"base64").toString("utf8");
 return html.replace(/<head\b[^>]*>/i,m=>m+'<script id="lo-ga4-planner-runtime">'+code+'</script>');
}
async function ppAuthenticatedHandler(req){
 const path=new URL(req.url).pathname;
 let context=null;
 try{if(path==="/api/auth/register"||path==="/api/db-storage"||path==="/api/plan"||path==="/api/plan-progress")context=loGa4Context(req)}catch{}
 const res=await loGa4OriginalAuthenticatedHandler(req);
 if(context)try{loGa4Observe(req,res,context)}catch{}
 if(!loGa4Secret||req.method!=="GET"||path!=="/"||!res.ok||
 !res.headers.get("content-type")?.toLowerCase().includes("text/html"))return res;
 const html=await res.text(),out=loGa4Inject(html),headers=new Headers(res.headers);
 if(out!==html){
  headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
  const policy=headers.get("content-security-policy");
  if(policy){
   const code=Buffer.from(LO_GA4_CLIENT_BASE64,"base64").toString("utf8");
   const hash="'sha256-"+require("node:crypto").createHash("sha256").update(code).digest("base64")+"'";
   const rules=policy.split(";").map(s=>s.trim()).filter(Boolean);
   // Preserve existing unsafe-inline behavior; adding a hash would otherwise disable it.
   for(const name of ["script-src","script-src-elem"]){
    const i=rules.findIndex(s=>s.split(/\s+/)[0]===name);
    if(i>=0){const tokens=rules[i].split(/\s+/);if(!tokens.includes("'none'")&&(!tokens.includes("'unsafe-inline'")||tokens.some(t=>t.startsWith("'sha")||t.startsWith("'nonce-"))))rules[i]+=" "+hash;}
   }
   headers.set("content-security-policy",rules.join("; "));
  }
 }
 return new Response(out,{status:res.status,statusText:res.statusText,headers});
}
