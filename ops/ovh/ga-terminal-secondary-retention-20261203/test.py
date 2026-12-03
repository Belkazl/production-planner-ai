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
    result=dict(base,operations=[{"identity":"old"}],optimization_run=8),best_checkpoint=checkpoint)
exec(code,ns)
assert ns["result"]["operations"]==checkpoint["operations"]
assert ns["result"]["resume_state"]==checkpoint["resume_state"]
assert ns["result"]["optimization_run"]==8
assert ns["result"]["operator_wait_minutes"]==735483
print("GA_ACTUAL_WORKER_AND_TERMINAL_CHECKPOINT_REGRESSION_PASS",flush=True)
