#!/usr/bin/env bash
set -Eeuo pipefail
d=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(git -C "$d" rev-parse --show-toplevel)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
base=$(git -C "$root" rev-parse refs/remotes/origin/ops/ovh-landing-staging-20261106)
files=(growth.mjs public-preview.mjs conversion.mjs index.html site.css site.js favicon.svg)
git -C "$root" archive "$base" "${files[@]}" | tar -xf - -C "$fixture"
mkdir "$fixture/industries"
cp "$root"/ops/ovh/industries-20261207/industry-bundle/{index.html,coffee-roasting.html,industry.css} "$fixture/industries/"
cat > "$fixture/old.js" <<'STUB'
/* LIFTORBIT_GEO_INDEX_V1 LIFTORBIT_GA4_BASIC_V1 LIFTORBIT_UNEED_FOOTER_V2 LIFTORBIT_EDITORIAL_AUTOPUBLISH_V1 */
async function existing(req,ppUneedResponse) {
  return ppGa4Landing(req,await ppUneedPublicFooter(req,ppUneedResponse));
}
const ppUneedBadge = "";
const ppGa4Settings = "";
STUB
python3 "$d/patch.py" "$fixture/old.js" "$fixture/patched.js"
if python3 "$d/patch.py" "$fixture/patched.js" "$fixture/must-not-write.js" 2>/dev/null;then exit 1;fi
test ! -e "$fixture/must-not-write.js"
cd "$d"
LO_FIXTURE="$fixture" node test-browser.cjs
