#!/usr/bin/env bash
# Existing authorized OVH landing administrator only. No planner, DB, access-policy or proxy changes.
set -Eeuo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Existing OVH landing administrator required.'; exit 2; }
bundle="$(cd -- "$(dirname -- "$0")" && pwd)"
(cd "$bundle" && sha256sum --strict -c SHA256SUMS)
exec 9>/run/lock/liftorbit-landing-favicon.lock
flock -n 9 || { echo 'Another landing release is in progress.'; exit 2; }
mapfile -t all < <(docker ps -q --filter label=com.docker.compose.service=landing)
matches=()
for cid in "${all[@]}"; do
 if docker inspect "$cid" | python3 -c 'import json,sys;p=json.load(sys.stdin)[0]["NetworkSettings"]["Ports"] or {};sys.exit(0 if any(x.get("HostIp")=="127.0.0.1" and x.get("HostPort")=="18080" for v in p.values() for x in (v or [])) else 1)';then matches+=("$cid");fi
done
[[ "${#matches[@]}" -eq 1 ]] || { echo 'Could not uniquely identify the production landing.'; exit 3; }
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
[[ "$context" == /* && "$source" == /*/liftorbit-staging/server.ts && -f "$source" && ! -L "$context/server.ts" && "$image" == liftorbit/landing:ovh-staging ]]
for p in "$context" "$source" "$workdir" "$config" "$context/Dockerfile";do ! sudo -u liftorbit-ci test -w "$p";done
store=/opt/liftorbit/editorial/publish
[[ -d "$store" && ! -L "$store" && $(realpath "$store") == "$store" && $(stat -c %u "$store") == "$(id -u liftorbit-ci)" ]]
[[ $(stat -c %u "$(dirname "$store")") == 0 ]]
sudo -u liftorbit-ci test -w "$store"
! sudo -u liftorbit-ci test -w "$(dirname "$store")"
dockerfile="$context/Dockerfile"
[[ -f "$dockerfile" && ! -L "$dockerfile" && ! -e "$context/editor.mjs" && ! -L "$context/editor.mjs" ]]
confirm_runtime(){
 docker inspect "$1" | python3 -c 'import json,sys;x=json.load(sys.stdin)[0];m=[m for m in x["Mounts"] if m["Destination"]=="/run/liftorbit-editorial"];assert x["HostConfig"]["ReadonlyRootfs"] is True and len(m)==1 and m[0]["Source"]=="/opt/liftorbit/editorial/publish" and not m[0]["RW"]'
}
confirm_runtime "$cid"
accept(){ docker exec -e "LO_EXPECT_SHELL=$2" "$1" bun -e "$(cat "$bundle/accept.mjs")"; }
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
backup=$(mktemp -d /opt/liftorbit/state/landing-public-shell.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$dockerfile" "$backup/Dockerfile"
accept "$cid" 0 > "$backup/before.json"
python3 "$bundle/patch.py" "$backup/server.ts" "$backup/server.next.ts" "$backup/Dockerfile" "$backup/Dockerfile.next"
rollback_tag="liftorbit/landing:pre-public-shell-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$rollback_tag"
printf '%s\n' "$rollback_tag" > "$backup/rollback-tag"
testcid='' changed=no replaced=no accepted=no
wait_health(){ for i in $(seq 1 36);do if docker exec "$1" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
same_content(){
 python3 - "$backup/before.json" "$1" <<'PY'
import json, sys
with open(sys.argv[1]) as a, open(sys.argv[2]) as b:
    before, after = json.load(a), json.load(b)
    if before != after:
        raise SystemExit("Landing page content, sitemap, or favicon changed unexpectedly.")
PY
}
cleanup(){
 rc=$?
 trap - EXIT INT HUP TERM
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 if [[ "$accepted" != yes && "$changed" == yes ]];then
  echo 'Rolling back public site shell.'
  cp -p "$backup/server.ts" "$source"
  cp -p "$backup/Dockerfile" "$dockerfile"
  rm -f -- "$context/editor.mjs"
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then
   "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1
   restored=$("${compose[@]}" ps -q landing)
   wait_health "$restored" && accept "$restored" 0 > "$backup/restored.json" || rc=6
  fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 echo "Release logs and backup: $backup"
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT HUP TERM
cmp "$source" "$backup/server.ts"
cmp "$dockerfile" "$backup/Dockerfile"
changed=yes
install -m 644 "$backup/server.next.ts" "$source"
install -m 644 "$backup/Dockerfile.next" "$dockerfile"
install -m 644 "$bundle/editor.mjs" "$context/editor.mjs"
if ! "${compose[@]}" build landing > "$backup/build.log" 2>&1;then tail -n 35 "$backup/build.log";exit 5;fi
testcid=$(docker run -d --read-only --network none -e PORT=3000 --mount "type=bind,src=$store,dst=/run/liftorbit-editorial,readonly" "$image")
wait_health "$testcid"
accept "$testcid" 1 > "$backup/candidate.json"
same_content "$backup/candidate.json"
# Prove the editor on a separate read-only candidate mount, never on the live content.
smokestore="$backup/editor-smoke"
mkdir -m 755 "$smokestore"
for f in current.json industries-current.json; do
 [[ ! -f "$store/$f" ]] || install -m 644 "$store/$f" "$smokestore/$f"
done
install -m 644 "$bundle/smoke.json" "$smokestore/public-site-current.json"
docker rm -f "$testcid" >/dev/null
testcid=$(docker run -d --read-only --network none -e PORT=3000 --mount "type=bind,src=$smokestore,dst=/run/liftorbit-editorial,readonly" "$image")
wait_health "$testcid"
docker exec "$testcid" bun -e "$(cat "$bundle/smoke.mjs")"
cmp "$source" "$backup/server.next.ts"
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
newcid=$("${compose[@]}" ps -q landing)
[[ -n "$newcid" ]]
confirm_runtime "$newcid"
wait_health "$newcid"
accept "$newcid" 1 > "$backup/after.json"
same_content "$backup/after.json"
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
accepted=yes
echo 'LIFTORBIT_PUBLIC_SITE_EDITOR_DEPLOYED_AND_VERIFIED'
