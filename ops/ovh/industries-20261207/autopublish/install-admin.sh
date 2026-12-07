#!/usr/bin/env bash
# Existing authorized OVH landing administrator only. No planner, DB, access-policy or proxy changes.
set -Eeuo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Run using the existing OVH administrator account and sudo.'; exit 2; }
bundle="$(cd -- "$(dirname -- "$0")/.." && pwd)"
(cd "$bundle" && sha256sum --strict -c autopublish/SHA256SUMS)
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
dockerfile="$context/Dockerfile"
image=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["image"])')
[[ "$context" == /* && "$source" == /*/liftorbit-staging/server.ts && -f "$source" && ! -L "$context/server.ts" && "$image" == liftorbit/landing:ovh-staging ]]
[[ -f "$dockerfile" && ! -L "$dockerfile" && -d "$context/industry-bundle" && ! -L "$context/industry-bundle" && -d "$context/industry-bundle/files" && ! -L "$context/industry-bundle/files" ]]
files=(install-industries.mjs industry-bundle/coffee-roasting.html industry-bundle/industry.css)
new=industry-bundle/files/liftorbit-finish.webp
for f in "${files[@]}"; do [[ -f "$context/$f" && ! -L "$context/$f" ]]; ! sudo -u liftorbit-ci test -w "$context/$f"; done
for p in "$context/industry-bundle" "$context/industry-bundle/files"; do ! sudo -u liftorbit-ci test -w "$p"; done
new_was_present=no
if ( cd "$context"; sha256sum --strict -c "$bundle/autopublish/predecessor-with-screenshots.sha256" ) >/dev/null 2>&1;then
 new_was_present=yes
else
 [[ ! -e "$context/$new" && ! -L "$context/$new" ]]
 ( cd "$context"; sha256sum --strict -c "$bundle/autopublish/predecessor.sha256" )
fi
[[ ! -e "$context/industries-autopublish.mjs" && ! -L "$context/industries-autopublish.mjs" ]]
for p in "$context" "$source" "$workdir" "$config" "$dockerfile";do ! sudo -u liftorbit-ci test -w "$p";done
store=/opt/liftorbit/editorial/publish
[[ -d "$store" && ! -L "$store" && $(stat -c %u "$store") == "$(id -u liftorbit-ci)" ]]
[[ "$(realpath "$store")" == "$store" && $(stat -c %u "$(dirname "$store")") == 0 ]]
! sudo -u liftorbit-ci test -w "$(dirname "$store")"
for f in industries-current.json industries-previous.json; do [[ ! -e "$store/$f" && ! -L "$store/$f" ]]; done
empty=$(printf '%s
' '{"version":1,"cases":[],"assets":[]}')
rev=$(printf '%s\n' "$empty" | sha256sum | cut -d' ' -f1)
confirm_runtime(){
 docker inspect "$1" | python3 -c 'import json,sys;x=json.load(sys.stdin)[0];m=[m for m in x["Mounts"] if m["Destination"]=="/run/liftorbit-editorial"];assert x["HostConfig"]["ReadonlyRootfs"] is True and len(m)==1 and m[0]["Source"]=="/opt/liftorbit/editorial/publish" and not m[0]["RW"]'
}
confirm_runtime "$cid"
accept(){ docker exec -e "LO_EXPECT_INDUSTRIES=$2" -e "LO_INDUSTRIES_EXPECT_REV=$rev" "$1" bun -e "$(cat "$bundle/autopublish/accept.mjs")"; }
accept "$cid" 1
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
backup=$(mktemp -d /opt/liftorbit/state/landing-industries-publisher.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$dockerfile" "$backup/Dockerfile"
cp -p "$config" "$backup/compose.yml"
for f in "${files[@]}"; do mkdir -p "$backup/$(dirname "$f")"; cp -p "$context/$f" "$backup/$f"; done
mkdir "$backup/candidate"
cp -p "$source" "$dockerfile" "$backup/candidate/"
python3 "$bundle/autopublish/prepare.py" "$backup/candidate"
if [[ "$new_was_present" == yes ]];then cp -p "$context/$new" "$backup/$new";fi
rollback_tag="liftorbit/landing:pre-industries-publisher-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$rollback_tag"
printf '%s\n' "$rollback_tag" > "$backup/rollback-tag"
testcid='' changed=no replaced=no accepted=no state_created=no
wait_health(){ for i in $(seq 1 36);do if docker exec "$1" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
 rc=$?
 trap - EXIT INT HUP TERM
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 if [[ "$accepted" != yes && "$changed" == yes ]];then
  echo 'Rolling back Industries publisher installation.'
  for f in "${files[@]}"; do cp -p "$backup/$f" "$context/$f"; done
  if [[ "$new_was_present" == yes ]];then cp -p "$backup/$new" "$context/$new";else rm -f -- "$context/$new";fi
  cp -p "$backup/server.ts" "$source"
  cp -p "$backup/Dockerfile" "$dockerfile"
  rm -f -- "$context/industries-autopublish.mjs"
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then
   "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1
   restored=$("${compose[@]}" ps -q landing)
   wait_health "$restored" && accept "$restored" 1 || rc=6
  fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 if [[ "$accepted" != yes && "$state_created" == yes ]];then
  for f in industries-current.json industries-previous.json; do
   if [[ "$(sudo -u liftorbit-ci sha256sum "$store/$f" 2>/dev/null | cut -d' ' -f1)" == "$rev" ]];then sudo -u liftorbit-ci rm -- "$store/$f";fi
  done
 fi
 echo "Release logs and backup: $backup"
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT HUP TERM
cmp "$source" "$backup/server.ts"
cmp "$dockerfile" "$backup/Dockerfile"
cmp "$config" "$backup/compose.yml"
for f in "${files[@]}"; do cmp "$context/$f" "$backup/$f"; done
state_created=yes
sudo -u liftorbit-ci python3 - "$store" "$empty" <<'PYSEED'
import os,sys
from pathlib import Path
root=Path(sys.argv[1]); data=(sys.argv[2]+'\n').encode()
for name in ('industries-current.json','industries-previous.json'):
    fd=os.open(root/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o644)
    with os.fdopen(fd,'wb') as f:
        os.fchmod(f.fileno(),0o644)
        f.write(data); f.flush(); os.fsync(f.fileno())
PYSEED
changed=yes
install -m 644 "$backup/candidate/server.ts" "$source"
install -m 644 "$backup/candidate/Dockerfile" "$dockerfile"
install -m 644 "$bundle/autopublish/renderer.mjs" "$context/industries-autopublish.mjs"
for f in "${files[@]}" "$new"; do install -m 644 "$bundle/$f" "$context/$f"; done
if ! "${compose[@]}" build landing > "$backup/build.log" 2>&1;then tail -n 35 "$backup/build.log";exit 5;fi
testcid=$(docker run -d --read-only --network none -e PORT=3000 --mount "type=bind,src=$store,dst=/run/liftorbit-editorial,readonly" "$image")
wait_health "$testcid"
accept "$testcid" 3
cmp "$source" "$backup/candidate/server.ts"
cmp "$dockerfile" "$backup/candidate/Dockerfile"
for f in "${files[@]}" "$new"; do cmp "$context/$f" "$bundle/$f"; done
cmp "$config" "$backup/compose.yml"
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
newcid=$("${compose[@]}" ps -q landing)
[[ -n "$newcid" ]]
confirm_runtime "$newcid"
wait_health "$newcid"
accept "$newcid" 3
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
accepted=yes
echo 'LIFTORBIT_INDUSTRIES_AUTOPUBLISH_AND_SCREENSHOTS_INSTALLED'
