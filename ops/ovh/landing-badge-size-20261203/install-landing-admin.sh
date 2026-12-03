#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Normalize the visual height of both footer badges.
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
backup=$(mktemp -d /opt/liftorbit/state/landing-badge-size.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
# Find the public footer in the actual served HTML, not the TypeScript source.
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/ > "$backup/public-before.html"
python3 - "$backup/server.ts" "$backup/server.next.ts" "$backup/public-before.html" <<'PY'
from pathlib import Path
import re, json, sys
from html.parser import HTMLParser
src = Path(sys.argv[1]).read_text(encoding="utf-8")
html = Path(sys.argv[3]).read_text(encoding="utf-8")
if '/* LIFTORBIT_UNEED_FOOTER_V2 */' not in src or 'this is a private preview' in html.lower():
    raise SystemExit("Expected live footer patch; unchanged.")
for mark in ('data-liftorbit-uneed="1"', 'data-liftorbit-apprater="1"'):
    if html.count(mark)!=1: raise SystemExit("Missing or duplicate badge; unchanged.")
m = re.search(r'^const ppUneedBadge = (.+);$', src, re.M)
if not m: raise SystemExit("Badge markup anchor drift; unchanged.")
old=json.loads(m.group(1))
# Match the visible painted bounds, not the differently padded intrinsic assets.
# Measured from the production screenshot: Uneed 58 visible px at 250px
# wide, AppRater 22 visible px at 112px wide. Both become about 40px high.
sizes={"uneed":172,"apprater":204}
links={"uneed":"https://www.uneed.best/tool/liftorbit","apprater":"https://apprater.net"}
images={"uneed":"https://www.uneed.best/EMBED3.png","apprater":"https://apprater.net/badge.svg"}
class BadgeParser(HTMLParser):
    def __init__(self):
        super().__init__();self.badges={};self.active=None
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if tag=="a":
            hit=[k for k in sizes if attrs.get("data-liftorbit-"+k)=="1"]
            if len(hit)!=1 or self.active is not None or hit[0] in self.badges:
                raise SystemExit("Unexpected badge anchors; unchanged.")
            self.active=hit[0]
            self.badges[self.active]=[attrs,None]
        elif tag=="img":
            if self.active is None or self.badges[self.active][1] is not None:
                raise SystemExit("Unexpected badge image; unchanged.")
            self.badges[self.active][1]=attrs
        else: raise SystemExit("Unexpected badge tag; unchanged.")
    def handle_endtag(self,tag):
        if tag=="a": self.active=None
p=BadgeParser();p.feed(old)
if set(p.badges)!=set(sizes):raise SystemExit("Expected both badges; unchanged.")
for k,(a,img) in p.badges.items():
    if not img or a.get("href")!=links[k] or img.get("src")!=images[k]:
        raise SystemExit("Badge link/image changed; unchanged.")
# Keep original official images, link destinations, aspect ratios and accessibility.
from html import escape
def attrs(a):return " ".join(f'{k}="{escape(str(v),quote=True)}"' for k,v in a.items())
parts=[]
for i,k in enumerate(("uneed","apprater")):
    a,img=p.badges[k]
    w=sizes[k]
    a["style"]=f"display:block; width:{w}px; max-width:100%; margin-top:{20 if i==0 else 8}px;"
    # Remove HTML dimensions that suggested a different aspect ratio.
    img.pop("width",None);img.pop("height",None)
    img["style"]="display:block; width:100%; max-width:100%; height:auto;"
    parts.append(f'<a {attrs(a)}><img {attrs(img)} /></a>')
result=src[:m.start()]+'const ppUneedBadge = '+json.dumps("".join(parts),ensure_ascii=True)+';'+src[m.end():]
if "LIFTORBIT_GEO_INDEX_V1" not in result:raise SystemExit("Geographic gate missing; unchanged.")
Path(sys.argv[2]).write_text(result,encoding="utf-8")
print("LANDING_BADGE_SIZE_SOURCE_PASS")
PY
grep -q LIFTORBIT_GEO_INDEX_V1 "$backup/server.next.ts"
tag="liftorbit/landing:pre-badge-size-$(date -u +%Y%m%d%H%M%S)-$$"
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
  echo 'Rolling back landing badge size release'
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
 const robots=await get("/robots.txt");if(!robots.ok||robots.headers.get("x-robots-tag")||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LANDING_BADGE_SIZE_CANDIDATE_PASS");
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
 fi
done
curl -fsS --max-time 10 http://127.0.0.1:18080/robots.txt | grep -q 'Allow: /'
accepted=yes
echo 'LANDING_BADGE_SIZE_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
