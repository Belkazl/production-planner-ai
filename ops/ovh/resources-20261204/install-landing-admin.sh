#!/usr/bin/env bash
# Run only from the existing authorized OVH administrator SSH session.
# Install verified Resources content, template and consented analytics on the landing only.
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

# All input files are downloaded by the administrator from one pinned Git commit.
bundle=$(cd "$(dirname "$0")" && pwd)
[[ -f "$bundle/articles.json" && -f "$bundle/patch.py" && -f "$bundle/photos.json" && -f "$bundle/PHOTO-CREDITS.md" && -f "$bundle/production-planning-template.xlsx" && -f "$bundle/SHA256SUMS" ]]
(cd "$bundle" && sha256sum --strict -c SHA256SUMS)
growth=$(realpath "$context/growth.mjs")
[[ "$growth" == "$context/growth.mjs" && -f "$growth" && ! -L "$growth" ]]
grep -q LIFTORBIT_GA4_BASIC_V1 "$source"
if grep -q LIFTORBIT_EDITORIAL_20261204_V1 "$growth";then echo 'Already installed; inspect Resources before reinstalling.';exit 0;fi
for p in "$growth" "$context/assets" "$context/Dockerfile";do
 if sudo -u liftorbit-ci test -w "$p";then echo 'Landing build input must remain administrator-controlled.';exit 3;fi
done
target="$context/assets/resources/production-planning-template.xlsx"
[[ ! -e "$target" && ! -L "$target" && ! -L "$context/assets/resources" ]]
mapfile -t photo_names < <(python3 - "$bundle" <<'PY'
import json,re,sys
from pathlib import Path
p=Path(sys.argv[1])
rows=json.loads((p/'photos.json').read_text())
assert len(rows)==10 and len(set(x['slug'] for x in rows))==10
for row in rows:
 name=row['slug']+'.webp'
 assert re.fullmatch(r'[a-z0-9-]+\.webp',name)
 f=p/'photos'/name
 assert f.is_file() and not f.is_symlink() and f.stat().st_size<=500000
 header=f.read_bytes()[:12]
 assert header[:4]==b'RIFF' and header[8:12]==b'WEBP'
 print(name)
PY
)
[[ "${#photo_names[@]}" -eq 10 ]]
for name in "${photo_names[@]}" PHOTO-CREDITS.md;do [[ ! -e "$context/assets/resources/$name" && ! -L "$context/assets/resources/$name" ]];done
if [[ -d "$context/assets/resources" ]] && sudo -u liftorbit-ci test -w "$context/assets/resources";then echo 'Unsafe resource asset directory.';exit 3;fi
backup=$(mktemp -d /opt/liftorbit/state/landing-resources.XXXXXXXX)
cp -p "$source" "$backup/server.ts"
cp -p "$growth" "$backup/growth.mjs"
mkdir "$backup/candidate"
cp -p "$source" "$backup/candidate/server.ts"
cp -p "$growth" "$backup/candidate/growth.mjs"
published=$(date -u +%F)
python3 "$bundle/patch.py" "$backup/candidate" "$bundle/articles.json" "$published"
python3 - "$bundle/production-planning-template.xlsx" <<'PY'
import sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 assert 'xl/workbook.xml' in z.namelist()
 assert not any('vbaProject' in n or 'externalLinks' in n for n in z.namelist())
 assert b'SUMIF' in z.read('xl/worksheets/sheet3.xml')
 assert b'WITHIN HOURS' in z.read('xl/worksheets/sheet3.xml')
 for n in z.namelist():
  if n.endswith('.xml') or n.endswith('.rels'): ET.fromstring(z.read(n))
print('LIFTORBIT_TEMPLATE_PACKAGE_PASS')
PY
tag="liftorbit/landing:pre-resources-$(date -u +%Y%m%d%H%M%S)-$$"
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
  echo 'Rolling back editorial landing release'
  cp -p "$backup/server.ts" "$source"
  cp -p "$backup/growth.mjs" "$growth"
  rm -f -- "$target"
  for name in "${photo_names[@]}" PHOTO-CREDITS.md;do rm -f -- "$context/assets/resources/$name";done
  docker tag "$old_image" "$image"
  if [[ "$replaced" == yes ]];then "${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/rollback.log" 2>&1;wait_landing || rc=6;fi
  [[ "$rc" -ne 0 ]] || rc=5
 fi
 exit "$rc"
}
trap cleanup EXIT
source_changed=yes
cp "$backup/candidate/server.ts" "$source"
cp "$backup/candidate/growth.mjs" "$growth"
install -d -m 755 "$context/assets/resources"
install -m 644 "$bundle/production-planning-template.xlsx" "$target"
for name in "${photo_names[@]}";do install -m 644 "$bundle/photos/$name" "$context/assets/resources/$name";done
install -m 644 "$bundle/PHOTO-CREDITS.md" "$context/assets/resources/PHOTO-CREDITS.md"
"${compose[@]}" build landing > "$backup/build.log" 2>&1
testcid=$(docker run -d --network none -e PORT=3000 "$image")
for i in $(seq 1 36);do
 if docker exec "$testcid" bun -e 'if(!(await fetch("http://127.0.0.1:3000/health")).ok)process.exit(1)' >/dev/null 2>&1;then break;fi;sleep 1
done
docker exec "$testcid" bun -e '
const base="http://127.0.0.1:3000";
const paths=["/guides/production-scheduling-small-manufacturers/","/guides/how-to-create-production-schedule/","/guides/free-production-planning-excel-template/","/guides/ai-production-scheduling/","/guides/reduce-machine-idle-time/"];
for(const country of ["US","SI","XX"]){
 const get=path=>fetch(base+path,{headers:{"X-LiftOrbit-Country":country}});
 const locked=country!=="US";
 for(const path of ["/","/resources/",...paths]){
  const r=await get(path),h=await r.text();
  if(r.status!==200||h.toLowerCase().includes("this is a private preview")!==locked||!!r.headers.get("x-robots-tag")!==locked)throw Error("Geographic gate mismatch: "+path);
  if(locked){if(h.includes("id=\"lo-ga4-script\"")||h.includes("G-4907YG5CNY"))throw Error("Analytics on locked page");continue;}
  if(!h.includes("id=\"lo-ga4-script\"")||!h.includes("id=\"lo-ga4-settings\""))throw Error("Missing consent controls: "+path);
  const script=h.match(/<script id="lo-ga4-script">([\s\S]*?)<\/script>/)?.[1];
  if(!script||!(r.headers.get("content-security-policy")||"").includes("sha256-"+new Bun.CryptoHasher("sha256").update(script).digest("base64")))throw Error("Consent CSP mismatch: "+path);
  if(/<script\b[^>]*\bsrc=["\x27]https:\/\/www\.googletagmanager\.com/i.test(h))throw Error("Google loaded before consent");
  if(path==="/"){if(!h.includes("data-liftorbit-uneed=\"1\"")||!h.includes("data-liftorbit-apprater=\"1\"")||!h.includes("/resources/"))throw Error("Homepage badges or resource link missing");}
  if(path==="/resources/"){for(const p of paths)if(!h.includes("href=\""+p+"\""))throw Error("Resource hub link missing: "+p);}
  if(paths.includes(path)){
   if(!h.includes("rel=\"canonical\" href=\"https://liftorbit.app"+path+"\"")||!h.includes("\"@type\":\"Article\"")||!h.includes("property=\"og:image\"")||!h.includes("Editorial note:"))throw Error("Article SEO missing: "+path);
   const figures=[...h.matchAll(/<figure[^>]*>[\s\S]*?<img src="([^"]+)"/g)].map(x=>x[1]);
   if(figures.length!==3||!figures[0].startsWith("/assets/resources/")||figures.filter(x=>x.startsWith("/assets/resources/")&&x.endsWith(".webp")).length!==2||figures.filter(x=>x.startsWith("/assets/tour/")&&x.endsWith(".png")).length!==1)throw Error("Expected two documentary photos and one authentic screenshot: "+path);
   for(const img of figures){const photo=await get(img);const type=img.endsWith(".webp")?"image/webp":"image/png";if(!photo.ok||!(photo.headers.get("content-type")||"").includes(type))throw Error("Image route missing: "+img);}
   if(!h.includes("Wikimedia Commons")||!h.includes("creativecommons.org")||!h.includes("Cropped and resized."))throw Error("Photo credit or license missing");
  }
 }
 if(!locked){
  const sr=await get("/sitemap.xml"),xml=await sr.text();
  if(!sr.ok||sr.headers.get("x-robots-tag"))throw Error("Sitemap not public");
  for(const p of paths)if(xml.split("<loc>https://liftorbit.app"+p+"</loc>").length!==2)throw Error("Sitemap article missing or duplicate");
  const x=await get("/assets/resources/production-planning-template.xlsx");
  const bytes=new Uint8Array(await x.arrayBuffer());
  if(!x.ok||!(x.headers.get("content-type")||"").includes("spreadsheetml")||bytes.length<2000||bytes[0]!==80||bytes[1]!==75)throw Error("Workbook download invalid");
  for(const p of ["/production-capacity-planning/","/changeover-planning/","/guides/production-scheduling-in-excel/","/guides/ceramics-production-planning/","/tools/production-capacity-calculator/","/demo/"]){const r=await get(p);if(!r.ok||r.headers.get("x-robots-tag"))throw Error("Existing resource regressed: "+p);}
 }
 const robots=await get("/robots.txt");if(!robots.ok||!(await robots.text()).includes("Allow: /"))throw Error("Robots changed");
}
console.log("LIFTORBIT_EDITORIAL_CANDIDATE_PASS");
'
docker rm -f "$testcid" >/dev/null
testcid=""
replaced=yes
"${compose[@]}" up -d --no-deps --force-recreate --no-build landing > "$backup/deploy.log" 2>&1
wait_landing
for path in / /resources/ /guides/production-scheduling-small-manufacturers/ /guides/how-to-create-production-schedule/ /guides/free-production-planning-excel-template/ /guides/ai-production-scheduling/ /guides/reduce-machine-idle-time/;do
 curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' "http://127.0.0.1:18080$path" > "$backup/public-check.html"
 grep -q 'id="lo-ga4-script"' "$backup/public-check.html"
 ! grep -qi 'this is a private preview' "$backup/public-check.html"
 curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: SI' "http://127.0.0.1:18080$path" > "$backup/locked-check.html"
 grep -qi 'this is a private preview' "$backup/locked-check.html"
 ! grep -q 'G-4907YG5CNY' "$backup/locked-check.html"
done
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/assets/resources/production-planning-template.xlsx > "$backup/template-check.xlsx"
cmp "$bundle/production-planning-template.xlsx" "$backup/template-check.xlsx"
for name in "${photo_names[@]}";do
 curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' "http://127.0.0.1:18080/assets/resources/$name" > "$backup/photo-check.webp"
 cmp "$bundle/photos/$name" "$backup/photo-check.webp"
done
curl -fsS --max-time 10 -H 'X-LiftOrbit-Country: US' http://127.0.0.1:18080/sitemap.xml > "$backup/sitemap-check.xml"
for path in production-scheduling-small-manufacturers how-to-create-production-schedule free-production-planning-excel-template ai-production-scheduling reduce-machine-idle-time;do grep -q "/guides/$path/" "$backup/sitemap-check.xml";done
accepted=yes
echo 'LIFTORBIT_EDITORIAL_DEPLOYED_AND_VERIFIED'
echo "Backup: $backup"
