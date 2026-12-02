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
s=once(s,"    ga['CURRENT_MODEL']=normalized\n    ga['install_model'](normalized)","""    if ga['_pp_generic_declared'](normalized):
        try:
            _pp_batch_precision_validate_inputs(normalized,pins)
        except ValueError as ex:
            raise FullGAError(str(ex)) from ex
        precision_pins=copy.deepcopy(pins)
        def precision_sizes(qty,cap,sizes,order,model,locked_operations=None,oid=None):
            return _pp_batch_precision_sizes_v1(qty,cap,sizes,order,model,locked_operations,oid,precision_pins)
        ga['_pp_batch_precision_sizes_v1']=precision_sizes
    ga['CURRENT_MODEL']=normalized
    ga['install_model'](normalized)""")
s+="\n\n"+helper+"\n"
ast.parse(s)
Path(sys.argv[2]).write_text(s,encoding="utf-8")
print("BATCH_PRECISION_ADAPTER_PATCH_PASS",flush=True)
