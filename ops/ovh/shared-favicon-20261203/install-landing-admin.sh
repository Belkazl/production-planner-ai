#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# This installs the original LiftOrbit icon on the root-owned landing.
# No planner, database, DNS, edge configuration, access code or sudoers changes.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo 'Run from the OVH administrator session with sudo.'; exit 2; }
exec 9>/run/lock/liftorbit-landing-favicon.lock
flock -n 9 || { echo 'A landing favicon release is already running.'; exit 2; }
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
backup=$(mktemp -d /opt/liftorbit/state/landing-favicon.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
# Immutable, reviewed source; no mutable main-branch script is run as root.
curl -fsSL --max-time 30 'https://raw.githubusercontent.com/Belkazl/production-planner-ai/a076ead88a077b5abae374b469852a26ae8ff4f4/ops/ovh/shared-favicon-20261203/patch.mjs' -o "$backup/patch.mjs"
docker run --rm --network none --user 0:0 -v "$backup:/work:rw" --entrypoint bun "$old_image" /work/patch.mjs landing /work/server.ts /work/server.next.ts
grep -q LIFTORBIT_SHARED_FAVICON_V1 "$backup/server.next.ts"
grep -q LIFTORBIT_GEO_INDEX_V1 "$backup/server.next.ts"
tag="liftorbit/landing:pre-favicon-$(date -u +%Y%m%d%H%M%S)-$$"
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
  echo 'Rolling back landing favicon release'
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
# Verify both public and password-gated pages and all icon formats before switching.
docker exec "$testcid" bun -e '
const root="http://127.0.0.1:3000";
for(const country of ["US","SI","XX"]){
 const get=path=>fetch(root+path,{headers:{"X-LiftOrbit-Country":country}});
 const r=await get("/"),html=await r.text(),locked=country!=="US";
 if(r.status!==200||html.includes("private preview")!==locked||!!r.headers.get("x-robots-tag")!==locked||!html.includes("/favicon.svg?v=20261203"))throw Error("Landing protection or icon link mismatch");
 for(const [path,type] of [["/favicon.svg","image/svg+xml"],["/favicon.ico","image/x-icon"],["/favicon.png","image/png"],["/apple-touch-icon.png","image/png"]]){
  const i=await get(path),bytes=new Uint8Array(await i.arrayBuffer());
  if(i.status!==200||i.headers.get("content-type")!==type||bytes.length<50)throw Error("Icon "+path+" failed");
 }
 const robots=await get("/robots.txt");if(!robots.ok||robots.headers.get("x-robots-tag")||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LANDING_FAVICON_CANDIDATE_PASS");
'
docker rm -f "$testcid" >/dev/null
testcid=""
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
wait_landing
for country in US SI XX;do
 curl -fsS --max-time 10 -H "X-LiftOrbit-Country: $country" http://127.0.0.1:18080/ > "$backup/test-$country.html"
 grep -q '/favicon.svg?v=20261203' "$backup/test-$country.html"
 if [[ "$country" == US ]];then ! grep -qi 'this is a private preview' "$backup/test-$country.html";else grep -qi 'this is a private preview' "$backup/test-$country.html";fi
 for item in favicon.svg favicon.ico favicon.png apple-touch-icon.png;do
  curl -fsS --max-time 10 -H "X-LiftOrbit-Country: $country" "http://127.0.0.1:18080/$item" > "$backup/test-$country-$item"
  [[ -s "$backup/test-$country-$item" ]]
 done
done
for item in favicon.svg favicon.ico favicon.png apple-touch-icon.png;do
 cmp "$backup/test-US-$item" "$backup/test-SI-$item"
 cmp "$backup/test-US-$item" "$backup/test-XX-$item"
 curl -kfsS --max-time 20 --resolve liftorbit.app:443:127.0.0.1 "https://liftorbit.app/$item?v=20261203" > "$backup/public-$item"
 cmp "$backup/test-US-$item" "$backup/public-$item"
done
accepted=yes
echo "LANDING_FAVICON_DEPLOYED_AND_VERIFIED (origin and local edge)"
echo "Backup: $backup"
