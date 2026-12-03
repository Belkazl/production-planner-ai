"""Regression reproduces the exact three observed plans and native best assignment."""
import ast, copy, importlib.util, sys, types
from pathlib import Path
from selection import _pp_joint_secondary_prefers as prefer

baseline = {"duration_minutes":13340, "batch_count":124,
            "operator_wait_minutes":736278, "machine_idle_minutes":154812}
first = dict(baseline, operator_wait_minutes=735766.15, machine_idle_minutes=154635.15)
second = dict(baseline, operator_wait_minutes=736248.79, machine_idle_minutes=154707.79)
def score(plan): return (plan["duration_minutes"],)
def no_deadline(plan): return (0,)
def better(a,b): return prefer("duration",score(a),a,score(b),b,no_deadline)

assert better(first,baseline) and better(second,baseline)
assert better(first,second) and not better(second,first)
assert not better(baseline,first) and not better(first,first)
assert not better(dict(first,operator_wait_minutes=736300),baseline)
assert better(dict(baseline,duration_minutes=13339,operator_wait_minutes=900000),baseline)
assert not better(dict(first,duration_minutes=13341),baseline)
assert not better(dict(first,operator_wait_minutes=None),baseline)
assert prefer("wait",(50,),dict(first,operator_wait_minutes=50),(51,),dict(first,operator_wait_minutes=51),no_deadline)
assert prefer("cycles",(124,),first,(124,),baseline,no_deadline)
assert not prefer("balanced",(13340,),first,(13340,),baseline,no_deadline)
# Deadline priority is the existing native score, not a new soft tie-break.
late = dict(first,late=1)
on_time = dict(baseline,late=0)
assert not prefer("duration",(1,13340),late,(0,13340),on_time,lambda p:(p["late"],))
assert prefer("duration",(0,13340),on_time,(1,13340),late,lambda p:(p["late"],))

if len(sys.argv)>1:
    path=Path(sys.argv[1])
    package=types.ModuleType("ga_workers")
    package.__path__=[str(path.parent)]
    sys.modules["ga_workers"]=package
    spec=importlib.util.spec_from_file_location("ga_workers.joint_minibatch",path)
    module=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=module
    spec.loader.exec_module(module)
    tree=ast.parse(path.read_text(encoding="utf-8"))
    native=next(n for n in ast.walk(tree) if isinstance(n,ast.FunctionDef) and n.name=="optimize")
    nodes=[n for n in ast.walk(native) if isinstance(n,ast.If) and "_pp_joint_secondary_prefers" in ast.unparse(n.test)]
    assert len(nodes)==1
    # Execute the real production selection branch and its exact deep-copy
    # assignment, not a separate implementation of the GA comparison loop.
    node=nodes[0]
    assert ast.unparse(node.body[0])=="best = (score, genome, copy.deepcopy(sim))"
    assert ast.unparse(node.body[1])=="runtime['best_genome'] = genome"
    branch=ast.If(test=node.test,body=node.body[:2],orelse=[])
    code=compile(ast.fix_missing_locations(ast.Module(body=[branch],type_ignores=[])),"<native-selection>","exec")
    ns=dict(vars(module),copy=copy,objective="duration",normalized={"orders":[]},best=None,runtime={})
    for i,plan in enumerate((baseline,first,second,baseline)):
        sim=dict(plan,operations=[{"identity":i}])
        ns.update(score=module._score({"_pp_obj_key":lambda p,o:(p["duration_minutes"],)},sim,"duration",ns["normalized"]),genome="genome-"+str(i),sim=sim)
        exec(code,ns)
    assert ns["best"][1]=="genome-1" and ns["runtime"]["best_genome"]=="genome-1"
    assert ns["best"][2]["operations"]==[{"identity":1}]
    assert ns["best"][2]["operator_wait_minutes"]==first["operator_wait_minutes"]
    assert ns["best"][2]["machine_idle_minutes"]==first["machine_idle_minutes"]
    print("GA_WORKER_NATIVE_INCUMBENT_EXACT_PLAN_REGRESSION_PASS",flush=True)
print("GA_WORKER_SECONDARY_TIEBREAK_UNIT_PASS",flush=True)
