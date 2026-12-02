"""Install the integer-lattice generator on the verified V1 native module."""
from pathlib import Path
import ast,sys
if len(sys.argv)!=3:
    raise SystemExit("usage: patch_lattice.py precision_module.py output.py")
source=Path(sys.argv[1]).read_text(encoding="utf-8")
assert "PP_BATCH_QUANTITY_PRECISION_V1" in source,"native V1 precision prerequisites missing"
assert "PP_BATCH_QUANTITY_LATTICE_V2" not in source,"integer lattice already installed"
tree=ast.parse(source)
required={"_greedy","_diversity_seed","mutate","_shift_partition","_bqp_default_sizes",
          "_bqp_genome_sizes","_model_specs","validate_genome","_bqp_install_selected_sizes_before_count"}
defs={n.name for n in tree.body if isinstance(n,ast.FunctionDef)}
assert required<=defs,("native generator contract drift",sorted(required-defs))
lines=source.splitlines(keepends=True)
offsets=[0]
for line in lines:offsets.append(offsets[-1]+len(line))
def offset(line,col):
    return offsets[line-1]+len(lines[line-1].encode("utf-8")[:col].decode("utf-8"))
def unique(values,label):
    values=list(values)
    if len(values)!=1:raise RuntimeError("batch_lattice_contract_drift:"+label+":"+str(len(values)))
    return values[0]
install=unique((n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="install_joint_minibatch_search"),"install")
choose=unique((n for n in install.body if isinstance(n,ast.FunctionDef) and n.name=="choose_sizes"),"choose")
default_call=unique((n for n in ast.walk(choose) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name)
    and n.func.id=="_bqp_default_sizes" and len(n.args)==4 and not n.keywords),"default")
incumbent=unique((n for n in install.body if isinstance(n,ast.FunctionDef) and n.name=="load_incumbent"),"incumbent")
load_call=unique((n for n in ast.walk(incumbent) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name)
    and n.func.id=="validate_genome" and len(n.args)==2 and isinstance(n.args[0],ast.Name)
    and n.args[0].id=="value" and isinstance(n.args[1],ast.Name) and n.args[1].id=="specs"),"legacy import")
changes=[
    (offset(default_call.lineno,default_call.col_offset),offset(default_call.end_lineno,default_call.end_col_offset),
      "_bqp_default_sizes(ga, normalized, order, defaults, pins)"),
    (offset(load_call.args[0].lineno,load_call.args[0].col_offset),offset(load_call.args[0].end_lineno,load_call.args[0].end_col_offset),
      "_bqp_import_legacy_genome(value, specs, pins)")
]
for a,b,v in sorted(changes,reverse=True):source=source[:a]+v+source[b:]
source+="\n"+Path(__file__).with_name("lattice.py").read_text(encoding="utf-8")+"\n"
ast.parse(source)
Path(sys.argv[2]).write_text(source,encoding="utf-8")
print("BATCH_QUANTITY_INTEGER_LATTICE_PATCH_PASS",flush=True)
