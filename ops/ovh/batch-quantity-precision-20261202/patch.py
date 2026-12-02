"""Patch the *actual* joint genome module, not an earlier adapter copy.
All edits are narrow, AST-anchored and fail closed on contract drift."""
from pathlib import Path
import ast,sys

if len(sys.argv)!=3:
    raise SystemExit("usage: patch.py current_joint_minibatch.py new_joint_minibatch.py")
old=Path(sys.argv[1]).read_text(encoding="utf-8")
helper=Path(__file__).with_name("precision.py").read_text(encoding="utf-8")
assert "PP_BATCH_QUANTITY_PRECISION_V1" not in old,"already installed"
tree=ast.parse(old)
lines=old.splitlines(keepends=True)
offsets=[0]
for line in lines: offsets.append(offsets[-1]+len(line))
edits=[]
def offset(lineno,col):
    return offsets[lineno-1]+len(lines[lineno-1].encode("utf-8")[:col].decode("utf-8"))
def one(items,label):
    items=list(items)
    if len(items)!=1: raise RuntimeError("batch_precision_contract_drift:"+label+":"+str(len(items)))
    return items[0]
def fn(name,root=tree):
    return one((n for n in ast.walk(root) if isinstance(n,ast.FunctionDef) and n.name==name),name)
def target(n,name):
    return isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id==name
def names(n):
    return {x.id for x in ast.walk(n) if isinstance(x,ast.Name)}
def floor_call(n):
    return any(isinstance(c,ast.Call) and isinstance(c.func,ast.Attribute) and isinstance(c.func.value,ast.Name)
               and c.func.value.id=="math" and c.func.attr=="floor" for c in ast.walk(n))
def expr(n,value):
    edits.append((offset(n.lineno,n.col_offset),offset(n.end_lineno,n.end_col_offset),value))
def statement(n,value):
    start=offset(n.lineno,n.col_offset)
    indent=lines[n.lineno-1][:n.col_offset]
    if indent.strip(): raise RuntimeError("batch_precision_inline_statement")
    edits.append((start,offset(n.end_lineno,n.end_col_offset),value.replace("\n","\n"+indent)))
def before(n,value):
    indent=lines[n.lineno-1][:n.col_offset]
    if indent.strip(): raise RuntimeError("batch_precision_inline_anchor")
    edits.append((offsets[n.lineno-1],offsets[n.lineno-1],"\n".join(indent+l for l in value.splitlines())+"\n"))
def after(n,value):
    indent=lines[n.lineno-1][:n.col_offset]
    if indent.strip() or n.end_lineno>=len(lines): raise RuntimeError("batch_precision_inline_anchor")
    if lines[n.end_lineno-1][len(lines[n.end_lineno-1].encode("utf-8")[:n.end_col_offset].decode("utf-8")):].strip():
        raise RuntimeError("batch_precision_inline_tail")
    edits.append((offsets[n.end_lineno],offsets[n.end_lineno],"\n".join(indent+l for l in value.splitlines())+"\n"))

spec=fn("_model_specs")
discrete=one((n for n in ast.walk(spec) if target(n,"discrete") and "unit" in names(n.value)),"discrete-unit")
statement(discrete,"discrete = _bqp_scale(order, model, unit) == 1\nquantity = _bqp_spec_quantity(quantity, discrete)")
maximum=one((n for n in ast.walk(spec) if target(n,"maximum") and floor_call(n.value)),"maximum-floor")
statement(maximum,"maximum = min(quantity, _bqp_floor_value(maximum, discrete))\n_require(maximum > 0, 'batch_precision_capacity_below_minimum')")
machine=one((n for n in ast.walk(spec) if target(n,"value") and floor_call(n.value)),"machine-floor")
expr(machine.value,"min(maximum, _bqp_floor_value(value, discrete))")

validate=fn("validate_genome")
frozen=one((n for n in ast.walk(validate) if isinstance(n,ast.If) and {"frozen","oid"}.issubset(names(n.test))),"frozen-guard")
# Preserve all original capacity/conservation and integer checks BEFORE
# canonicalization; never accept an oversized or inconsistent raw genome.
before(frozen,"sizes = _bqp_genome_sizes(spec, sizes, oid)\n_require(1 <= len(sizes) <= MAX_PARTS, 'joint_genome_partition_size')")

install=fn("install_joint_minibatch_search")
choose=fn("choose_sizes",install)
default=one((n for n in choose.body if isinstance(n,ast.If) and isinstance(n.test,ast.Compare)
             and isinstance(n.test.left,ast.Name) and n.test.left.id=="selected"),"default-partition")
statement(default,"if selected is None:\n    sizes = _bqp_default_sizes(ga, normalized, order, defaults)\n    runtime['defaults'][oid] = tuple(sizes)\n    return sizes")
pins=one((n for n in install.body if target(n,"pins") and "pins" in names(n.value)),"pins-copy")
after(pins,"_bqp_validate_model_precision(ga, normalized, pins)")

hook=fn("_install_expansion_hook")
named=one((n for n in ast.walk(hook) if isinstance(n,ast.Assign) and isinstance(n.value,ast.Call)
           and isinstance(n.value.func,ast.Attribute) and n.value.func.attr=="NamedExpr"
           and "enumerations" in names(n.targets[0])),"native-choose-sizes-hook")
statement(named,"_bqp_install_selected_sizes_before_count(node, order_name, helper_name)")

# A sub-cent split/transfer cannot create a meaningful distinct batch.
mutation=fn("mutate")
minval=one((n for n in ast.walk(mutation) if target(n,"minimum") and "spec" in names(n.value)),"mutation-minimum")
expr(minval.value,"1 if spec.discrete else 0.01")

s=old
for a,b,v in sorted(edits,key=lambda e:(e[0],e[1]),reverse=True):
    s=s[:a]+v+s[b:]
s+="\n\n"+helper+"\n"
ast.parse(s)
Path(sys.argv[2]).write_text(s,encoding="utf-8")
print("BATCH_PRECISION_NATIVE_GENOME_PATCH_PASS",flush=True)
