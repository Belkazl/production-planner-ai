#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Enable data-only editorial hot publication. Run once as administrator.
# No planner, database, DNS, edge configuration, access code or sudoers changes. One landing-only read-only mount.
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

bundle=$(cd "$(dirname "$0")" && pwd)
(cd "$bundle" && sha256sum --strict -c SHA256SUMS)
for f in editorial.mjs patch.py compose.py fixture.mjs accept.mjs;do [[ -f "$bundle/$f" && ! -L "$bundle/$f" ]];done
growth="$context/growth.mjs"
dockerfile="$context/Dockerfile"
[[ -f "$growth" && ! -L "$growth" && -f "$dockerfile" && ! -L "$dockerfile" && ! -e "$context/editorial.mjs" && ! -L "$context/editorial.mjs" ]]
for p in "$growth" "$dockerfile" "$context/assets" "$context/assets/resources" "$config";do
 if sudo -u liftorbit-ci test -w "$p";then echo 'Unsafe landing build permissions; unchanged.';exit 3;fi
done
grep -q LIFTORBIT_EDITORIAL_20261204_V1 "$growth"
grep -q LIFTORBIT_EDITORIAL_20261204_V1 "$source"
parent=/opt/liftorbit/editorial
store="$parent/publish"
[[ ! -e "$parent" && ! -L "$parent" && -d /opt/liftorbit && ! -L /opt/liftorbit ]]
! sudo -u liftorbit-ci test -w /opt/liftorbit
backup=$(mktemp -d /opt/liftorbit/state/landing-autopublish.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$growth" "$backup/growth.mjs"
cp -p "$dockerfile" "$backup/Dockerfile"
cp -p "$config" "$backup/compose.yml"
mkdir "$backup/candidate" "$backup/test-store"
for name in server.ts growth.mjs Dockerfile;do cp "$backup/$name" "$backup/candidate/$name";done
python3 "$bundle/patch.py" "$backup/candidate"
# Keep temporary Compose configuration beside the original for path resolution.
cfg_next=$(mktemp "$(dirname "$config")/.editorial-compose.XXXXXXXX")
tag="liftorbit/landing:pre-autopublish-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$tag"
printf '%s\n' "$tag" > "$backup/rollback-tag"
testcid=""
changed=no
store_created=no
cfg_changed=no
replaced=no
accepted=no
wait_landing(){ for i in $(seq 1 36);do if curl -fsS --max-time 3 http://127.0.0.1:18080/health >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
 rc=$?
 trap - EXIT
 set +e
 [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
 rm -f "$cfg_next" "$backup/config.before.json" "$backup/config.after.json"
 if [[ "$accepted" != yes ]];then
  echo 'Rolling back automatic editorial installation'
  conflict=no
  if [[ "$cfg_changed" == yes ]];then
   if [[ "$(sha256sum "$config" | cut -d' ' -f1)" == "$new_config_hash" ]];then cp -p "$backup/compose.yml" "$config";else conflict=yes;echo 'Concurrent Compose change detected; administrator review required.';fi
  fi
  if [[ "$changed" == yes ]];then
   cp -p "$backup/server.ts" "$source"
   cp -p "$backup/growth.mjs" "$growth"
   cp -p "$backup/Dockerfile" "$dockerfile"
   rm -f "$context/editorial.mjs"
   docker tag "$old_image" "$image"
  fi
  if [[ "$replaced" == yes && "$conflict" == no ]];then "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1;wait_landing || rc=6;fi
  if [[ "$store_created" == yes && "$conflict" == no ]];then
   rm -f "$store/current.json" "$store/previous.json"
   rmdir "$store" "$parent" 2>/dev/null || true
  fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 exit "$rc"
}
trap cleanup EXIT
install -d -o root -g root -m 755 "$parent"
install -d -o liftorbit-ci -g "$(id -gn liftorbit-ci)" -m 755 "$store"
store_created=yes
printf '%s\n' '{"version":1,"articles":[],"assets":[]}' > "$backup/empty.json"
install -o liftorbit-ci -g "$(id -gn liftorbit-ci)" -m 644 "$backup/empty.json" "$store/current.json"
install -o liftorbit-ci -g "$(id -gn liftorbit-ci)" -m 644 "$backup/empty.json" "$store/previous.json"
sudo -u liftorbit-ci test -w "$store"
! sudo -u liftorbit-ci test -w "$parent"
! sudo -u liftorbit-ci test -w "$source"
python3 "$bundle/compose.py" patch "$config" "$cfg_next"
"${compose[@]}" config --format json > "$backup/config.before.json"
docker compose --project-name "$project" --project-directory "$workdir" -f "$cfg_next" config --format json > "$backup/config.after.json"
python3 "$bundle/compose.py" compare "$backup/config.before.json" "$backup/config.after.json"
rm -f "$backup/config.before.json" "$backup/config.after.json"
new_config_hash=$(sha256sum "$cfg_next" | cut -d' ' -f1)
empty_hash=$(sha256sum "$backup/empty.json" | cut -d' ' -f1)
changed=yes
cp "$backup/candidate/server.ts" "$source"
cp "$backup/candidate/growth.mjs" "$growth"
cp "$backup/candidate/Dockerfile" "$dockerfile"
install -o root -g root -m 644 "$bundle/editorial.mjs" "$context/editorial.mjs"
"${compose[@]}" build landing > "$backup/build.log" 2>&1
install -m 644 "$backup/empty.json" "$backup/test-store/current.json"
testcid=$(docker run -d --network none -e PORT=3000 --mount "type=bind,src=$backup/test-store,dst=/run/liftorbit-editorial,readonly" "$image")
for i in $(seq 1 36);do
 if docker exec "$testcid" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then break;fi;sleep 1
done
# Verify with the same in-memory command used on the read-only production image.
acceptance() {
 docker exec -e "LO_EDITORIAL_PHASE=$2" -e "LO_EDITORIAL_EXPECTED=$3" "$1" bun -e "$(cat "$bundle/accept.mjs")"
}
docker cp "$bundle/fixture.mjs" "$testcid:/app/fixture.mjs"
acceptance "$testcid" base "$empty_hash"
docker exec "$testcid" bun /app/fixture.mjs /app/assets/resources /tmp/qa-snapshot.json
docker cp "$testcid:/tmp/qa-snapshot.json" "$backup/qa-snapshot.json"
qa_hash=$(sha256sum "$backup/qa-snapshot.json" | cut -d' ' -f1)
# The candidate reads the new content without a restart; the QA article never reaches production.
install -m 644 "$backup/qa-snapshot.json" "$backup/test-store/next.json"
mv "$backup/test-store/next.json" "$backup/test-store/current.json"
acceptance "$testcid" published "$qa_hash"
printf '{invalid\n' > "$backup/test-store/next.json"
mv "$backup/test-store/next.json" "$backup/test-store/current.json"
acceptance "$testcid" published "$qa_hash"
install -m 644 "$backup/empty.json" "$backup/test-store/next.json"
mv "$backup/test-store/next.json" "$backup/test-store/current.json"
acceptance "$testcid" base "$empty_hash"
docker rm -f "$testcid" >/dev/null
testcid=""
# Refuse to overwrite any concurrent administrator edit.
cmp "$config" "$backup/compose.yml"
cfg_changed=yes
cp "$cfg_next" "$config"
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
wait_landing
newcid=$("${compose[@]}" ps -q landing)
[[ -n "$newcid" ]]
docker inspect "$newcid" | python3 -c 'import json,sys;m=json.load(sys.stdin)[0]["Mounts"];a=[x for x in m if x["Destination"]=="/run/liftorbit-editorial"];assert len(a)==1 and a[0]["Source"]=="/opt/liftorbit/editorial/publish" and not a[0]["RW"]'
# The production filesystem remains read-only. Execute the reviewed test
# directly from its command argument, without copying files into the container.
docker inspect "$newcid" | python3 -c 'import json,sys;assert json.load(sys.stdin)[0]["HostConfig"]["ReadonlyRootfs"] is True'
acceptance "$newcid" base "$empty_hash"
sudo -u liftorbit-ci test -w "$store/current.json"
! sudo -u liftorbit-ci test -w "$source"
! sudo -u liftorbit-ci test -w "$config"
accepted=yes
echo 'LIFTORBIT_EDITORIAL_AUTOPUBLISH_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
