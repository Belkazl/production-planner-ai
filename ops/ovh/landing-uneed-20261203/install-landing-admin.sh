#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Install only the requested Uneed badge on the root-owned landing.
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
backup=$(mktemp -d /opt/liftorbit/state/landing-uneed.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
# Find the public footer in the actual served HTML, not the TypeScript source.
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/ > "$backup/public-before.html"
python3 - "$backup/server.ts" "$backup/server.next.ts" "$backup/public-before.html" <<'PY'
from pathlib import Path
from html.parser import HTMLParser
import re, json, sys
src = Path(sys.argv[1]).read_text(encoding="utf-8")
html = Path(sys.argv[3]).read_text(encoding="utf-8")
badge = '<a data-liftorbit-uneed="1" href="https://www.uneed.best/tool/liftorbit" target="_blank" rel="noopener" style="display:block; width:250px; max-width:100%; margin-top:20px"><img src="https://www.uneed.best/EMBED3.png" alt="Launching Soon on Uneed" style="display:block; width: 250px; max-width: 100%; height: auto;" /></a>'
class Footer(HTMLParser):
    void = {"area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"}
    def __init__(self):
        super().__init__()
        self.stack = []
        self.nodes = []
        self.hits = []
    def handle_starttag(self, tag, attrs):
        node = (tag, dict(attrs))
        self.nodes.append(node)
        if tag not in self.void: self.stack.append(node)
    def handle_startendtag(self, tag, attrs): pass
    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break
    def handle_data(self, data):
        if "Built with purpose for smaller manufacturers" in data or "2026 LiftOrbit. Early access" in data:
            self.hits.append(list(self.stack))
p = Footer()
p.feed(html)
if "this is a private preview" in html.lower() or not p.hits:
    raise SystemExit("Cannot identify public landing copyright; unchanged.")
def selectors(node):
    tag, attrs = node
    if tag == "footer": yield "footer"
    if attrs.get("role") == "contentinfo": yield '[role="contentinfo"]'
    ident = attrs.get("id","")
    if re.fullmatch(r"[a-zA-Z_][\w-]*", ident) and "footer" in ident.lower(): yield "#"+ident
    for cls in attrs.get("class","").split():
        if re.fullmatch(r"[a-zA-Z_][\w-]*", cls) and "footer" in cls.lower(): yield tag+"."+cls
def matches(node, selector):
    tag, attrs = node
    if selector == "footer": return tag == "footer"
    if selector == '[role="contentinfo"]': return attrs.get("role") == "contentinfo"
    if selector.startswith("#"): return attrs.get("id") == selector[1:]
    t, c = selector.split(".", 1)
    return tag == t and c in attrs.get("class","").split()
selector = ".site-footer .footer-brand"
if sum(1 for tag,attrs in p.nodes if tag=="footer" and "site-footer" in attrs.get("class","").split()) != 1 or sum(1 for tag,attrs in p.nodes if "footer-brand" in attrs.get("class","").split()) != 1:
    raise SystemExit("Cannot uniquely identify the public footer brand column; unchanged.")
print("LANDING_UNEED_FOOTER_SELECTOR", selector)
if "/* LIFTORBIT_UNEED_FOOTER_V2 */" in src:
    if 'data-liftorbit-uneed="1"' not in html:
        raise SystemExit("Existing Uneed patch is not active; unchanged.")
    result, count = re.subn(r'^const ppUneedFooterSelector = [^\n]+;$', lambda m:"const ppUneedFooterSelector = "+json.dumps(selector)+";", src, flags=re.M)
    if count!=1: raise SystemExit("Existing Uneed selector anchor drift; unchanged.")
    result, count = re.subn(r'^const ppUneedBadge = [^\n]+;$', lambda m:"const ppUneedBadge = "+json.dumps(badge)+";", result, flags=re.M)
    if count!=1: raise SystemExit("Existing Uneed markup anchor drift; unchanged.")
    # An authorized preview may retain its noindex header. Never modify the gate itself.
    result=result.replace(' ||\n     /noindex/i.test(response.headers.get("x-robots-tag")||"")', '', 1)
else:
    if "https://www.uneed.best/tool/liftorbit" in html or "https://www.uneed.best/tool/liftorbit" in src:
        raise SystemExit("Different Uneed markup already exists; unchanged.")
    start, end = " async fetch(req){", " },error(error){"
    if src.count(start) != 1 or src.count(end) != 1:
        raise SystemExit("Landing response handler anchor drift; unchanged.")
    helper = """
/* LIFTORBIT_UNEED_FOOTER_V2 */
const ppUneedFooterSelector = SELECTOR;
const ppUneedBadge = BADGE;
async function ppUneedPublicFooter(req, response) {
  if(req.method!=="GET" || new URL(req.url).pathname!=="/" || !response.ok ||
     !response.headers.get("content-type")?.toLowerCase().includes("text/html")) return response;
  const html=await response.text();
  const headers=new Headers(response.headers);
  const original=()=>new Response(html,{status:response.status,statusText:response.statusText,headers});
  if(/this is a private preview/i.test(html)||html.includes('data-liftorbit-uneed="1"'))return original();
  let count=0;
  const transformed=new HTMLRewriter().on(ppUneedFooterSelector,{element(el){count++;if(count===1)el.append(ppUneedBadge,{html:true});}}).transform(new Response(html,{headers:{"content-type":"text/html; charset=utf-8"}}));
  const out=await transformed.text();
  if(count!==1)return original();
  headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
  const csp=headers.get("content-security-policy");
  if(csp){
    const rules=csp.split(";").map(x=>x.trim()).filter(Boolean);
    let i=rules.findIndex(x=>/^img-src(?:\\s|$)/i.test(x));
    const host="https://www.uneed.best";
    if(i<0){const def=rules.find(x=>/^default-src(?:\\s|$)/i.test(x));if(def){const prior=def.replace(/^default-src\\s*/i,"").split(/\\s+/).filter(x=>x&&x!=="'none'");rules.push("img-src "+[...prior,host].join(" "));}}
    else if(!rules[i].split(/\\s+/).includes(host))rules[i]=rules[i].replace(/\\s+'none'(?=\\s|$)/g,"")+" "+host;
    headers.set("content-security-policy",rules.join("; "));
  }
  return new Response(out,{status:response.status,statusText:response.statusText,headers});
}
""".replace("SELECTOR",json.dumps(selector)).replace("BADGE",json.dumps(badge))
    result=helper+src.replace(start,start+"\n  const ppUneedResponse=await (async()=>{",1).replace(end,"\n  })();\n  return ppUneedPublicFooter(req,ppUneedResponse);\n"+end,1)
assert "LIFTORBIT_GEO_INDEX_V1" in result
Path(sys.argv[2]).write_text(result, encoding="utf-8")
Path(sys.argv[2]+".selector").write_text(selector,encoding="utf-8")
print("LANDING_UNEED_SOURCE_PATCH_PASS")
PY
grep -q LIFTORBIT_GEO_INDEX_V1 "$backup/server.next.ts"
tag="liftorbit/landing:pre-uneed-$(date -u +%Y%m%d%H%M%S)-$$"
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
  echo 'Rolling back landing Uneed release'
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
 const robots=await get("/robots.txt");if(!robots.ok||robots.headers.get("x-robots-tag")||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LANDING_UNEED_CANDIDATE_PASS");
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
  ! grep -qi 'this is a private preview' "$backup/test-$country.html"
  ! grep -qi '^x-robots-tag:.*noindex' "$backup/headers-$country"
 else
  grep -qi 'this is a private preview' "$backup/test-$country.html"
  grep -qi '^x-robots-tag:.*noindex' "$backup/headers-$country"
  ! grep -q 'https://www.uneed.best/tool/liftorbit' "$backup/test-$country.html"
 fi
done
curl -fsS --max-time 10 http://127.0.0.1:18080/robots.txt | grep -q 'Allow: /'
accepted=yes
echo 'LANDING_UNEED_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
