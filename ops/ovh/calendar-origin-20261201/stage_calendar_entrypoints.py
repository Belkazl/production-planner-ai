"""Install the same calendar and setup decoder at the common GA entrypoint.

Keep the existing independent validators, locks and the native setup rule
matching. This eliminates the conditional dependency on the multi-batch
pause installer and aligns calendars before any allocator scratch copies.
"""
import ast
import sys
from pathlib import Path


def stage(source):
    if "_packing_helper['install_native_operation_segments'] = _install_native_pauses_and_setups" not in source:
        raise ValueError("native_setup_calendar_release_required")
    if "<common-calendar-entrypoints>" in source:
        raise ValueError("common_calendar_entrypoints_already_installed")
    tree=ast.parse(source)
    sites=[]
    for parent in ast.walk(tree):
        for field,items in ast.iter_fields(parent):
            if not isinstance(items,list):
                continue
            for node in items:
                if isinstance(node,ast.Expr) and isinstance(node.value,ast.Call):
                    f=node.value.func
                    if (isinstance(f,ast.Subscript) and isinstance(f.value,ast.Name)
                        and f.value.id=="ga" and isinstance(f.slice,ast.Constant)
                        and f.slice.value=="install_model"
                        and len(node.value.args)==1 and isinstance(node.value.args[0],ast.Name)
                        and node.value.args[0].id=="normalized"):
                        sites.append(node)
    if len(sites)!=1:
        raise ValueError("common_calendar_install_model_contract")
    node=sites[0]
    lines=source.splitlines(keepends=True)
    line=lines[node.lineno-1]
    prefix=line[:len(line)-len(line.lstrip())]
    added=[
        "# <common-calendar-entrypoints>",
        "if not pins:",
        "    _pause_tools['install_primary_calendar'](ga,pins)",
        "    if normalized.get('setup_rules'):",
        "        _pause_tools['install_native_setup_calendar'](ga,SOURCE,pins)",
    ]
    lines[node.lineno-1:node.lineno-1]=[prefix+s+"\n" for s in added]
    result="".join(lines)
    compile(result,"full_runtime_adapter.py","exec")
    return result


if __name__=="__main__":
    if len(sys.argv)!=3:
        raise SystemExit("usage: stage_calendar_entrypoints.py ORIGINAL CANDIDATE")
    original,candidate=map(Path,sys.argv[1:])
    candidate.write_text(stage(original.read_text()))
    print("COMMON_CALENDAR_ENTRYPOINTS_STAGED")
