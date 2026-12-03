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
# Patch exactly one footer; fail without touching the live source on ambiguity.
python3 - "$backup/server.ts" "$backup/server.next.ts" <<'PY'
from pathlib import Path
import sys
src = Path(sys.argv[1]).read_text(encoding='utf-8')
badge = '<a href="https://www.uneed.best/tool/liftorbit" target="_blank" rel="noopener" style="display:inline-block"><img src="https://www.uneed.best/EMBED3.png" alt="Launching Soon on Uneed" style="width: 250px; max-width: 100%; height: auto;" /></a>'
if src.count('</footer>') != 1:
    raise SystemExit('Expected exactly one footer closing tag; no changes made.')
if 'https://www.uneed.best/tool/liftorbit' in src:
    if src.count(badge) != 1 or badge + '</footer>' not in src:
        raise SystemExit('Existing Uneed markup differs; no changes made.')
    result = src
else:
    result = src.replace('</footer>', badge + '</footer>', 1)
assert 'LIFTORBIT_GEO_INDEX_V1' in result
Path(sys.argv[2]).write_text(result, encoding='utf-8')
print('LANDING_UNEED_SOURCE_PATCH_PASS')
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
 const footer=html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/i)?.[0]||"";
 const badge=footer.includes("https://www.uneed.best/tool/liftorbit")&&footer.includes("https://www.uneed.best/EMBED3.png")&&footer.includes("Launching Soon on Uneed");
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
