#!/usr/bin/env bash
# Authorized landing administrator only. Replace one trusted renderer; no changes to permissions, proxy, planner or DB.
set -Eeuo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Existing landing administrator required.'; exit 2; }
bundle="$(cd -- "$(dirname -- "$0")/.." && pwd)"
(cd "$bundle" && sha256sum --strict -c video/SHA256SUMS)
exec 9>/run/lock/liftorbit-landing-favicon.lock
flock -n 9 || { echo 'Another landing release is in progress.'; exit 2; }
matches=()
for id in $(docker ps -q --filter label=com.docker.compose.service=landing); do
  if docker inspect "$id" | python3 -c 'import json,sys;p=json.load(sys.stdin)[0]["NetworkSettings"]["Ports"] or {};sys.exit(0 if any(x.get("HostIp")=="127.0.0.1" and x.get("HostPort")=="18080" for v in p.values() for x in (v or [])) else 1)';then matches+=("$id");fi
done
[[ ${#matches[@]} == 1 ]] || { echo 'Production landing could not be identified unambiguously.'; exit 3; }
cid="${matches[0]}"
label(){ docker inspect --format "{{index .Config.Labels \"$1\"}}" "$cid"; }
project=$(label com.docker.compose.project)
workdir=$(label com.docker.compose.project.working_dir)
config=$(label com.docker.compose.project.config_files)
[[ "$project" == liftorbit-staging && "$workdir" == /* && "$config" == /* && "$config" != *,* ]]
compose=(docker compose --project-name "$project" --project-directory "$workdir" -f "$config")
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
context=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["build"]["context"])')
image=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["image"])')
src="$context/industries-autopublish.mjs"
[[ "$(realpath "$context/server.ts")" == /*/liftorbit-staging/server.ts && "$image" == liftorbit/landing:ovh-staging ]]
[[ -f "$src" && ! -L "$src" && -f "$context/editor.mjs" && ! -L "$context/editor.mjs" ]]
for p in "$context" "$src" "$context/server.ts" "$context/Dockerfile" "$context/editor.mjs" "$workdir" "$config";do
 if sudo -u liftorbit-ci test -w "$p"; then echo "Unsafe landing write permission; no changes."; exit 3; fi
done
store=/opt/liftorbit/editorial/publish
[[ -d "$store" && ! -L "$store" && "$(realpath "$store")" == "$store" && "$(stat -c %u "$store")" == "$(id -u liftorbit-ci)" && -f "$store/industries-current.json" && ! -L "$store/industries-current.json" ]]
known=433b38785c7444e42a8e4d4bd7c5ef0689149eea5b091acafb66747a74e6941d
next=$(sha256sum "$bundle/renderer-video.mjs" | cut -d' ' -f1)
existing=$(sha256sum "$src" | cut -d' ' -f1)
[[ "$existing" == "$known" || "$existing" == "$next" ]] || { echo 'Unexpected renderer version; no changes.'; exit 3; }
confirm_runtime(){
 docker inspect "$1" | python3 -c 'import json,sys;x=json.load(sys.stdin)[0];m=[m for m in x["Mounts"] if m["Destination"]=="/run/liftorbit-editorial"];assert x["HostConfig"]["ReadonlyRootfs"] is True and len(m)==1 and m[0]["Source"]=="/opt/liftorbit/editorial/publish" and not m[0]["RW"]'
}
confirm_runtime "$cid"
rev=$(sha256sum "$store/industries-current.json"|cut -d' ' -f1)
accept(){ docker exec -e LO_EXPECT_INDUSTRIES=3 -e "LO_INDUSTRIES_EXPECT_REV=$rev" "$1" bun -e "$(cat "$bundle/magnific/accept.mjs")"; }
candidate_module(){ docker exec "$1" bun -e 'import {createHash} from "node:crypto";console.log(createHash("sha256").update(Buffer.from(await Bun.file("./industries-autopublish.mjs").arrayBuffer())).digest("hex"))'; }
if [[ "$existing" == "$next" ]];then
 [[ "$(candidate_module "$cid")" == "$next" ]]
 accept "$cid"
 echo 'LIFTORBIT_WALKTHROUGH_RENDERER_READY'
 exit 0
fi
accept "$cid"
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
backup=$(mktemp -d /opt/liftorbit/state/landing-walkthrough.XXXXXXXX)
cp -p "$src" "$backup/industries-autopublish.mjs"
rollback_tag="liftorbit/landing:pre-walkthrough-$(date -u +%Y%m%d-%H%M%S)-$$"
docker tag "$old_image" "$rollback_tag"
testcid='' changed=no replaced=no accepted=no
wait_health(){ for i in $(seq 1 36);do if docker exec "$1" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
 rc=$?
 trap - EXIT INT HUP TERM
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 if [[ "$accepted" != yes && "$changed" == yes ]];then
  cp -p "$backup/industries-autopublish.mjs" "$src"
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then
   "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1
   restored=$("${compose[@]}" ps -q landing)
   wait_health "$restored" && accept "$restored" || rc=6
  fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 echo "Landing backup: $backup"
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT HUP TERM
cmp "$src" "$backup/industries-autopublish.mjs"
changed=yes
install -m 644 "$bundle/renderer-video.mjs" "$src"
if ! "${compose[@]}" build landing > "$backup/build.log" 2>&1;then tail -n 35 "$backup/build.log";exit 5;fi
testcid=$(docker run -d --read-only --network none -e PORT=3000 --mount "type=bind,src=$store,dst=/run/liftorbit-editorial,readonly" "$image")
wait_health "$testcid"
[[ "$(candidate_module "$testcid")" == "$next" ]]
accept "$testcid"
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
[[ "$(sha256sum "$store/industries-current.json"|cut -d' ' -f1)" == "$rev" ]]
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
newcid=$("${compose[@]}" ps -q landing)
confirm_runtime "$newcid"
wait_health "$newcid"
[[ "$(candidate_module "$newcid")" == "$next" ]]
accept "$newcid"
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
accepted=yes
echo 'LIFTORBIT_WALKTHROUGH_RENDERER_READY'
