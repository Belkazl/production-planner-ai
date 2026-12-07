#!/usr/bin/env bash
# Existing authorized OVH landing administrator only. No planner, DB, access-policy or proxy changes.
set -Eeuo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Run using the existing OVH administrator account and sudo.'; exit 2; }
bundle="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
(cd "$bundle" && sha256sum --strict -c autopublish/magnific/SHA256SUMS)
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
[[ -f "$dockerfile" && ! -L "$dockerfile" && -f "$context/industries-autopublish.mjs" && ! -L "$context/industries-autopublish.mjs" ]]
[[ ! -e "$context/industries-stock-key.pem" && ! -L "$context/industries-stock-key.pem" && ! -e "$context/photo-seal.mjs" && ! -L "$context/photo-seal.mjs" ]]
grep -Fxq 'COPY editorial.mjs install-industries.mjs industries-autopublish.mjs ./' "$dockerfile"
! sudo -u liftorbit-ci test -w "$context/industries-autopublish.mjs"
[[ "$(sha256sum "$context/industries-autopublish.mjs" | cut -d' ' -f1)" == "$(cat "$bundle/autopublish/magnific/predecessor.txt")" ]]
for p in "$context" "$source" "$workdir" "$config" "$dockerfile";do ! sudo -u liftorbit-ci test -w "$p";done
store=/opt/liftorbit/editorial/publish
[[ -d "$store" && ! -L "$store" && $(stat -c %u "$store") == "$(id -u liftorbit-ci)" ]]
[[ "$(realpath "$store")" == "$store" && $(stat -c %u "$(dirname "$store")") == 0 ]]
! sudo -u liftorbit-ci test -w "$(dirname "$store")"
for f in industries-current.json industries-previous.json; do [[ -f "$store/$f" && ! -L "$store/$f" ]]; done
public_key="$(dirname "$store")/industries-stock-public.pem"
[[ ! -e "$public_key" && ! -L "$public_key" ]]
rev=$(sudo -u liftorbit-ci sha256sum "$store/industries-current.json" | cut -d' ' -f1)
[[ "$rev" =~ ^[a-f0-9]{64}$ ]]
confirm_runtime(){
 docker inspect "$1" | python3 -c 'import json,sys;x=json.load(sys.stdin)[0];m=[m for m in x["Mounts"] if m["Destination"]=="/run/liftorbit-editorial"];assert x["HostConfig"]["ReadonlyRootfs"] is True and len(m)==1 and m[0]["Source"]=="/opt/liftorbit/editorial/publish" and not m[0]["RW"]'
}
confirm_runtime "$cid"
accept(){ docker exec -e "LO_EXPECT_INDUSTRIES=$2" -e "LO_INDUSTRIES_EXPECT_REV=$rev" "$1" bun -e "$(cat "$bundle/autopublish/magnific/accept.mjs")"; }
accept "$cid" 3
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
backup=$(mktemp -d /opt/liftorbit/state/landing-industries-stock.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$dockerfile" "$backup/Dockerfile"
cp -p "$config" "$backup/compose.yml"
cp -p "$context/industries-autopublish.mjs" "$backup/industries-autopublish.mjs"
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$backup/stock-private.pem" 2>/dev/null
openssl pkey -in "$backup/stock-private.pem" -pubout -out "$backup/stock-public.pem"
cp -p "$dockerfile" "$backup/Dockerfile.next"
printf '%s\n' '' 'COPY --chmod=0400 industries-stock-key.pem ./industries-stock-key.pem' 'COPY photo-seal.mjs ./' >> "$backup/Dockerfile.next"
rollback_tag="liftorbit/landing:pre-industries-stock-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$rollback_tag"
printf '%s\n' "$rollback_tag" > "$backup/rollback-tag"
testcid='' changed=no replaced=no accepted=no
wait_health(){ for i in $(seq 1 36);do if docker exec "$1" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
 rc=$?
 trap - EXIT INT HUP TERM
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 if [[ "$accepted" != yes && "$changed" == yes ]];then
  echo 'Rolling back Industries stock support.'
  cp -p "$backup/Dockerfile" "$dockerfile"
  cp -p "$backup/industries-autopublish.mjs" "$context/industries-autopublish.mjs"
  rm -f -- "$context/industries-stock-key.pem" "$context/photo-seal.mjs" "$public_key"
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then
   "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1
   restored=$("${compose[@]}" ps -q landing)
   wait_health "$restored" && accept "$restored" 3 || rc=6
  fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 rm -f -- "$backup/stock-private.pem"
 echo "Release logs and backup: $backup"
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT HUP TERM
cmp "$source" "$backup/server.ts"
cmp "$dockerfile" "$backup/Dockerfile"
cmp "$config" "$backup/compose.yml"
cmp "$context/industries-autopublish.mjs" "$backup/industries-autopublish.mjs"
changed=yes
install -m 644 "$backup/Dockerfile.next" "$dockerfile"
install -m 644 "$bundle/autopublish/renderer-stock.mjs" "$context/industries-autopublish.mjs"
install -m 644 "$bundle/autopublish/photo-seal.mjs" "$context/photo-seal.mjs"
install -m 400 "$backup/stock-private.pem" "$context/industries-stock-key.pem"
! sudo -u liftorbit-ci test -r "$context/industries-stock-key.pem"
if ! "${compose[@]}" build landing > "$backup/build.log" 2>&1;then tail -n 35 "$backup/build.log";exit 5;fi
testcid=$(docker run -d --read-only --network none -e PORT=3000 --mount "type=bind,src=$store,dst=/run/liftorbit-editorial,readonly" "$image")
wait_health "$testcid"
accept "$testcid" 3
docker exec "$testcid" bun -e "$(cat "$bundle/autopublish/magnific/crypto-smoke.mjs")"
cmp "$source" "$backup/server.ts"
cmp "$dockerfile" "$backup/Dockerfile.next"
cmp "$context/industries-autopublish.mjs" "$bundle/autopublish/renderer-stock.mjs"
cmp "$config" "$backup/compose.yml"
[[ $("${compose[@]}" ps -q landing | cut -c1-12) == "$cid" ]]
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
newcid=$("${compose[@]}" ps -q landing)
[[ -n "$newcid" ]]
confirm_runtime "$newcid"
wait_health "$newcid"
accept "$newcid" 3
docker exec "$newcid" bun -e "$(cat "$bundle/autopublish/magnific/crypto-smoke.mjs")"
install -m 644 "$backup/stock-public.pem" "$public_key"
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
accepted=yes
echo 'LIFTORBIT_MAGNIFIC_STOCK_SUPPORT_INSTALLED'
