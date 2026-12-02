#!/usr/bin/env bash
# One-time, administrator-authorized update of ONLY the production landing.
# No planner containers, database, DNS records, application credentials or sudoers changes.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo 'Run from the authorized OVH admin console with sudo.'; exit 2; }
command -v docker >/dev/null
command -v python3 >/dev/null
command -v curl >/dev/null
exec 9>/run/lock/liftorbit-landing-geo-index.lock
flock -n 9 || { echo 'Landing release already running'; exit 2; }

# Only the container with the existing production loopback binding is eligible.
mapfile -t all < <(docker ps -q --filter label=com.docker.compose.service=landing)
matches=()
for cid in "${all[@]}"; do
  if docker inspect "$cid" | python3 -c 'import json,sys; p=json.load(sys.stdin)[0]["NetworkSettings"]["Ports"] or {}; sys.exit(0 if any(x.get("HostIp")=="127.0.0.1" and x.get("HostPort")=="18080" for v in p.values() for x in (v or [])) else 1)'; then matches+=("$cid"); fi
done
[[ "${#matches[@]}" -eq 1 ]] || { echo 'Cannot uniquely identify production landing; no changes made.'; exit 3; }
cid="${matches[0]}"
label(){ docker inspect --format "{{index .Config.Labels \"$1\"}}" "$cid"; }
project=$(label com.docker.compose.project)
workdir=$(label com.docker.compose.project.working_dir)
config=$(label com.docker.compose.project.config_files)
[[ "$project" == liftorbit-staging && "$workdir" == /* && "$config" == /* && "$config" != *,* ]] || { echo 'Unexpected Compose identity; no changes made.'; exit 3; }
[[ -d "$workdir" && -f "$config" ]]
compose=(docker compose --project-name "$project" --project-directory "$workdir" -f "$config")
[[ "$("${compose[@]}" ps -q landing | cut -c1-12)" == "$cid" ]] || { echo 'Compose/container mismatch'; exit 3; }
# Use only the existing administrator-owned source for this exact landing.
context=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["build"]["context"])')
source=$(realpath "$context/server.ts")
image=$("${compose[@]}" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["landing"]["image"])')
[[ "$source" == /*/liftorbit-staging/server.ts && -f "$source" && ! -L "$context/server.ts" && "$image" == liftorbit/landing:ovh-staging ]] || { echo 'Unexpected live source or image; no changes made.'; exit 3; }
# Never use a source path writable by the CI user for a root build.
for p in "$context" "$source" "$workdir" "$config"; do
  if sudo -u liftorbit-ci test -w "$p"; then echo 'Source is not administrator-controlled; refusing root build.'; exit 3; fi
done
edge=/opt/liftorbit/edge
active="$edge/config/Caddyfile"
template="$edge/config/Caddyfile.production"
[[ -f "$active" && ! -L "$active" && -f "$template" && ! -L "$template" ]]
edgecompose=(docker compose -f "$edge/edge.compose.yml")
edgecid=$("${edgecompose[@]}" ps -q caddy)
[[ -n "$edgecid" ]]
old_image=$(docker inspect --format '{{.Image}}' "$cid")
[[ "$old_image" =~ ^sha256:[a-f0-9]{64}$ ]]
curl -fsS --max-time 10 http://127.0.0.1:18080/health >/dev/null
sudo -n /usr/local/sbin/liftorbit-edge-ops smoke >/dev/null

backup=$(mktemp -d /opt/liftorbit/state/landing-geo-index.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$active" "$backup/Caddyfile"
cp -p "$template" "$backup/Caddyfile.production"
printf '%s\n' "$old_image" > "$backup/old-image"
# Fetch the immutable patch already accepted by the isolated test.
patchref=6e970a012c8f7fb1600d7bf45610e7c54a1d1754
curl -fsSL --max-time 30 "https://raw.githubusercontent.com/Belkazl/production-planner-ai/$patchref/ops/ovh/landing-geo-index-20261202/patch.py" -o "$backup/patch.py"
{ curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4; echo; curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6; echo; } > "$backup/cloudflare-ranges"
python3 "$backup/patch.py" landing "$source" "$backup/server.next.ts"
python3 "$backup/patch.py" edge "$active" "$backup/Caddyfile.next" --cloudflare-ranges "$backup/cloudflare-ranges"
python3 "$backup/patch.py" edge "$template" "$backup/Caddyfile.production.next" --cloudflare-ranges "$backup/cloudflare-ranges"
# Confirm the app vhost was untouched by the patch.
python3 - "$active" "$backup/Caddyfile.next" <<'PY'
import pathlib,sys
a,b=[pathlib.Path(x).read_text() for x in sys.argv[1:]]
anchor="app.liftorbit.app {"
assert a.count(anchor)==b.count(anchor)==1
assert a.split(anchor,1)[1]==b.split(anchor,1)[1]
PY
candidate="$edge/config/Caddyfile.geo-candidate"
[[ ! -e "$candidate" && ! -L "$candidate" ]]
install -o root -g root -m 0644 "$backup/Caddyfile.next" "$candidate"
if ! "${edgecompose[@]}" exec -T caddy caddy validate --config /etc/caddy/Caddyfile.geo-candidate --adapter caddyfile > "$backup/caddy-validate.log" 2>&1; then
  rm -f "$candidate"
  echo 'Live edge configuration validation failed; production unchanged.'
  exit 4
fi
rm -f "$candidate"
tag="liftorbit/landing:pre-geo-$(date -u +%Y%m%d%H%M%S)-$$"
docker tag "$old_image" "$tag"
printf '%s\n' "$tag" > "$backup/rollback-tag"
testcid=""
landing_replaced=no
edge_replaced=no
source_changed=no
accepted=no
wait_landing(){ for i in $(seq 1 30); do if curl -fsS --max-time 3 http://127.0.0.1:18080/health >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
wait_edge(){ for i in $(seq 1 30); do if /usr/local/sbin/liftorbit-edge-ops smoke >/dev/null 2>&1;then return 0;fi;sleep 1;done;return 1; }
cleanup(){
  rc=$?
  trap - EXIT
  set +e
  [[ -z "$testcid" ]] || docker rm -f "$testcid" >/dev/null 2>&1
  if [[ "$accepted" != yes ]];then
    echo 'Rolling back landing geo-index release'
    if [[ "$source_changed" == yes ]];then cp -p "$backup/server.ts" "$source";docker tag "$old_image" "$image";fi
    if [[ "$landing_replaced" == yes ]];then "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback-landing.log" 2>&1;wait_landing || rc=6;fi
    if [[ "$edge_replaced" == yes ]];then cp -p "$backup/Caddyfile" "$active";cp -p "$backup/Caddyfile.production" "$template";"${edgecompose[@]}" restart caddy > "$backup/rollback-edge.log" 2>&1;wait_edge || rc=6;fi
    echo "Rollback status: $rc; private backup: $backup"
    [[ "$rc" -ne 0 ]] || rc=5
  fi
  exit "$rc"
}
trap cleanup EXIT
source_changed=yes
cp "$backup/server.next.ts" "$source"
"${compose[@]}" build landing > "$backup/build.log" 2>&1
# Verify candidate in isolated container with no public port or network access.
testcid=$(docker run -d --network none -e PORT=3000 "$image")
for i in $(seq 1 30);do
  if docker exec "$testcid" bun -e 'let r=await fetch("http://127.0.0.1:3000/health"); if(!r.ok)process.exit(1)' >/dev/null 2>&1;then break;fi;sleep 1
done
docker exec "$testcid" bun -e '
const root="http://127.0.0.1:3000";
for(const country of ["US","DE","HR","SI","XX"]){
 let r=await fetch(root+"/",{headers:{"X-LiftOrbit-Country":country}});
 let html=await r.text();let locked=country==="SI"||country==="XX";
 if(r.status!==200||html.includes("Private preview")!==locked||!!r.headers.get("x-robots-tag")!==locked)process.exit(1);
}
for(const p of ["/robots.txt","/sitemap.xml"]){let r=await fetch(root+p);if(!r.ok||r.headers.get("x-robots-tag"))process.exit(1);}
' >/dev/null
docker rm -f "$testcid" >/dev/null
testcid=""
echo 'LANDING_CANDIDATE_TEST_PASS'
landing_replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy-landing.log" 2>&1
wait_landing
edge_replaced=yes
install -o root -g root -m 0644 "$backup/Caddyfile.next" "$active.geo-next"
mv -f "$active.geo-next" "$active"
install -o root -g root -m 0644 "$backup/Caddyfile.production.next" "$template.geo-next"
mv -f "$template.geo-next" "$template"
"${edgecompose[@]}" restart caddy > "$backup/deploy-edge.log" 2>&1
wait_edge
# A direct-origin caller cannot spoof a Cloudflare country, even with both headers.
curl -kfsS --max-time 10 --resolve liftorbit.app:443:127.0.0.1 -H 'CF-IPCountry: US' -H 'X-LiftOrbit-Country: US' https://liftorbit.app/ > "$backup/direct-origin-test.html"
grep -q 'Private preview' "$backup/direct-origin-test.html"
for path in robots.txt sitemap.xml;do
  curl -kfsS --max-time 10 --resolve liftorbit.app:443:127.0.0.1 "https://liftorbit.app/$path" > "$backup/test-$path"
done
grep -q 'Allow: /' "$backup/test-robots.txt"
grep -q '<loc>https://liftorbit.app/' "$backup/test-sitemap.xml"
accepted=yes
echo "LANDING_GEO_INDEX_INSTALLED; local checks passed; backup: $backup"
echo "Public Cloudflare geolocation and Slovenian access still require external verification."
