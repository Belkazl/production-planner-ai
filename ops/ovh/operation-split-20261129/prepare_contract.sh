#!/usr/bin/env bash
set -euo pipefail
test "$HOST" = 51.255.163.121 && test "$USER" = liftorbit-ci
umask 077
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
printf '%s\n' "$KEY" > "$d/key"
printf '%s\n' "$KH" > "$d/kh"
chmod 600 "$d/key" "$d/kh"
sshcmd=(ssh -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" "$USER@$HOST")
# Obtain the test-only path remapper from the runner's signed distro archive.
(cd "$d" && apt-get download proot libtalloc2 >/dev/null && mkdir sysroot && for deb in *.deb; do dpkg-deb -x "$deb" sysroot; done)
stage="liftorbit-migration/pack-adapter-qa-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
tar -C "$d/sysroot" -cf - usr | "${sshcmd[@]}" "umask 077; mkdir '$stage' && cd '$stage' && tar -xf -"
"${sshcmd[@]}" "cat > '$stage/segments.py'" < ops/ovh/operation-split-20261129/operation_segments_native.py
npm install --prefix "$d/ts" --ignore-scripts --no-save typescript@5.8.3 >/dev/null
for artifact in "$(command -v node)" "$d/ts/node_modules/typescript/lib/typescript.js" ops/ovh/operation-split-20261129/check_application.cjs ops/ovh/operation-split-20261129/patch_segment_bridge.cjs; do
  name=$(basename "$artifact")
  "${sshcmd[@]}" "umask 077; cat > '$stage/$name'" < "$artifact"
done
for clock in 1115 1615; do
  "${sshcmd[@]}" "umask 077; cat > '$stage/$clock.json'" < "$RUNNER_TEMP/pack-fixtures/$clock.json"
done
"${sshcmd[@]}" bash -s -- "$stage" "${1:-verify}" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" <<'REMOTE'
set -euo pipefail
cd "$HOME/$1"
stage=$PWD
trap 'cd "$HOME"; rm -rf -- "$stage"' EXIT
mkdir -m700 tmp
export LD_LIBRARY_PATH="$stage/usr/lib/x86_64-linux-gnu"
cat > probe.py <<'PY'
import os, sys, json, runpy, contextlib
from pathlib import Path
root=Path.home()/'liftorbit-migration'
steps=[]
def verify():
    cfg=json.loads((root/'production/current/ga-worker.json').read_text())
    os.environ.update({k:v for k,v in cfg.items() if isinstance(v,str) and k.startswith('PP_') and (k.endswith(('_B64','_CODE','_SHA256','_V1','_V2','_INSTALL')) or k=='PP_START_CMD_GOOD' or k.startswith('PP_RUNTIME_SRC_'))})
    sys.path.insert(0,str(root/'sources/current/ga'))
    from ga_workers import compile_legacy_ga, full_runtime_adapter as adapter
    steps.append('compile')
    compile_legacy_ga.build()
    steps.append('build')
    assert 'install_native_operation_segments' not in Path(adapter.__file__).read_text(), 'isolated hook requires restored baseline'
    helper=runpy.run_path('segments.py')
    original=adapter.install_packaging_early_fit
    def install(ga,model,pins):
        original(ga,model,pins)
        contract=helper['prepare_contract'](ga,adapter.SOURCE)
        ok=helper['install_native_operation_segments'](ga,None,pins,strict=True,prepared=contract,packaging_only=True)
        if ok: Path('prepared.json').write_text(json.dumps(contract))
        steps.append('installed' if ok else 'contract_mismatch')
    adapter.install_packaging_early_fit=install
    for clock,offset in [('11:15',105),('16:15',945)]:
        model=json.loads(Path(clock.replace(':','')+'.json').read_text())
        result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
        json.dumps(result,allow_nan=False)
        Path(clock.replace(':','')+'-plan.json').write_text(json.dumps(result))
        steps.append('solved')
        rows=result['operations']
        assert result['valid'] and [(r['start_min'],r['end_min'],r.get('quantity',r['batch_quantity'])) for r in rows]==[(0,30,200),(30,45,60),(offset,offset+35,140)]
        steps.append('calendar_pass')
try:
    verify()
except Exception as error:
    steps.append(type(error).__name__ if type(error).__name__ in {'OSError','ImportError','FileNotFoundError','PermissionError','ValueError','KeyError','TypeError','FullGAError','AssertionError','ModuleNotFoundError','NameError','RuntimeError','AttributeError'} else 'failed')
    raise
finally:
    Path('qa-status').write_text(' '.join(steps))
PY
# Check that /tmp is private before allowing the worker compiler to start.
touch tmp/qa-private-tmp
if ! "$stage/usr/bin/proot" -b "$stage/tmp:/tmp" /usr/bin/test -f /tmp/qa-private-tmp >probe.log 2>&1; then echo QA_REMAP_UNAVAILABLE; exit 1; fi
status=0
timeout 180 "$stage/usr/bin/proot" -b "$stage/tmp:/tmp" python3 -B probe.py >probe.log 2>&1 || status=$?
if test -f qa-status; then cat qa-status; fi
if [[ "$status" == 0 ]]; then
  chmod 700 ./node
  ./node check_application.cjs 2>application-private.log || status=$?
fi
if [[ "$status" == 0 && "$2" == prepare ]]; then
  backup="$HOME/liftorbit-migration/patch-backups/native-segments-$3-$4"
  test -s prepared.json && test -d "$backup" && test ! -e "$backup/prepared.json"
  install -m 600 prepared.json "$backup/prepared.json"
  install -m 600 verified-bridge-original.mjs verified-bridge-candidate.mjs "$backup/"
fi
exit "$status"
REMOTE
