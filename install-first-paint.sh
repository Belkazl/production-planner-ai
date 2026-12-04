#!/usr/bin/env bash
# Run from the canonical app source directory used by liftorbit-ops.
set -Eeuo pipefail
umask 077
file=auth-runtime.js
container=liftorbit-ovh-staging-app-1
ops=/usr/local/sbin/liftorbit-ops
rev=c9e44cc5d7e3dfe8b6ffaab5da18f0dc7365da72
blob=a06ea9da148c5ce8fadd5f265f59a1996bb04dc1
test -f "$file" && test ! -L "$file"
work=$(mktemp -d "$HOME/first-paint-XXXXXXXX")
echo "Backup: $work"
exec 9>"$HOME/.liftorbit-first-paint.lock"
flock -n 9
cp -p "$file" "$work/before.js"
docker cp "$container:/app/$file" "$work/live.js"
cmp "$work/before.js" "$work/live.js"
curl --fail --silent --show-error --location "https://raw.githubusercontent.com/Belkazl/production-planner-ai/$rev/ops/ovh/first-paint-20261204/patch.mjs" -o "$work/patch.mjs"
test "$(git hash-object "$work/patch.mjs")" = "$blob"
if command -v node >/dev/null; then
  node "$work/patch.mjs" "$work/before.js" "$work/after.js"
  node --input-type=module --check < "$work/after.js"
else
  docker run --rm --network none -v "$work:/work" --entrypoint bun "$(docker inspect -f '{{.Image}}' "$container")" /work/patch.mjs /work/before.js /work/after.js
fi
if cmp -s "$work/before.js" "$work/after.js"; then
  echo FIRST_PAINT_ALREADY_PRESENT_VERIFY_VERSION
  exit 1
fi
"$ops" smoke > "$work/precheck.log" 2>&1
healthy() {
  for i in {1..36}; do
    if "$ops" smoke > "$work/smoke.log" 2>&1; then return 0; fi
    sleep 5
  done
  return 1
}
replace() {
  local temp
  temp=$(mktemp ./first-paint.XXXXXXXX) || return 1
  cp -p "$file" "$temp" && cat "$1" > "$temp" && mv -fT "$temp" "$file"
}
cmp "$file" "$work/before.js"
replace "$work/after.js"
if "$ops" update > "$work/update.log" 2>&1 && healthy &&
   docker cp "$container:/app/$file" "$work/installed.js" &&
   cmp -s "$work/after.js" "$work/installed.js"; then
  echo FIRST_PAINT_INSTALLED
  exit 0
fi
echo "Update verification failed"
cmp "$file" "$work/after.js" || { echo "Concurrent source change. Backup: $work"; exit 1; }
if replace "$work/before.js" && "$ops" update > "$work/rollback.log" 2>&1 && healthy &&
   docker cp "$container:/app/$file" "$work/restored.js" &&
   cmp -s "$work/before.js" "$work/restored.js"; then
  echo ROLLBACK_OK
else
  echo ROLLBACK_UNCONFIRMED
fi
exit 1
