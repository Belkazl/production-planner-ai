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
stage="liftorbit-migration/pause-adapter-qa-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
tar -C "$d/sysroot" -cf - usr | "${sshcmd[@]}" "umask 077; mkdir '$stage' && cd '$stage' && tar -xf -"
"${sshcmd[@]}" "cat > '$stage/pauses.py'" < ops/ovh/operation-pause-20261201/operation_pause_native.py
npm install --prefix "$d/ts" --ignore-scripts --no-save typescript@5.8.3 >/dev/null
for artifact in "$(command -v node)" "$d/ts/node_modules/typescript/lib/typescript.js" ops/ovh/operation-pause-20261201/check_application.cjs ops/ovh/operation-pause-20261201/patch_pause_bridge.cjs; do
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
    assert isinstance(adapter._packing_helper,dict), 'expected installed release helper'
    from copy import deepcopy
    helper=runpy.run_path('pauses.py')
    import inspect
    # Same exact source transformation is applied in the release build.
    checkpoint=inspect.getsource(adapter._pp_shift_safe_checkpoint)
    adapter._packing_helper['retime_paused_checkpoint_row']=helper['retime_paused_checkpoint_row']
    exec(compile(helper['patch_shift_checkpoint_source'](checkpoint),'<pause-aware-checkpoint>','exec'),adapter.__dict__)
    steps.append('pause_aware_checkpoint_installed')
    # Transform the known independent shift-check contract locally in this
    # isolated fixture process. No production source is printed or exported.
    from ga_workers import constraints
    constraints._pp_verified_staff_work_intervals=helper['verified_staff_work_intervals']
    check=helper['patch_independent_shift_verification'](inspect.getsource(constraints._verify))
    exec(compile(check,'<pause-aware-independent-shifts>','exec'),constraints.__dict__)
    strict_verify=constraints._verify
    def verify_synthetic(model,sim,pins,ga):
        try:
            result=strict_verify(model,sim,pins,ga)
            if any(row.get('work_intervals') for row in sim.get('operations',[])) and 'INDEPENDENT_PAUSE_VALID' not in steps:
                steps.append('INDEPENDENT_PAUSE_VALID')
            return result
        except constraints.PinConstraintError as exc:
            code=str(exc)
            if code in ('schedule_staff_shift_invalid','schedule_resource_overlap','schedule_legacy_validation_failed','schedule_material_shortage','schedule_unknown_resource','schedule_bad_interval','schedule_no_operations','pin_moved','pin_resource_changed','pin_not_marked'):
                marker='INDEPENDENT_REJECTION_'+code
                if marker not in steps:steps.append(marker)
            else:
                marker='INDEPENDENT_REJECTION_other'
                if marker not in steps:steps.append(marker)
            raise
    constraints._verify=verify_synthetic
    adapter._verify=verify_synthetic
    steps.append('pause_aware_independent_shift_verifier_installed')
    original=adapter.install_packaging_early_fit
    def install(ga,model,pins):
        original(ga,model,pins)
        contract=helper['prepare_contract'](ga,adapter.SOURCE)
        ok=helper['install_native_operation_pauses'](ga,None,pins,strict=True,prepared=contract)
        if ok:Path('prepared.json').write_text(json.dumps(contract))
        steps.append('installed' if ok else 'contract_mismatch')
        assert ok
        validate=ga['_pp_validate_generic']
        def validate_fixture(model,res):
            value=validate(model,res)
            if value and len(steps)<80:
                # The only model loaded by this test is a disposable synthetic
                # fixture. Emit bounded validation diagnostics, no source/data dumps.
                import re
                safe=[str(x)[:220] for x in value if isinstance(x,str) and re.fullmatch(r"[a-zA-Z0-9_ :.()/-]{1,220}",str(x))]
                steps.append('VALIDATOR_'+str(safe).replace(' ','_'))
                if not any(x.startswith('PAUSE_REPLAY_') for x in steps):
                    for row in res.get('operations',[]):
                        if row.get('work_intervals'):
                            fields={k:row.get(k) for k in ('operation_id','start_min','end_min','duration_min','work_duration_min','pause_duration_min','calendar_duration_min','work_intervals')}
                            steps.append('PAUSE_REPLAY_'+json.dumps(fields,separators=(',',':')))
                            break
            return value
        ga['_pp_validate_generic']=validate_fixture
        allocate=ga['_pp_allocate_operation_with_pauses']
        def trace_fixture(ctx,order,op,earliest,rows=None):
            fractional=(op.get('id')=='OP_PACK' and abs(earliest-(210+1/3))<1e-4)
            if fractional and 'fractional_allocator_checked' not in steps:
                # Replay a disposable copy using the exact same native allocator.
                candidate=helper['allocate_operation_with_pauses']
                native=ga['_pp_schedule_operation']
                samples=[]
                def observe(context,order,op,ready):
                    try:
                        result=native(context,order,op,ready)
                    except RuntimeError:
                        samples.append(('no_slot',round(ready,6)))
                        raise
                    samples.append(('slot',round(ready,6),round(result[0],6),round(result[1],6)))
                    return result
                result=candidate(observe,deepcopy(ctx),order,op,earliest,rows)
                steps.append('fractional_allocator_checked')
                steps.append(str(samples[:6]))
                ids,machines=result[2:4]
                free=helper['_available_windows'](ctx,ids,machines,earliest,result[1])
                steps.append('fractional_window_count_'+str(len(free)))
                if free:
                    steps.append('fractional_first_window_'+str(tuple(round(v,6) for v in free[0])))
                    steps.append('fractional_setup_permits_'+str(helper['_setup_window_safe'](ctx,op,order,ids,machines,earliest,300+1/3,rows,[])))
            value=allocate(ctx,order,op,earliest,rows)
            if op.get('id')=='OP_PACK' and abs(earliest-(210+1/3))<1e-4:
                sample=('FRACTIONAL_PACK_RESULT', round(value[0],6), round(value[1],6), bool(value[-1]))
                if str(sample) not in steps:
                    steps.append(str(sample))
            return value
        ga['_pp_allocate_operation_with_pauses']=trace_fixture
    adapter.install_packaging_early_fit=install
    def already_installed(ga,*args,**kwargs):
        assert callable(ga.get('_pp_allocate_operation_with_pauses'))
        return True
    adapter._packing_helper['install_native_operation_segments']=already_installed
    def require(kind,rid):
        return {'resource_type':kind,'match_mode':'specific','resource_ref':rid,'resource_refs':[rid],'quantity':1,'unit':'pcs',**({'consumption_rule':'during_operation'} if kind=='employee' else {})}
    def solve(key,model,expected):
        Path(key+'.json').write_text(json.dumps(model))
        result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
        json.dumps(result,allow_nan=False)
        Path(key+'-plan.json').write_text(json.dumps(result))
        rows=[r for r in result['operations'] if not r.get('is_setup')]
        steps.append(key+'_rows_'+str([(r.get('operation_id'),r['start_min'],r['end_min'],r.get('work_duration_min')) for r in rows]).replace(' ',''))
        assert result['valid'] and len(rows)==len(expected)
        assert len({r['batch_id'] for r in rows})==1
        assert all(r['batch_quantity']==200 and r.get('quantity',200)==200 and 'segment_index' not in r and 'segment_count' not in r for r in rows)
        def same(a,b):return abs(float(a)-float(b))<3e-6
        for row,(start,end,work) in zip(rows,expected):
            assert same(row['start_min'],start) and same(row['end_min'],end)
            assert same(row['duration_min'],end-start)
            if work is not None:
                assert same(row['work_duration_min'],work)
                assert same(row['pause_duration_min'],end-start-work)
                assert same(row['calendar_duration_min'],end-start)
                spans=row['work_intervals']
                assert len(spans)>=2
                assert same(spans[0]['start_min'],start) and same(spans[-1]['end_min'],end)
                assert same(sum(s['end_min']-s['start_min'] for s in spans),work)
            else:assert 'work_intervals' not in row
        steps.append(key+'_one_operation_pass')
        return result
    originals={clock:json.loads(Path(clock+'.json').read_text()) for clock in ('1115','1615')}
    for key,clock,kind,oid,offset in [('1115','1115','packaging','PACK_OP',105),('1615','1615','packaging','PACK_OP',945),('sorting-1115','1115','sorting','OP_SORT',105),('finishing-1115','1115','finishing','OP_FINISH',105)]:
        model=deepcopy(originals[clock])
        for field in ('equipment','autoclaves'):
            for eq in model.get(field,[]):
                if eq['id']=='PACK':eq['kind']=kind
        op=model['technical_processes'][0]['operations'][1]
        op.update(id=oid,allow_interrupt=True,allow_split=False)
        solve(key,model,[(0,30,None),(30,offset+35,50)])
    for key,fixed,allowed in [('fractional-rate',False,True),('fractional-fixed',True,True),('denied',True,False),('firing',True,False)]:
        model=deepcopy(originals['1115'])
        model['start']=model['start'].split('T')[0]+'T08:00:00'
        model['orders'][0]['parameters']={'format':'A'}
        model['setup_rules']=[{'id':'QA_SETUP','equipment_ref':'PACK','setup_parameter':'format','from_state':'*','to_state':'*','duration_min':20,'employee_count':0}]
        first,op=model['technical_processes'][0]['operations']
        first['duration_min']=210+1/3
        op.update(id='OP_FIRE' if key=='firing' else 'OP_PACK',name='Firing' if key=='firing' else 'QA packing',duration_min=30,allow_interrupt=allowed,allow_split=False)
        for field in ('equipment','autoclaves'):
            for eq in model.get(field,[]):
                if eq['id']=='OVEN':eq['timing_profile']['duration_min']=210+1/3
                if eq['id']=='PACK':
                    if fixed:
                        eq['timing_profile']={'timing_mode':'fixed','duration_min':30}
                        eq.pop('performance',None);eq.pop('performance_unit',None)
                    else:
                        eq.update(performance=400,performance_unit='m2/h')
                        eq['timing_profile'].update(rate_value=400,performance=400,rate_per_hour=400,quantity_per_hour=400,duration_min=30)
        solve(key,model,[(0,210+1/3,None),(210+1/3,300+1/3,30) if allowed else (300,330,None)])
    model=deepcopy(originals['1115'])
    model['shifts']['day']=[['08:00','11:50'],['12:00','12:10'],['12:20','12:30'],['14:00','17:00']]
    op=model['technical_processes'][0]['operations'][1]
    op.update(id='OP_SORT',name='QA sorting',allow_interrupt=True,allow_split=False)
    for field in ('equipment','autoclaves'):
        for eq in model[field]:
            if eq['id']=='PACK':eq['kind']='sorting'
        eq=deepcopy(next(e for e in model[field] if e['id']=='PACK'))
        eq.update(id='FINAL',__ppid='FINAL',name='QA final packing',kind='packaging',performance=600)
        eq['timing_profile'].update(rate_value=600,performance=600,rate_per_hour=600,quantity_per_hour=600,duration_min=20)
        model[field].append(eq)
    model['employees'].append({'id':'E3','name':'QA final packer','role':'operator','shift':'day'})
    model['technical_processes'][0]['operations'].append({'id':'OP_PACK','name':'QA final packing','sequence':3,'duration_min':20,'allow_interrupt':True,'resource_requirements':[require('equipment','FINAL'),require('employee','E3')]})
    solve('multi-gap',model,[(0,30,None),(30,190,50),(190,210,None)])

try:
    verify()
except Exception as error:
    steps.append(type(error).__name__ if type(error).__name__ in {'OSError','ImportError','FileNotFoundError','PermissionError','ValueError','KeyError','TypeError','FullGAError','AssertionError','ModuleNotFoundError','NameError','RuntimeError','AttributeError'} else 'failed')
    import re,traceback
    message=str(error)
    if re.fullmatch(r"[a-zA-Z0-9_ :.(),;=\[\]/-]{1,400}",message):
        steps.append('ERROR_'+message.replace(' ','_'))
    steps.append('FRAMES_'+str([(Path(f.filename).name,f.lineno,f.name) for f in traceback.extract_tb(error.__traceback__)[-5:]]).replace(' ',''))
    # Log only the exception class and whitelisted scheduler error codes
    # for the synthetic test; never log source, traceback text or model data.
    cause=error.__cause__
    seen=set()
    while cause is not None and id(cause) not in seen and len(seen)<5:
        seen.add(id(cause))
        label=type(cause).__name__
        code=str(cause)
        if re.fullmatch(r"(?:joint_|ga_|schedule_|pin_|invalid_operation_)[a-z0-9_]{1,90}",code):
            label+=':'+code
        steps.append('ROOT_CAUSE_'+label)
        cause=cause.__cause__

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
  backup="$HOME/liftorbit-migration/patch-backups/native-pauses-$3-$4"
  test -s prepared.json && test -d "$backup" && test ! -e "$backup/prepared.json"
  install -m 600 prepared.json "$backup/prepared.json"
  install -m 600 verified-bridge-original.mjs verified-bridge-candidate.mjs "$backup/"
fi
exit "$status"
REMOTE
