"""Replay the exact worker selection and final checkpoint branches from production source."""
import ast,copy,importlib.util,sys,types
from pathlib import Path
root=Path(sys.argv[1])
package=types.ModuleType("ga_workers")
package.__path__=[str(root)]
sys.modules["ga_workers"]=package
spec=importlib.util.spec_from_file_location("ga_workers.joint_minibatch",root/"joint_minibatch.py")
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
base=dict(duration_minutes=13340,batch_count=124,operator_wait_minutes=736278,machine_idle_minutes=154812,valid=True)
good=dict(base,operator_wait_minutes=735483,machine_idle_minutes=154797)
tradeoff=dict(base,operator_wait_minutes=735400,machine_idle_minutes=154950)
other=dict(base,operator_wait_minutes=735900,machine_idle_minutes=154810)
model={"orders":[]}
def prefer(a,b,ref=base):
    return m._pp_joint_reference_prefers("duration",(a["duration_minutes"],),a,(b["duration_minutes"],),b,model,ref)
assert prefer(good,base) and not prefer(base,good)
assert prefer(good,tradeoff), "reference-dominating plan must beat an incomparable inadmissible incumbent"
assert not prefer(tradeoff,good)
assert prefer(good,other) and not prefer(other,good)
assert not prefer(dict(good,duration_minutes=13341),base)
assert prefer(dict(base,duration_minutes=13339,operator_wait_minutes=900000),base)
tree=ast.parse((root/"joint_minibatch.py").read_text())
native=next(n for n in ast.walk(tree) if isinstance(n,ast.FunctionDef) and n.name=="optimize")
node=next(n for n in ast.walk(native) if isinstance(n,ast.If) and "_pp_joint_reference_prefers" in ast.unparse(n.test))
assert ast.unparse(node.body[0])=="best = (score, genome, copy.deepcopy(sim))"
assert ast.unparse(node.body[1])=="runtime['best_genome'] = genome"
branch=ast.If(test=node.test,body=node.body[:2],orelse=[])
code=compile(ast.fix_missing_locations(ast.Module(body=[branch],type_ignores=[])),"<native-selection>","exec")
ns=dict(vars(m),copy=copy,objective="duration",normalized=model,best=None,runtime={},ga={"_PP_SERVER_CONTINUATION_FLOOR":base})
for i,plan in enumerate((tradeoff,good,other,base)):
    sim=dict(plan,operations=[{"identity":i}])
    ns.update(score=(sim["duration_minutes"],),genome="genome-"+str(i),sim=sim)
    exec(code,ns)
assert ns["best"][1]=="genome-1" and ns["runtime"]["best_genome"]=="genome-1"
assert ns["best"][2]["operations"]==[{"identity":1}]
assert ns["best"][2]["operator_wait_minutes"]==735483
assert ns["best"][2]["machine_idle_minutes"]==154797
tree=ast.parse((root/"full_runtime_adapter.py").read_text())
terminal=next(n for n in ast.walk(tree) if isinstance(n,ast.If) and "_pp_joint_verified_prefers" in ast.unparse(n.test))
code=compile(ast.fix_missing_locations(ast.Module(body=[terminal],type_ignores=[])),"<terminal-checkpoint>","exec")
checkpoint=dict(good,operations=[{"identity":"improved"}],resume_state={"identity":"improved-genome"},_pp_verified_checkpoint_v1=True)
ns=dict(copy=copy,_pp_joint_verified_prefers=m._pp_joint_verified_prefers,
    objective="duration",normalized=model,ga={"_PP_SERVER_CONTINUATION_FLOOR":base},
    result=dict(base,operations=[{"identity":"old"}],optimization_run=8),best_checkpoint=checkpoint,priority=None)
exec(code,ns)
assert ns["result"]["operations"]==checkpoint["operations"]
assert ns["result"]["resume_state"]==checkpoint["resume_state"]
assert ns["result"]["optimization_run"]==8
assert ns["result"]["operator_wait_minutes"]==735483

dated={"start":"2026-12-04T08:00:00","orders":[{"id":"QA1","ship_by":"2026-12-05T08:30"},
                                               {"id":"QA2","ship_by":"2026-12-07T10:30"}]}
ops=[{"order":"QA1","end_min":1000,"phase":"process"},{"order":"QA2","end_min":3000,"phase":"process"}]
ref2=dict(valid=True,partial=False,duration_minutes=16232,batch_count=124,
          operator_wait_minutes=1010098,machine_idle_minutes=195301,operations=ops)
good2=dict(ref2,operator_wait_minutes=1002769,machine_idle_minutes=195197)
bad2=dict(ref2,operator_wait_minutes=1002700,machine_idle_minutes=195500)
def dated_prefer(a,b):
    return m._pp_joint_reference_prefers("duration",m.deadline_score(dated,a,(a["duration_minutes"],)),a,
        m.deadline_score(dated,b,(b["duration_minutes"],)),b,dated,ref2)
assert len(m.deadline_report(dated,ref2))==2
assert dated_prefer(good2,ref2) and not dated_prefer(ref2,good2)
assert dated_prefer(good2,bad2) and not dated_prefer(bad2,good2)
late2=dict(good2,duration_minutes=16231,operations=[{"order":"QA1","end_min":1500,"phase":"process"},ops[1]])
assert not dated_prefer(late2,ref2) and dated_prefer(ref2,late2)
assert dated_prefer(dict(good2,duration_minutes=16232.005),ref2), "equal to hundredths must consider secondary metrics"
checkpoint2=dict(good2,_pp_verified_checkpoint_v1=True,resume_state={"identity":"good"})
raw=dict(ref2,sequence=8,operator_wait_minutes=1,machine_idle_minutes=1)
payload=m._pp_verified_metric_payload(raw,checkpoint2,dated)
assert payload["operator_wait_minutes"]==1002769 and payload["machine_idle_minutes"]==195197
assert payload["ship_by"]=={"total":2,"on_time":2,"late":0,"not_planned":0}
assert payload["verified_best"] is True and payload["batch_count"]==124
assert m._pp_verified_metric_payload(raw,good2,dated) is None
print("GA_DATED_REFERENCE_AND_VERIFIED_METRICS_PASS",flush=True)

# New search leaders are no longer suppressed by the legacy time gate.
adapter_src=(root/"full_runtime_adapter.py").read_text(encoding="utf-8")
adapter_ast=ast.parse(adapter_src)
best_callbacks=[n for n in ast.walk(adapter_ast) if isinstance(n,ast.FunctionDef) and n.name=="captured_progress_best"]
assert len(best_callbacks)==1
best_callback=ast.get_source_segment(adapter_src,best_callbacks[0])
assert "PP_GA_IMMEDIATE_BEST_CHECKPOINT_V4" in best_callback
assert "now_check-state['best_checked_at']>=1.5" not in best_callback
assert "_live_scheduler_preview" in best_callback and "_pp_joint_verified_prefers" in best_callback
print("GA_IMMEDIATE_VERIFIED_LEADER_CHECK_PASS",flush=True)
print("GA_ACTUAL_WORKER_AND_TERMINAL_CHECKPOINT_REGRESSION_PASS",flush=True)

# Test all 120 permutations and the actual search score / incumbent branch.
import itertools
keys=('deadlines','duration','cycles','wait','idle')
model=dated
a=dict(ref2,duration_minutes=10000,operations=[{"order":"QA1","end_min":1501},{"order":"QA2","end_min":3000}])
b=dict(ref2,duration_minutes=10001,operations=ops)
assert m._pp_priority_prefers(b,a,model,keys)
assert m._pp_priority_prefers(a,b,model,('duration','deadlines','cycles','wait','idle'))
assert m._pp_priority_rank(dict(a,operations=[]),model,keys) is None
assert m._pp_priority_rank(a,model,['duration']*5) is None
for order in itertools.permutations(keys):
    ga={'_PP_PRIORITY_ORDER':order,'_pp_obj_key':lambda *_: (_ for _ in ()).throw(AssertionError('legacy scorer invoked'))}
    ra,rb=m._score(ga,a,"duration",model),m._score(ga,b,"duration",model)
    assert (ra<rb)==(order.index('duration')<order.index('deadlines'))
    assert m._pp_joint_reference_prefers("duration",ra,a,rb,b,model,None,order)==(ra<rb)
    assert m._pp_joint_verified_prefers(a,b,"duration",model,None,order)==(ra<rb)
    assert m._pp_priority_rank(a,model,order)==ra
    # Lower-priority regressions are allowed only after a higher-priority improvement.
    first=order[0]
    x,y=dict(ref2),dict(ref2)
    if first=='deadlines':
        y=dict(a,duration_minutes=1,batch_count=1,operator_wait_minutes=0,machine_idle_minutes=0)
    else:
        metric=m._PP_PRIORITY_METRICS[first]
        x[metric]=1
        for other in m._PP_PRIORITY_METRICS.values():
            if other!=metric:x[other]=y[other]+1000000
    assert m._pp_priority_prefers(x,y,model,order),order
# Exact same rounded value is a tie; next metric decides.
assert m._pp_priority_prefers(dict(ref2,duration_minutes=16232.004,operator_wait_minutes=1),ref2,model,keys)
assert not m._pp_priority_prefers(dict(ref2,duration_minutes=16232.006,operator_wait_minutes=1),ref2,model,keys)
assert m._pp_verified_metric_payload({"sequence":1},dict(checkpoint2,optimization_priorities=list(keys)),model)["optimization_priorities"]==list(keys)
assert "PP_PRIORITY_RUN_OPTIONS_V1" in adapter_src and "_PP_PRIORITY_ENGINE_INSTALLED" in adapter_src
print("PP_PRIORITY_ACTUAL_WORKER_ALL_120_ORDERS_PASS",flush=True)

# Exercise the exact helper installed into the staged worker source.
import runpy
_integrity_tests=runpy.run_path(str(Path(__file__).with_name("integrity_test.py")),run_name="integrity_regression")
_integrity_tests["run_checks"](vars(m))


# Verify the actual installed checkpoint and terminal branches, rather than a
# reconstructed mock of their evidence handling.
def installed_evidence_call(fn,plan_name,model_name):
    calls=[n for n in ast.walk(fn) if isinstance(n,ast.Expr) and isinstance(n.value,ast.Call)
           and isinstance(n.value.func,ast.Name) and n.value.func.id=="pi_attach_evidence"]
    assert len(calls)==1,(fn.name,len(calls))
    call=calls[0]
    assert [ast.unparse(a) for a in call.value.args]==[plan_name,model_name,"deadline_report"]
    code=compile(ast.fix_missing_locations(ast.Module(body=[call],type_ignores=[])),"<installed-evidence>","exec")
    input_model={"start":"2026-12-04T08:00:00","technical_processes":[{"id":"P"}],
                 "orders":[{"id":"QA1","ship_by":"2026-12-04T09:00"}]}
    plan={"integrity_version":m.PI_VERSION,"valid":True,"partial":False,
          "operations":[{"order":"QA1","start_min":0,"end_min":90}]}
    ns={plan_name:plan,model_name:input_model,"pi_attach_evidence":m.pi_attach_evidence,
        "deadline_report":m.deadline_report}
    exec(code,ns)
    assert plan["input_model"]==input_model and plan["input_model"] is not input_model
    assert plan["order_deadlines"]==[{"order_id":"QA1","deadline_min":60.0,"completion_min":90,
                                      "late_minutes":30.0,"status":"late"}]
    input_model["orders"][0]["id"]="mutated"
    assert plan["input_model"]["orders"][0]["id"]=="QA1"
adapter=ast.parse(adapter_src)
preview=next(n for n in ast.walk(adapter) if isinstance(n,ast.FunctionDef) and n.name=="_live_scheduler_preview")
run=next(n for n in ast.walk(adapter) if isinstance(n,ast.FunctionDef) and n.name=="run")
installed_evidence_call(preview,"plan","model")
installed_evidence_call(run,"result","normalized")
assert adapter_src.index("pi_attach_evidence(plan,model,deadline_report)")<adapter_src.index("plan['_pp_verified_checkpoint_v1']=True")
print("RESOURCE_INTEGRITY_CHECKPOINT_AND_TERMINAL_EVIDENCE_PASS",flush=True)


# Reproduce the exact failure: an independently verified initial schedule
# that has not entered the GA incumbent cache gets a v1 native export.
from ga_workers import joint_continuation as jc
resume_model={"start":"2026-12-04T08:00:00","quantity_unit":"m2",
              "technical_processes":[{"id":"P"}],
              "orders":[{"id":"A","quantity":81.25,"unit":"m2"},{"id":"B","quantity":62.5,"unit":"m2"}],
              "equipment":[{"id":"E","capacity":40}]}
resume_plan={"valid":True,"partial":False,"integrity_version":m.PI_VERSION,
             "order_sequence":["B","A"],"duration_minutes":100.0,"optimization_run":2,"total_generations":6,
             "batches":[{"order":"A","batch":1,"quantity":40},{"order":"A","batch":2,"quantity":40},
                        {"order":"A","batch":3,"quantity":1.25},{"order":"B","batch":1,"quantity":40},
                        {"order":"B","batch":2,"quantity":22.5}]}
loaded=[]
hooks={"version":jc.JOINT_SCHEMA,"export_incumbent":lambda p:None,"load_incumbent":lambda g:loaded.append(g)}
resume_ga={jc.STATE_KEY:hooks,"_PP_GENERIC_STATE":{},
           "_pp_order_batch_capacity":lambda model,o:40,
           "_pp_batch_equipment_fits":lambda order,e:True}
native_legacy=jc.export_joint_resume_state(resume_plan,resume_model,"duration",[],ga=resume_ga)
assert native_legacy["version"]==1
state=m.pi_exact_resume(resume_plan,resume_model,"duration",[],resume_ga,jc.export_joint_resume_state)
assert state["version"]==2
expected_genome={"version":1,"order_sequence":["B","A"],
                 "partitions":[{"order_id":"B","sizes":[40,22.5]},{"order_id":"A","sizes":[40,40,1.25]}]}
assert state["batch_genome"]==resume_plan["batch_genome"]==expected_genome
assert state["model_hash"]==native_legacy["model_hash"] and state["pin_hash"]==native_legacy["pin_hash"]
assert jc.load_joint_resume_plan(resume_plan,resume_model,"duration",[],resume_ga)==["B","A"]
assert loaded==[expected_genome]
hooks["export_incumbent"]=lambda p:expected_genome
assert m.pi_exact_resume(resume_plan,resume_model,"duration",[],resume_ga,jc.export_joint_resume_state)==state
wrong=copy.deepcopy(expected_genome);wrong["partitions"][0]["sizes"]=[30,32.5]
hooks["export_incumbent"]=lambda p:wrong
try:m.pi_exact_resume(resume_plan,resume_model,"duration",[],resume_ga,jc.export_joint_resume_state)
except ValueError as ex:assert str(ex)=="integrity_resume_genome_mismatch"
else:raise AssertionError("Mismatching cached genome was accepted")
hooks["export_incumbent"]=lambda p:None
for bad in (dict(resume_plan,batches=resume_plan["batches"][:-1]),
            dict(resume_plan,batches=[dict(x,quantity=41) if x["order"]=="A" and x["batch"]==1 else x for x in resume_plan["batches"]]),
            dict(resume_plan,integrity_version="unverified")):
    try:m.pi_exact_resume(bad,resume_model,"duration",[],resume_ga,jc.export_joint_resume_state)
    except ValueError:pass
    else:raise AssertionError("Invalid checkpoint was accepted")
# Verify that both actual worker branches invoke the tested helper.
for fn in (preview,run):
    calls=[n for n in ast.walk(fn) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=="pi_exact_resume"]
    assert len(calls)==1,(fn.name,len(calls))
assert "initial.setdefault('order_sequence',list(map(str,hint)))" in adapter_src
print("RESOURCE_INTEGRITY_INITIAL_AND_FINAL_EXACT_RESUME_PASS",flush=True)


# Verify error details are safe, meaningful, and preserve the actual
# independent constraint that caused rejection of the candidate population.
rejected={}
try:
    try:raise ValueError("integrity_material_rate_mismatch")
    except ValueError as ex:raise m.InfeasibleCandidate("joint_native_contract") from ex
except m.InfeasibleCandidate as ex:
    m.pi_record_rejection(rejected,ex)
m.pi_record_rejection(rejected,ValueError("integrity_material_rate_mismatch"))
m.pi_record_rejection(rejected,ValueError("integrity_wrong_setup_duration"))
try:m.pi_no_feasible(rejected)
except m.JointContractError as ex:
    assert m.pi_failure_code(ex)=="integrity_no_feasible_integrity_material_rate_mismatch"
else:raise AssertionError("Rejected population was accepted")
assert m.pi_failure_code(RuntimeError("private arbitrary exception details"))=="integrity_native_runtime_error"
assert m.pi_failure_code(ValueError("integrity_bad_value: 123"))=="integrity_native_runtime_error"
assert "PP_INTEGRITY_REJECTION_DIAGNOSTICS_V4" in adapter_src
print("RESOURCE_INTEGRITY_REJECTION_DIAGNOSTICS_PASS",flush=True)
