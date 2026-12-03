#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Add AppRater alongside the existing Uneed badge on the root-owned landing.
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
backup=$(mktemp -d /opt/liftorbit/state/landing-apprater.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
# Find the public footer in the actual served HTML, not the TypeScript source.
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/ > "$backup/public-before.html"
python3 - "$backup/server.ts" "$backup/server.next.ts" "$backup/public-before.html" <<'PY'
from pathlib import Path
import re, json, sys
src = Path(sys.argv[1]).read_text(encoding="utf-8")
html = Path(sys.argv[3]).read_text(encoding="utf-8")
if '/* LIFTORBIT_UNEED_FOOTER_V2 */' not in src or html.count('data-liftorbit-uneed="1"') != 1 or 'this is a private preview' in html.lower():
    raise SystemExit("Expected live Uneed footer patch; unchanged.")
if 'data-liftorbit-apprater="1"' in html:
    if html.count('data-liftorbit-apprater="1"') != 1 or 'https://apprater.net/badge.svg' not in html:
        raise SystemExit("Unexpected existing AppRater badge; unchanged.")
    result=src
else:
    if 'https://apprater.net/badge.svg' in src or 'https://apprater.net/badge.svg' in html:
        raise SystemExit("Conflicting AppRater markup; unchanged.")
    badge = '<a data-liftorbit-apprater="1" href="https://apprater.net" target="_blank" rel="noopener" style="display:block; width:112px; max-width:100%; margin-top:8px;"><img src="https://apprater.net/badge.svg" alt="AppRater \u2014 the independent app index" width="112" height="40" loading="lazy" style="display:block; max-width:100%; height:auto;" /></a>'
    m = re.search(r'^const ppUneedBadge = (.+);$', src, re.M)
    if not m: raise SystemExit("Uneed markup anchor drift; unchanged.")
    uneed = json.loads(m.group(1))
    if 'data-liftorbit-uneed="1"' not in uneed or 'https://www.uneed.best/tool/liftorbit' not in uneed:
        raise SystemExit("Uneed markup mismatch; unchanged.")
    result = src[:m.start()] + 'const ppUneedBadge = ' + json.dumps(uneed+badge, ensure_ascii=True) + ';' + src[m.end():]
    result, count = re.subn(r'^const ppUneedFooterSelector = [^\n]+;$', 'const ppUneedFooterSelector = ".site-footer .footer-brand";', result, flags=re.M)
    if count!=1: raise SystemExit("Footer selector anchor drift; unchanged.")
    anchor = 'headers.set("content-security-policy",rules.join("; "));'
    if result.count(anchor)!=1: raise SystemExit("Image policy anchor drift; unchanged.")
    csp = 'const appRaterImageRule=rules.findIndex(x=>/^img-src(?:\\s|$)/i.test(x));\n    if(appRaterImageRule>=0&&!rules[appRaterImageRule].split(/\\s+/).includes("https://apprater.net"))rules[appRaterImageRule]+=" https://apprater.net";\n    '
    result = result.replace(anchor,csp+anchor,1)
if "LIFTORBIT_GEO_INDEX_V1" not in result: raise SystemExit("Geographic gate missing; unchanged.")
Path(sys.argv[2]).write_text(result, encoding="utf-8")
print("LANDING_APPRATER_SOURCE_PATCH_PASS")
PY
grep -q LIFTORBIT_GEO_INDEX_V1 "$backup/server.next.ts"
tag="liftorbit/landing:pre-apprater-$(date -u +%Y%m%d%H%M%S)-$$"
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
  echo 'Rolling back landing AppRater release'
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
 const robots=await get("/robots.txt");if(!robots.ok||robots.headers.get("x-robots-tag")||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LANDING_APPRATER_CANDIDATE_PASS");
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
echo 'LANDING_APPRATER_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
