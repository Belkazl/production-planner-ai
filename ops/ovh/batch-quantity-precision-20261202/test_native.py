"""Exercise the actual patched OVH joint module in isolation before rollout."""
from pathlib import Path
import ast,copy,importlib.util,random,sys,types
from decimal import Decimal
D=Decimal
path=Path(sys.argv[1])
# Use the private native source copied to the temporary runner, not a mock GA.
# The module contains no credentials or account data; no production job runs.
package=types.ModuleType("ga_workers")
package.__path__=[str(path.parent)]
sys.modules["ga_workers"]=package
spec=importlib.util.spec_from_file_location("ga_workers.joint_minibatch",path)
m=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=m
spec.loader.exec_module(m)

def checked(sizes,qty,cap,scale):
    values=[D(str(v)) for v in sizes]
    assert values and sum(values)==D(str(qty)),(sizes,qty)
    assert all(v>0 and v<=D(str(cap)) and (v*scale)%1==0 for v in values),(sizes,cap,scale)

def native_case(qty,cap,unit,scale):
    order={"id":"QA","quantity":qty,"area":qty,"unit":unit}
    model={"orders":[order],"equipment":[{"id":"E1","capacity":cap,"capacity_unit":unit}]}
    ga={"_pp_order_batch_capacity":lambda model,order:cap,
        "_pp_batch_order_unit":lambda order:unit,
        "_pp_batch_equipment_fits":lambda order,machine:True}
    raw=[];remaining=qty
    while remaining>1e-9:
        q=min(remaining,cap);raw.append(q);remaining-=q
    # Invoke the actual nested default-selection code, not a parallel copy.
    tree=ast.parse(path.read_text())
    install=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="install_joint_minibatch_search")
    choose=next(n for n in install.body if isinstance(n,ast.FunctionDef) and n.name=="choose_sizes")
    runtime={"active":None,"pending_seed":None,"defaults":{}}
    ns=dict(vars(m),runtime=runtime,normalized=model,ga=ga)
    exec(compile(ast.fix_missing_locations(ast.Module(body=[choose],type_ignores=[])),"<native-choose-sizes>","exec"),ns)
    choose_sizes=ns["choose_sizes"]
    default=choose_sizes(order,raw)
    checked(default,qty,cap,scale)
    assert runtime["defaults"]["QA"]==tuple(default)
    specs=m._model_specs(ga,model,runtime["defaults"])
    s=specs["QA"]
    assert s.discrete==(scale==1)
    assert D(str(s.maximum))*scale%1==0 and D(str(s.maximum))<=D(str(cap))
    assert all(D(str(v))*scale%1==0 and D(str(v))<=D(str(cap)) for v in s.capacities)
    genome=m.validate_genome(m.Genome(("QA",),(("QA",tuple(default)),)),specs)
    checked(genome.mapping()["QA"],qty,cap,scale)
    rng=random.Random(9217)
    seeds=m.seed_genomes(specs,{})
    assert seeds
    for g in seeds: checked(g.mapping()["QA"],qty,cap,scale)
    g=genome
    for i in range(120):
        g=m.mutate(g,specs,rng,{})
        checked(g.mapping()["QA"],qty,cap,scale)
        g=m.crossover(g,rng.choice(seeds),specs,rng,{})
        checked(g.mapping()["QA"],qty,cap,scale)
    # Frozen, pinned partition cannot be altered by quantization or mutation.
    frozen={"QA":genome.mapping()["QA"]}
    assert m.validate_genome(genome,specs,frozen)==genome
    assert m.mutate(genome,specs,rng,frozen)==genome
    runtime["active"]=g
    checked(choose_sizes(order,raw),qty,cap,scale)
    assert choose_sizes(order,raw)==list(g.mapping()["QA"])
    # Actual joint AST hook must apply selected sizes before calculating cnt.
    # The fixture has the same native expansion signature and count boundary.
    source='''def _pp_expand_capacity_batches(model, order_ids, locked_operations=None):
    rows=[]
    for oid in order_ids:
        src=model["orders"][0]
        qty=src["quantity"]
        cap=_pp_order_batch_capacity(model,src)
        sizes=list(model["raw"])
        cnt=len(sizes)
        for bi,bq in enumerate(sizes,1):
            rows.append({"_parent_order_id":oid,"_batch_quantity":bq,"batch_count":cnt})
    return rows
'''
    native_ga={"_pp_order_batch_capacity":lambda model,order:cap}
    exec(compile(source,"<native-expansion-fixture>","exec"),native_ga)
    runtime["active"]=None
    m._install_expansion_hook(native_ga,choose_sizes,source)
    rows=native_ga["_pp_expand_capacity_batches"](dict(model,raw=raw),["QA"])
    checked([r["_batch_quantity"] for r in rows],qty,cap,scale)
    assert all(r["batch_count"]==len(rows) for r in rows)
    print("BATCH_PRECISION_ACTUAL_GENOME_PREFLIGHT_PASS",unit,"batches",len(rows),"mutations_and_crossovers",120,flush=True)
    return rows

native_case(600.01,191.80102925370937,"m2",100)
native_case(401,191.80102925370937,"pcs",1)
rows=native_case(3.04,1.015,"m2",100)
assert len(rows)==4,rows
print("BATCH_PRECISION_ACTUAL_NATIVE_HOOKS_PASS",flush=True)
