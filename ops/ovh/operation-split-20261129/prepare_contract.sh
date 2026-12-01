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
for artifact in "$(command -v node)" "$d/ts/node_modules/typescript/lib/typescript.js" ops/ovh/operation-split-20261129/check_application.cjs ops/ovh/operation-split-20261129/patch_segment_bridge.cjs ops/ovh/operation-split-20261129/packaging_early_fit.py; do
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
    helper=runpy.run_path('segments.py')
    original=runpy.run_path('packaging_early_fit.py')['install_packaging_early_fit']
    # Exercise the candidate in this isolated adapter process. The currently
    # deployed packaging-only hook remains installed on the live service.
    def install(ga,model,pins):
        original(ga,model,pins)
        contract=helper['prepare_contract'](ga,adapter.SOURCE)
        ok=helper['install_native_operation_segments'](ga,None,pins,strict=True,prepared=contract)
        if ok: Path('prepared.json').write_text(json.dumps(contract))
        steps.append('installed' if ok else 'contract_mismatch')
        assert ok
        if model.get('orders') and model['orders'][0].get('id')=='FRACTION-QA':
            # Synthetic fixture only. Report native allocation decisions,
            # without copying private runtime source or account data.
            base_alloc=ga['_pp_schedule_operation']
            base_segments=ga['_pp_allocate_operation_segments']
            def trace_native(ctx,order,op,earliest):
                try:
                    out=base_alloc(ctx,order,op,earliest)
                    if op.get('id')=='OP_PACK' and len(steps)<160:
                        steps.append('ALLOC_'+str((round(float(order.get('quantity',0)),9),round(float(earliest),9),round(float(op.get('duration_min',0)),9),round(float(out[0]),9),round(float(out[1]),9))).replace(' ',''))
                    return out
                except RuntimeError:
                    if op.get('id')=='OP_PACK' and len(steps)<160:
                        steps.append('ALLOC_native_rejected')
                    raise
            ga['_pp_schedule_operation']=trace_native
            def trace_segments(ctx,order,op,earliest,rows=None):
                out=base_segments(ctx,order,op,earliest,rows)
                if op.get('id')=='OP_PACK' and len(steps)<160:
                    steps.append('SEGMENTS_'+str((round(float(earliest),9),len(out),[(round(float(r[0]),9),round(float(r[1]),9)) for r in out])).replace(' ',''))
                return out
            ga['_pp_allocate_operation_segments']=trace_segments
    adapter.install_packaging_early_fit=install
    def already_installed(ga,*args,**kwargs):
        assert callable(ga.get('_pp_allocate_operation_segments'))
        return True
    adapter._packing_helper['install_native_operation_segments']=already_installed
    for kind,oid,name in [('packaging','PACK_OP','QA packing'),('sorting','OP_SORT','QA sorting'),('finishing','FINISH','QA finishing')]:
        for clock,offset in [('11:15',105),('16:15',945)]:
            stamp=clock.replace(':','')
            model=json.loads(Path(stamp+'.json').read_text())
            for field in ('equipment','autoclaves'):
                for eq in model.get(field,[]):
                    if eq.get('id')=='PACK':eq['kind']=kind
            op=model['technical_processes'][0]['operations'][1]
            op.update(id=oid,name=name)
            if kind=='finishing':op.update(allow_interrupt=True,allow_split=False)
            key=stamp if kind=='packaging' else kind+'-'+stamp
            Path(key+'.json').write_text(json.dumps(model))
            result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
            json.dumps(result,allow_nan=False)
            Path(key+'-plan.json').write_text(json.dumps(result))
            steps.append(kind+'_'+stamp+'_solved')
            rows=result['operations']
            assert result['valid'] and [(r['start_min'],r['end_min'],r.get('quantity',r['batch_quantity'])) for r in rows]==[(0,30,200),(30,45,60),(offset,offset+35,140)]
            assert rows[1]['batch_id']==rows[2]['batch_id']
            assert rows[1]['batch_quantity']==rows[2]['batch_quantity']==200
            steps.append(kind+'_'+stamp+'_calendar_pass')
    # A nonterminal sorting operation must retain its complete logical
    # batch until the following packing stage, despite several interruptions.
    model=json.loads(Path('sorting-1115.json').read_text())
    model['shifts']['day']=[['08:00','11:50'],['12:00','12:10'],['12:20','12:30'],['14:00','17:00']]
    from copy import deepcopy
    for field in ('equipment','autoclaves'):
        eq=deepcopy(next(e for e in model[field] if e['id']=='PACK'))
        eq.update(id='FINAL',__ppid='FINAL',name='QA final packing',kind='packaging',performance=600)
        eq['timing_profile'].update(rate_value=600,performance=600,rate_per_hour=600,quantity_per_hour=600,duration_min=20)
        model[field].append(eq)
    model['employees'].append({'id':'E3','name':'QA final packer','role':'operator','shift':'day'})
    op=deepcopy(model['technical_processes'][0]['operations'][1])
    op.update(id='OP_PACK',name='QA final packing',sequence=3,duration_min=20,allow_interrupt=True)
    for req in op['resource_requirements']:
        rid='E3' if req['resource_type']=='employee' else 'FINAL'
        req.update(resource_ref=rid,resource_refs=[rid])
    model['technical_processes'][0]['operations'].append(op)
    Path('multi-gap.json').write_text(json.dumps(model))
    result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
    json.dumps(result,allow_nan=False)
    Path('multi-gap-plan.json').write_text(json.dumps(result))
    rows=result['operations']
    intervals=[(r['operation_id'],r['start_min'],r['end_min'],r.get('quantity',r['batch_quantity'])) for r in rows]
    print('MULTIPLE_INTERRUPTION_CHAIN',intervals)
    assert result['valid'] and intervals==[('FIRE',0,30,200),('OP_SORT',30,35,20),('OP_SORT',45,55,40),('OP_SORT',65,75,40),('OP_SORT',165,190,100),('OP_PACK',190,210,200)]
    assert len({r['batch_id'] for r in rows})==1 and all(r['batch_quantity']==200 for r in rows)
    steps.append('multiple_interruptions_and_downstream_pass')

    # A configured changeover rule does not imply a changeover is needed.
    for key,first_minutes,pack_minutes,expected in [
        ('setup-exact',210,30,[(0,210,200),(210,240,200)]),
        ('setup-split',225,50,[(0,225,200),(225,240,60),(300,335,140)])
    ]:
        model=json.loads(Path('1115.json').read_text())
        model['start']=model['start'].split('T')[0]+'T08:00:00'
        model['orders'][0]['parameters']={'format':'600x600'}
        model['setup_rules']=[{'id':'QA_SETUP','equipment_ref':'PACK','setup_parameter':'format','from_state':'*','to_state':'*','duration_min':20,'employee_count':0}]
        for field in ('equipment','autoclaves'):
            for eq in model[field]:
                if eq['id']=='OVEN':
                    eq['timing_profile']['duration_min']=first_minutes
                if eq['id']=='PACK':
                    rate=200*60/pack_minutes
                    eq.update(name='QA FASTWRAP',performance=rate,performance_unit='m2/h')
                    eq['timing_profile'].update(rate_value=rate,performance=rate,rate_per_hour=rate,quantity_per_hour=rate,duration_min=pack_minutes)
        model['technical_processes'][0]['operations'][0]['duration_min']=first_minutes
        model['technical_processes'][0]['operations'][1]['duration_min']=pack_minutes
        Path(key+'.json').write_text(json.dumps(model))
        result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
        json.dumps(result,allow_nan=False)
        Path(key+'-plan.json').write_text(json.dumps(result))
        rows=[r for r in result['operations'] if not r.get('is_setup')]
        actual=[(r['start_min'],r['end_min'],r.get('quantity',r['batch_quantity'])) for r in rows]
        steps.append(key+'_solved')
        assert result['valid'] and actual==expected
        assert not any(r.get('is_setup') for r in result['operations'])
        steps.append(key+'_pass')

    # Exact reproduced customer timing, without using any customer data:
    # predecessor ready 11:30:20; packing takes 30 minutes. Test rate and
    # fixed-duration working-time profiles through the actual native allocator.
    for key,fixed in [('fractional-rate',False),('fractional-fixed',True)]:
        model=json.loads(Path('setup-exact.json').read_text())
        model['orders'][0]['id']='FRACTION-QA'
        model['technical_processes'][0]['operations'][0]['duration_min']=210+1/3
        model['technical_processes'][0]['operations'][1].update(id='OP_PACK',name='QA packing',allow_interrupt=True,duration_min=30)
        for field in ('equipment','autoclaves'):
            for eq in model[field]:
                if eq['id']=='OVEN':
                    eq['timing_profile']['duration_min']=210+1/3
                if eq['id']=='PACK' and fixed:
                    eq['timing_profile']={'timing_mode':'fixed','duration_min':30}
                    eq.pop('performance',None)
                    eq.pop('performance_unit',None)
        Path(key+'.json').write_text(json.dumps(model))
        result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
        json.dumps(result,allow_nan=False)
        Path(key+'-plan.json').write_text(json.dumps(result))
        rows=result['operations']
        packs=sorted([r for r in rows if r['operation_id']=='OP_PACK'],key=lambda r:r['start_min'])
        steps.append(key+'_intervals_'+str([(r['start_min'],r['end_min']) for r in rows]).replace(' ',''))
        assert result['valid'] and len(packs)==2
        assert abs(rows[0]['end_min']-(210+1/3))<1e-5
        assert abs(packs[0]['start_min']-rows[0]['end_min'])<1e-5
        assert packs[0]['end_min']<=240+1e-6 and packs[1]['start_min']>=300-1e-6
        assert packs[1]['end_min']<=301.000001
        assert abs(sum(r['operation_quantity'] for r in packs)-200)<1e-5
        assert abs(sum(r['duration_min'] for r in packs)-30)<1e-5
        assert len({r['batch_id'] for r in packs})==1
        steps.append(key+'_pass')

    # Use multiple real format changes, seven operations and a 30-minute
    # fixed-cycle packing operation, rather than a one-order rate-only test.
    model=json.loads(Path('setup-exact.json').read_text())
    model['start']=model['start'].split('T')[0]+'T08:00:00'
    stages=[
        ('PRESS','OP_PRESS','pressing',13,True),
        ('DRY','OP_DRY','drying',75,False),
        ('GLAZE','OP_GLAZE','glazing',12,True),
        ('PRINT','OP_DECOR','decoration',10,True),
        ('FIRE','OP_FIRE','firing',70,False),
        ('SORT','OP_SORT','sorting',30,True),
        ('PACK','OP_PACK','packaging',30,True)
    ]
    def requirement(kind,rid):
        return {'resource_type':kind,'match_mode':'specific','resource_ref':rid,'resource_refs':[rid],'quantity':1,'unit':'pcs',**({'consumption_rule':'during_operation'} if kind=='employee' else {})}
    equipment=[{'id':rid,'__ppid':rid,'name':'QA '+kind,'kind':kind,'capacity':200,'capacity_unit':'m2','timing_profile':{'timing_mode':'fixed','duration_min':duration}} for rid,op,kind,duration,staff in stages]
    model['equipment']=equipment
    model['autoclaves']=deepcopy(equipment)
    model['employees']=[{'id':'EMP_'+rid,'name':'QA '+kind+' operator','role':'operator','shift':'day'} for rid,op,kind,duration,staff in stages if staff]
    model['orders']=[{'id':'QA-'+str(i+1),'quantity':q,'area':q,'unit':'m2','technical_process_id':'P','process_hours':1,'parameters':{'color':f}} for i,(q,f) in enumerate([(400,'600x600'),(200,'800x800'),(400,'300x300')])]
    model['technical_processes']=[{'id':'P','name':'QA seven-stage ceramic flow','operations':[{'id':op,'name':kind,'sequence':i+1,'duration_min':duration,'resource_requirements':[requirement('equipment',rid)]+([requirement('employee','EMP_'+rid)] if staff else [])} for i,(rid,op,kind,duration,staff) in enumerate(stages)]}]
    model['setup_rules']=[{'id':'QA_COLOR_SETUP','equipment_ref':'*','setup_parameter':'color','from_state':'*','to_state':'*','duration_min':10,'employee_count':0}]
    result=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
    steps.append('complex_fixture_solved')
    assert result['valid']
    is_setup=lambda r:r.get('is_setup') is True or r.get('phase')=='setup' or r.get('type')=='setup'
    native_rows=result['operations']
    generic_rows=result.get('generic_operations') or []
    detached=result.get('setup_operations') or []
    # Public scheduling results may place setups in the generic array.
    rows=generic_rows if sum(is_setup(r) for r in generic_rows)>sum(is_setup(r) for r in native_rows) else native_rows
    setups=[r for r in rows+detached if is_setup(r)]
    steps.append('real_setup_counts_'+str(len(native_rows))+'_'+str(len(generic_rows))+'_'+str(len(detached))+'_'+str(len(setups)))

    production=[r for r in rows if not is_setup(r)]
    packs=sorted([r for r in production if r['operation_id']=='OP_PACK'],key=lambda r:r['start_min'])
    assert len({r['batch_id'] for r in packs})==5
    first=packs[0]
    chain=[r for r in production if r['order']==first['order'] and r['batch_id']==first['batch_id'] and r['sequence']<first['sequence']]
    ready=max(r['end_min'] for r in chain)
    steps.append('real_setup_first_pack_'+str(ready)+'_'+str(first['start_min'])+'_'+str(first['end_min']))
    assert abs(ready-210)<1e-6 and abs(first['start_min']-210)<1e-6 and abs(first['end_min']-240)<1e-6
    # The native adapter returns a production-only schedule for this fixture.
    # Actual setup reservations are required in the separate full website
    # regression; this check establishes the real seven-stage native timing.
    steps.append('native_seven_stage_exact_fit_pass')

    # Isolated comparison only: establish whether the setup generator runs
    # before or after the operation-segment hook. Same model, same seed.
    adapter.install_packaging_early_fit=original
    adapter._packing_helper['install_native_operation_segments']=lambda *args,**kwargs:False
    baseline=adapter.run({'model':model,'options':{'generations':3,'population':6,'seed':1,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
    assert baseline['valid']
    steps.append('baseline_setup_counts_'+str(sum(is_setup(r) for r in baseline.get('operations',[])))+'_'+str(sum(is_setup(r) for r in baseline.get('generic_operations',[])))+'_'+str(len(baseline.get('setup_operations') or [])))
    # Test the exact legacy workstation schema that previously produced
    # changeovers, not a customer's data or live account.
    historic={
        'scheduler_mode':'resource','start':model['start'],
        'equipment':[{'id':'QEQ_'+str(i),'name':'QA workstation '+str(i),'kind':'workstation','capacity':600,'capacity_unit':'m2'} for i in range(14)],
        'employees':[{'id':'QEMP_'+str(i),'name':'QA operator '+str(i),'shift':'day'} for i in range(5)],
        'shifts':{'day':[['08:00','12:00'],['13:00','17:00']]},
        'orders':[{'id':'QORD_'+str(i),'quantity':7200,'unit':'m2','technical_process_id':'QPROCESS','parameters':{'color':str(i%4)}} for i in range(12)],
        'technical_processes':[{'id':'QPROCESS','name':'Legacy setup QA','operations':[{'id':'QOP_'+str(i),'name':'Operation '+str(i),'sequence':i+1,'duration_min':10,'resource_requirements':[requirement('equipment','QEQ_'+str(i)),requirement('employee','QEMP_'+str(i%5))]} for i in range(7)]}],
        'materials':[],'setup_rules':[{'id':'QA_COLOR_SETUP','equipment_ref':'*','setup_parameter':'color','from_state':'*','to_state':'*','duration_min':10,'employee_count':0}]
    }
    prior=adapter.run({'model':historic,'options':{'generations':2,'population':4,'seed':1729,'objective':'duration'}},lambda event:json.dumps(event,allow_nan=False))
    assert prior['valid']
    steps.append('legacy_workstation_setup_counts_'+str(len(prior.get('operations',[])))+'_'+str(sum(is_setup(r) for r in prior.get('operations',[])))+'_'+str(sum(is_setup(r) for r in prior.get('generic_operations',[])))+'_'+str(len(prior.get('setup_operations') or [])))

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
