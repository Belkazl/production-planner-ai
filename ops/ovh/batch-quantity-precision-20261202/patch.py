from pathlib import Path
import ast,sys

if len(sys.argv)!=3:
    raise SystemExit("usage: patch.py current_adapter.py new_adapter.py")
old=Path(sys.argv[1]).read_text(encoding="utf-8")
helper=Path(__file__).with_name("precision.py").read_text(encoding="utf-8")
assert "PP_BATCH_QUANTITY_PRECISION_V1" not in old,"already installed"
def once(s,a,b):
    if s.count(a)!=1:
        raise RuntimeError("batch_precision_adapter_anchor_drift: "+a)
    return s.replace(a,b,1)
# Verify the active private source contract during the normal worker startup,
# after the existing compiler has verified its original source/hash.
s=once(old,"    build()\n    return True","    build()\n    _pp_batch_precision_install_ast(ast.parse(SOURCE.read_bytes(),filename='<batch-precision-startup-guard>'))\n    return True")
s=once(s,"    tree.body=filtered\n    ast.fix_missing_locations(tree)","    tree.body=filtered\n    _pp_batch_precision_install_ast(tree)\n    ast.fix_missing_locations(tree)")
s=once(s,"    exec(compile(tree,'<liftorbit-account-ga>','exec'),ns)","    ns['_pp_batch_precision_sizes_v1']=_pp_batch_precision_sizes_v1\n    exec(compile(tree,'<liftorbit-account-ga>','exec'),ns)")
# Preserve manual locks even when the constraints adapter supplies them via a
# separate wrapper rather than directly as locked_operations.
# Find the native run model-ready gate structurally, rather than relying
# on adjacent assignments in an older adapter revision.
tree=ast.parse(s)
runs=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="run"]
assert len(runs)==1,"batch_precision_adapter_run_contract_changed"
run=runs[0]
def names(node):
    return {n.id for n in ast.walk(node) if isinstance(n,ast.Name)}
def subscripts(node,key):
    return [n for n in ast.walk(node) if isinstance(n,ast.Subscript) and isinstance(n.value,ast.Name) and n.value.id=="ga" and isinstance(n.slice,ast.Constant) and n.slice.value==key]
ready=[n for n in run.body if isinstance(n,ast.If) and subscripts(n.test,"model_ready") and "normalized" in names(n.test) and any(isinstance(x,ast.Raise) for x in ast.walk(n))]
if len(ready)!=1:
    print("BATCH_PRECISION_ADAPTER_RUN_STRUCTURE",[(type(n).__name__,n.lineno,sorted(names(n)&{"ga","normalized","original","pins"}),bool(subscripts(n,"canonicalize_model")),bool(subscripts(n,"model_ready")),bool(subscripts(n,"install_model"))) for n in run.body],flush=True)
    raise RuntimeError("batch_precision_adapter_model_ready_gate_changed")
anchor=ready[0]
assert any(isinstance(n,ast.Assign) and "normalized" in {x.id for x in n.targets if isinstance(x,ast.Name)} for n in run.body if n.lineno<anchor.lineno),"batch_precision_adapter_normalized_not_initialized"
assert any(isinstance(n,ast.Assign) and "pins" in {x.id for x in n.targets if isinstance(x,ast.Name)} for n in run.body if n.lineno<anchor.lineno),"batch_precision_adapter_pins_not_initialized"
block="""    if ga['_pp_generic_declared'](normalized):
        try:
            _pp_batch_precision_validate_inputs(normalized,pins)
        except ValueError as ex:
            raise FullGAError(str(ex)) from ex
        precision_pins=copy.deepcopy(pins)
        def precision_sizes(qty,cap,sizes,order,model,locked_operations=None,oid=None):
            return _pp_batch_precision_sizes_v1(qty,cap,sizes,order,model,locked_operations,oid,precision_pins)
        ga['_pp_batch_precision_sizes_v1']=precision_sizes
"""
lines=s.splitlines(keepends=True)
lines.insert(anchor.end_lineno,block)
s="".join(lines)
s+="\n\n"+helper+"\n"
ast.parse(s)
Path(sys.argv[2]).write_text(s,encoding="utf-8")
print("BATCH_PRECISION_ADAPTER_PATCH_PASS",flush=True)
