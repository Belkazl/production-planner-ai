#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Install Google Analytics 4 basic consent on the landing only.
# No planner, database, DNS, edge configuration, access code or sudoers changes.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo 'Run from the OVH administrator session with sudo.'; exit 2; }
exec 9>/run/lock/liftorbit-landing-favicon.lock
flock -n 9 || { echo 'A landing release is already running.'; exit 2; }
command -v docker >/dev/null
command -v python3 >/dev/null
mapfile -t all < <(docker ps -q --filter label=com.docker.compose.service=landing)
matches=()
for cid in "${all[@]}"; do
 if docker inspect "$cid" | python3 -c 'import json,sys;p=json.load(sys.stdin)[0]["NetworkSettings"]["Ports"] or {};sys.exit(0 if any(x.get("HostIp")=="127.0.0.1" and x.get("HostPort")=="18080" for v in p.values() for x in (v or [])) else 1)';then matches+=("$cid");fi
done
[[ "${#matches[@]}" -eq 1 ]] || { echo 'Cannot uniquely identify production landing; unchanged.'; exit 3; }
cid="${matches[0]}"
label(){ docker inspect --format "{{index .Config.Labels \"$1\"}}" "$cid"; }
project=$(label com.docker.compose.project)
workdir=$(label com.docker.compose.project.working_dir)
config=$(label com.docker.compose.project.config_files)
[[ "$project" == liftorbit-staging && "$workdir" == /* && "$config" == /* && "$config" != *,* ]]
compose=(docker compose --project-name "$project" --project-directory "$workdir" -f "$config")
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
context=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["build"]["context"])')
source=$(realpath "$context/server.ts")
image=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["image"])')
[[ "$source" == /*/liftorbit-staging/server.ts && -f "$source" && ! -L "$context/server.ts" && "$image" == liftorbit/landing:ovh-staging ]]
for p in "$context" "$source" "$workdir" "$config";do
 if sudo -u liftorbit-ci test -w "$p";then echo 'Source is not administrator-controlled; refusing root build.';exit 3;fi
done
# This patch depends on the existing geo protection and never disables it.
grep -q LIFTORBIT_GEO_INDEX_V1 "$source"
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
backup=$(mktemp -d /opt/liftorbit/state/landing-ga4.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
# Find the public footer in the actual served HTML, not the TypeScript source.
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/ > "$backup/public-before.html"
python3 - "$backup/server.ts" "$backup/server.next.ts" "$backup/public-before.html" <<'PY'
from pathlib import Path
import base64, hashlib, json, sys, re
src=Path(sys.argv[1]).read_text(encoding="utf-8")
html=Path(sys.argv[3]).read_text(encoding="utf-8")
if 'this is a private preview' in html.lower() or 'LIFTORBIT_GEO_INDEX_V1' not in src:
    raise SystemExit("Public landing or geographic gate missing; unchanged.")
for mark in ('data-liftorbit-uneed="1"','data-liftorbit-apprater="1"'):
    if html.count(mark)!=1: raise SystemExit("Expected existing footer badges; unchanged.")
if '/* LIFTORBIT_GA4_BASIC_V1 */' in src:
    if 'id="lo-ga4-script"' not in html or 'G-4907YG5CNY' not in html: raise SystemExit("Existing GA4 integration is not active; unchanged.")
    result=src
else:
    if re.search(r'googletagmanager\.com/(?:gtag/js|gtm\.js)|google-analytics\.com/(?:analytics\.js|g/collect)|\bG-4907YG5CNY\b|lo-ga4-consent', html, re.I):
        raise SystemExit("Existing analytics integration detected; unchanged.")
    # No Google tag is loaded before opt-in. Ad consent stays denied.
    js = r'''(function(){
"use strict";
const id="G-4907YG5CNY",key="liftorbit_analytics_consent_v1",days=180;
const panel=document.getElementById("lo-ga4-consent"),settings=document.getElementById("lo-ga4-settings"),accept=document.getElementById("lo-ga4-accept"),reject=document.getElementById("lo-ga4-reject");
if(!panel||!settings||!accept||!reject)return;
let enabled=false,loaded=false;
const disabled={ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",analytics_storage:"denied"};
window.dataLayer=window.dataLayer||[];
function gtag(){window.dataLayer.push(arguments);}
gtag("consent","default",disabled);
function getChoice(){try{const x=JSON.parse(localStorage.getItem(key)||"null");if(x&&["yes","no"].includes(x.value)&&Number.isFinite(x.until)&&x.until>Date.now())return x.value;}catch(e){}return null;}
function saveChoice(value){try{localStorage.setItem(key,JSON.stringify({value,until:Date.now()+days*86400000}));}catch(e){}}
function hide(){panel.style.display="none";settings.setAttribute("aria-expanded","false");}
function show(){panel.style.display="block";settings.setAttribute("aria-expanded","true");}
function safeLocation(){
  const u=new URL(location.origin+location.pathname);
  const original=new URL(location.href);
  for(const name of ["utm_source","utm_medium","utm_campaign","utm_content","utm_term"]){
    const value=original.searchParams.get(name);
    if(value&&/^[a-zA-Z0-9_-]{1,80}$/.test(value))u.searchParams.set(name,value);
  }
  return u.href;
}
function safeReferrer(){try{const u=new URL(document.referrer);return ["https:","http:"].includes(u.protocol)?u.origin+"/":"";}catch(e){return "";}}
function enable(){
  if(loaded)return;
  loaded=true;enabled=true;window["ga-disable-"+id]=false;
  gtag("consent","update",Object.assign({},disabled,{analytics_storage:"granted"}));
  gtag("set","ads_data_redaction",true);
  gtag("set","url_passthrough",false);
  gtag("js",new Date());
  gtag("config",id,{allow_google_signals:false,allow_ad_personalization_signals:false,send_page_view:false,cookie_domain:"liftorbit.app",cookie_expires:days*86400,cookie_update:false,page_location:safeLocation(),page_referrer:safeReferrer()});
  gtag("event","page_view",{page_location:safeLocation(),page_referrer:safeReferrer(),page_title:"LiftOrbit"});
  const script=document.createElement("script");script.async=true;script.src="https://www.googletagmanager.com/gtag/js?id="+id;script.referrerPolicy="no-referrer";document.head.appendChild(script);
}
function removeAnalyticsCookies(){
  try{
    for(const entry of document.cookie.split(";")){
      const name=entry.trim().split("=")[0];
      if(/^_ga(?:_|$)/.test(name)){
        for(const domain of ["","; Domain=liftorbit.app","; Domain="+location.hostname])document.cookie=name+"=; Max-Age=0; Path=/; Secure; SameSite=Lax"+domain;
      }
    }
  }catch(e){}
}
accept.addEventListener("click",function(){saveChoice("yes");hide();enable();});
reject.addEventListener("click",function(){
  saveChoice("no");hide();
  if(loaded){enabled=false;window["ga-disable-"+id]=true;gtag("consent","update",disabled);removeAnalyticsCookies();location.reload();}
  else{window["ga-disable-"+id]=true;removeAnalyticsCookies();}
});
settings.addEventListener("click",function(){if(panel.style.display==="none")show();else hide();});
document.addEventListener("click",function(event){
  if(!enabled)return;
  const a=event.target&&event.target.closest&&event.target.closest("a[href]");
  if(!a)return;
  try{const u=new URL(a.href,location.href);if(u.protocol==="https:"&&u.hostname==="app.liftorbit.app")gtag("event","open_planner",{link_domain:"app.liftorbit.app",transport_type:"beacon"});}catch(e){}
},true);
const choice=getChoice();
if(choice==="yes"){hide();enable();}
else{window["ga-disable-"+id]=true;removeAnalyticsCookies();if(choice==="no")hide();else show();}
})();'''
    panel = '''<div id="lo-ga4-consent" role="region" aria-label="Analytics cookie choices" style="display:none;position:fixed;left:16px;bottom:16px;z-index:10000;box-sizing:border-box;width:min(440px,calc(100% - 32px));padding:20px;border:1px solid #d6dce1;border-radius:16px;background:#fff;color:#172330;box-shadow:0 10px 36px #0002;font:14px/1.5 system-ui,sans-serif;text-align:left"><strong style="display:block;font-size:16px;margin-bottom:8px">Your privacy choices</strong><p style="margin:0 0 16px">We use optional Google Analytics cookies to understand visits and improve LiftOrbit. If you decline, we will not load Google Analytics. You can change your choice anytime in Cookie settings. <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">How Google uses information</a>.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button id="lo-ga4-reject" type="button" style="flex:1;min-width:120px;padding:10px 14px;border:1px solid #172330;border-radius:8px;background:#fff;color:#172330;font:600 14px system-ui;cursor:pointer">Reject analytics</button><button id="lo-ga4-accept" type="button" style="flex:1;min-width:120px;padding:10px 14px;border:1px solid #172330;border-radius:8px;background:#fff;color:#172330;font:600 14px system-ui;cursor:pointer">Accept analytics</button></div></div>'''
    button = '''<button id="lo-ga4-settings" type="button" aria-controls="lo-ga4-consent" aria-expanded="false" style="border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;text-decoration:underline;padding:4px 0">Cookie settings</button>'''
    digest=base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()
    def literal(x): return json.dumps(x,ensure_ascii=True)
    helper=r'''
/* LIFTORBIT_GA4_BASIC_V1 */
const ppGa4Markup = MARKUP;
const ppGa4Settings = SETTINGS;
const ppGa4Hash = HASH;
async function ppGa4Landing(req,response){
  if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;
  const html=await response.text();
  const headers=new Headers(response.headers);
  const original=()=>new Response(html,{status:response.status,statusText:response.statusText,headers});
  if(/this is a private preview/i.test(html)||html.includes('id="lo-ga4-script"'))return original();
  const csp=headers.get("content-security-policy");
  if(!csp)return original();
  const rules=csp.split(";").map(x=>x.trim()).filter(Boolean);
  function allow(name,values){
    const i=rules.findIndex(x=>x.split(/\s+/)[0]===name);
    if(i<0)return false;
    const tokens=rules[i].split(/\s+/);
    if(tokens.includes("'none'"))return false;
    rules[i]=[...new Set([...tokens,...values])].join(" ");
    return true;
  }
  const googleTag="https://www.googletagmanager.com",analytics=["https://google-analytics.com","https://*.google-analytics.com"];
  if(!allow("script-src",[ppGa4Hash,googleTag])||!allow("img-src",[googleTag,...analytics])||!allow("connect-src",[googleTag,...analytics,"https://*.google.com"]))return original();
  if(rules.some(x=>x.split(/\s+/)[0]==="script-src-elem")&&!allow("script-src-elem",[ppGa4Hash,googleTag]))return original();
  let body=0,footer=0;
  const out=await new HTMLRewriter().on("body",{element(el){body++;if(body===1)el.append(ppGa4Markup,{html:true});}}).on(".site-footer .footer-bottom",{element(el){footer++;if(footer===1)el.append(ppGa4Settings,{html:true});}}).transform(new Response(html,{headers:{"content-type":"text/html; charset=utf-8"}})).text();
  if(body!==1||footer!==1)return original();
  headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
  headers.set("content-security-policy",rules.join("; "));
  return new Response(out,{status:response.status,statusText:response.statusText,headers});
}
'''.replace("MARKUP",literal(panel+'<script id="lo-ga4-script">'+js+'</script>')).replace("SETTINGS",literal(button)).replace("HASH",literal("'sha256-"+digest+"'"))
    anchor="return ppUneedPublicFooter(req,ppUneedResponse);"
    if src.count(anchor)!=1:raise SystemExit("Landing response handler anchor changed; unchanged.")
    result=helper+src.replace(anchor,"return ppGa4Landing(req,await ppUneedPublicFooter(req,ppUneedResponse));",1)
Path(sys.argv[2]).write_text(result,encoding="utf-8")
print("LANDING_GA4_SOURCE_PASS")
PY
grep -q LIFTORBIT_GEO_INDEX_V1 "$backup/server.next.ts"
tag="liftorbit/landing:pre-ga4-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$tag"
printf '%s\n' "$tag" > "$backup/rollback-tag"
testcid=""
source_changed=no
replaced=no
accepted=no
wait_landing(){ for i in $(seq 1 36);do if curl -fsS --max-time 3 http://127.0.0.1:18080/health >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
 rc=$?
 trap - EXIT
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 if [[ "$accepted" != yes && "$source_changed" == yes ]];then
  echo 'Rolling back landing GA4 release'
  cp -p "$backup/server.ts" "$source"
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1;wait_landing || rc=6;fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 exit "$rc"
}
trap cleanup EXIT
source_changed=yes
cp "$backup/server.next.ts" "$source"
"${compose[@]}" build landing > "$backup/build.log" 2>&1
testcid=$(docker run -d --network none -e PORT=3000 "$image")
for i in $(seq 1 36);do
 if docker exec "$testcid" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then break;fi;sleep 1
done
# Verify the real rendered public footer, the locked page, and indexability before switching.
docker exec "$testcid" bun -e '
const root="http://127.0.0.1:3000";
for(const country of ["US","SI","XX"]){
 const get=path=>fetch(root+path,{headers:{"X-LiftOrbit-Country":country}});
 const r=await get("/"),html=await r.text(),locked=country!=="US";
 if(r.status!==200||html.toLowerCase().includes("this is a private preview")!==locked||!!r.headers.get("x-robots-tag")!==locked)throw Error("Landing protection mismatch");
 const badge=html.includes("data-liftorbit-uneed=\"1\"")&&html.includes("https://www.uneed.best/tool/liftorbit")&&html.includes("https://www.uneed.best/EMBED3.png")&&html.includes("Launching Soon on Uneed");
 if(badge&&(html.match(/data-liftorbit-uneed="1"/g)||[]).length!==1)throw Error("Duplicate Uneed badge");
 if(badge){let placed=0;await new HTMLRewriter().on(".site-footer .footer-brand a[data-liftorbit-uneed]",{element(){placed++;}}).transform(new Response(html,{headers:{"content-type":"text/html"}})).text();if(placed!==1)throw Error("Badge not inside footer brand column");}
 if(badge!==!locked||locked&&html.includes("https://www.uneed.best/tool/liftorbit"))throw Error("Uneed badge missing or on locked page");
 const ar=html.includes("data-liftorbit-apprater=\"1\"");
 if(ar!==!locked||locked&&html.includes("https://apprater.net/badge.svg"))throw Error("AppRater badge visibility mismatch");
 if(ar){
  let placed=0;
  await new HTMLRewriter().on(".site-footer .footer-brand a[data-liftorbit-apprater]",{element(el){if(el.getAttribute("href")!=="https://apprater.net")throw Error("AppRater link mismatch");placed++;}}).transform(new Response(html,{headers:{"content-type":"text/html"}})).text();
  const csp=r.headers.get("content-security-policy")||"";
  if(placed!==1||(html.match(/data-liftorbit-apprater="1"/g)||[]).length!==1||!html.includes("https://apprater.net/badge.svg")||!csp.split(";").some(x=>x.trim().startsWith("img-src ")&&x.split(/\s+/).includes("https://apprater.net")))throw Error("AppRater placement, image or CSP mismatch");
 }
 if(!locked){
  for(const [name,width] of [["uneed",172],["apprater",204]]){
   let anchors=0,images=0;
   const selector=".site-footer .footer-brand a[data-liftorbit-"+name+"]";
   await new HTMLRewriter().on(selector,{element(el){if(!el.getAttribute("style")?.includes("width:"+width+"px;"))throw Error("Badge width mismatch: "+name);anchors++;}}).on(selector+" img",{element(el){const style=el.getAttribute("style")||"";if(!style.includes("width:100%;")||!style.includes("height:auto;")||el.getAttribute("width")!==null||el.getAttribute("height")!==null)throw Error("Badge aspect ratio mismatch: "+name);images++;}}).transform(new Response(html,{headers:{"content-type":"text/html"}})).text();
   if(anchors!==1||images!==1)throw Error("Badge DOM count mismatch: "+name);
  }
 }
 const ga=html.includes("id=\"lo-ga4-script\"");
 if(ga!==!locked||locked&&html.includes("G-4907YG5CNY"))throw Error("Analytics visibility mismatch");
 if(ga){
  const script=html.match(/<script id="lo-ga4-script">([\s\S]*?)<\/script>/)?.[1];
  if(!script||!html.includes("G-4907YG5CNY")||!html.includes("id=\"lo-ga4-settings\"")||!html.includes("id=\"lo-ga4-accept\"")||!html.includes("id=\"lo-ga4-reject\""))throw Error("Consent controls missing");
  if(/<script\b[^>]*\bsrc=["\x27]https:\/\/www\.googletagmanager\.com/i.test(html))throw Error("Unconditional Google tag");
  const hash=new Bun.CryptoHasher("sha256").update(script).digest("base64");
  if(!(r.headers.get("content-security-policy")||"").includes("sha256-"+hash))throw Error("Analytics script hash missing");
  // Exercise actual injected consent script with isolated fake DOM and a mocked external script loader.
  function fixture(initial){
   const store=new Map(),elements=new Map(),requests=[],events=[];
   for(const name of ["lo-ga4-consent","lo-ga4-settings","lo-ga4-accept","lo-ga4-reject"]){
    elements.set(name,{style:{display:"none"},handlers:{},addEventListener(k,v){this.handlers[k]=v;},setAttribute(){}});
   }
   if(initial)store.set("liftorbit_analytics_consent_v1",JSON.stringify({value:initial,until:Date.now()+86400000}));
   const win={},loc={origin:"https://liftorbit.app",pathname:"/",href:"https://liftorbit.app/?utm_source=apprater&email=private%40example.com",hostname:"liftorbit.app",reload(){events.push("reload");}};
   const doc={getElementById:id=>elements.get(id),cookie:"",referrer:"https://apprater.net/profile/private",head:{appendChild(el){requests.push(el.src);}},createElement:()=>({}),addEventListener(k,v){events.push(v);}};
   const storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
   new Function("window","document","location","localStorage","URL",script)(win,doc,loc,storage,URL);
   return {win,requests,elements,events};
  }
  const fresh=fixture(null);
  if(fresh.requests.length!==0||fresh.elements.get("lo-ga4-consent").style.display!=="block")throw Error("Consent default failure");
  fresh.elements.get("lo-ga4-reject").handlers.click();
  if(fresh.requests.length!==0)throw Error("Google loaded after refusal");
  const accepted=fixture(null);
  accepted.elements.get("lo-ga4-accept").handlers.click();
  if(accepted.requests.length!==1||!accepted.requests[0].endsWith("G-4907YG5CNY"))throw Error("Google not loaded after consent");
  const config=accepted.win.dataLayer.find(x=>x[0]==="config");
  if(!config||config[2].page_location.includes("email")||config[2].page_referrer!=="https://apprater.net/"||config[2].allow_google_signals!==false)throw Error("Privacy configuration mismatch");
  accepted.events[0]({target:{closest(){return {href:"https://app.liftorbit.app/"};}}});
  if(!accepted.win.dataLayer.some(x=>x[0]==="event"&&x[1]==="open_planner"))throw Error("Planner CTA event missing");
  accepted.elements.get("lo-ga4-reject").handlers.click();
  if(!accepted.win["ga-disable-G-4907YG5CNY"]||!accepted.events.includes("reload"))throw Error("Consent withdrawal failed");
  if(fixture("no").requests.length!==0||fixture("yes").requests.length!==1)throw Error("Persisted consent mismatch");
 }
 const robots=await get("/robots.txt");if(!robots.ok||robots.headers.get("x-robots-tag")||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LANDING_GA4_CANDIDATE_PASS");
'
docker rm -f "$testcid" >/dev/null
testcid=""
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
wait_landing
for country in US SI XX;do
 curl -fsS --max-time 10 -H "X-LiftOrbit-Country: $country" -D "$backup/headers-$country" http://127.0.0.1:18080/ > "$backup/test-$country.html"
 if [[ "$country" == US ]];then
  grep -q 'data-liftorbit-uneed="1"' "$backup/test-$country.html"
  grep -q 'https://www.uneed.best/tool/liftorbit' "$backup/test-$country.html"
  grep -q 'https://www.uneed.best/EMBED3.png' "$backup/test-$country.html"
  grep -q 'data-liftorbit-apprater="1"' "$backup/test-$country.html"
  grep -q 'id="lo-ga4-script"' "$backup/test-$country.html"
  grep -q 'G-4907YG5CNY' "$backup/test-$country.html"
  grep -qi '^content-security-policy:.*script-src[^;]*https://www.googletagmanager.com' "$backup/headers-$country"
  grep -q 'https://apprater.net/badge.svg' "$backup/test-$country.html"
  grep -q 'width:172px; max-width:100%' "$backup/test-$country.html"
  grep -q 'width:204px; max-width:100%' "$backup/test-$country.html"
  grep -qi '^content-security-policy:.*img-src[^;]*https://apprater.net' "$backup/headers-$country"
  ! grep -qi 'this is a private preview' "$backup/test-$country.html"
  ! grep -qi '^x-robots-tag:.*noindex' "$backup/headers-$country"
 else
  grep -qi 'this is a private preview' "$backup/test-$country.html"
  grep -qi '^x-robots-tag:.*noindex' "$backup/headers-$country"
  ! grep -q 'https://www.uneed.best/tool/liftorbit' "$backup/test-$country.html"
  ! grep -q 'https://apprater.net/badge.svg' "$backup/test-$country.html"
  ! grep -q 'G-4907YG5CNY' "$backup/test-$country.html"
 fi
done
curl -fsS --max-time 10 http://127.0.0.1:18080/robots.txt | grep -q 'Allow: /'
accepted=yes
echo 'LANDING_GA4_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
