"""Build the exact unified-calendar worker candidate; no deployment here."""
import ast
import re
import sys
from pathlib import Path


def patch_adapter(source,calendar_source):
    tree=ast.parse(source)
    checkpoints=[node for node in tree.body if isinstance(node,ast.FunctionDef)
                 and node.name=='_pp_shift_safe_checkpoint']
    if len(checkpoints)!=1 or len(checkpoints[0].args.args)<3:
        raise ValueError('unified_checkpoint_contract_mismatch')
    node=checkpoints[0]
    model_arg=node.args.args[1].arg
    lines=source.splitlines(keepends=True)
    lo,hi=node.lineno-1,node.end_lineno
    checkpoint=''.join(lines[lo:hi])
    before="""            if row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
"""
    after=f"""            calendar_move=_packing_helper['retime_operation_calendar'](row,retimed['ctx'],at,{model_arg})
            if calendar_move=='impossible':
                return None
            if calendar_move!='native':
                if calendar_move:
                    changed+=1
                at=float(row['start_min'])
                duration=float(row['end_min'])-at
                delta=at-start
            elif row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
"""
    if checkpoint.count(before)!=1:
        raise ValueError('unified_checkpoint_anchor_mismatch')
    lines[lo:hi]=[checkpoint.replace(before,after,1)]
    source=''.join(lines)
    anchor='_packing_helper["install_native_operation_segments"](ga, None, pins, prepared=_packing_contract)'
    matches=[m for m in re.finditer(r'(?m)^([ \t]*)[^\n]*'+re.escape(anchor)+r'[^\n]*$',source)]
    if len(matches)!=1:
        raise ValueError('unified_native_allocator_anchor_mismatch')
    m=matches[0]
    # The source anchor is a complete original call statement, or a single-line
    # condition. Its containing lexical block already owns ga and pins.
    source=source[:m.start()]+m.group(1)+"_pause_tools['install_primary_calendar'](ga,pins)\n"+source[m.start():]
    if "_pause_tools={'__name__':'operation_pause_native'}" not in source:
        raise ValueError('unified_pause_module_missing')
    if '<unified-operation-calendar>' in source:
        raise ValueError('unified_already_installed')
    source+='\nexec(compile('+repr(calendar_source)+", '<unified-operation-calendar>', 'exec'), _pause_tools)\n"
    source+="_packing_helper['retime_operation_calendar'] = _pause_tools['retime_operation_calendar']\n"
    compile(source,'full_runtime_adapter.py','exec')
    return source


if __name__=='__main__':
    if len(sys.argv)!=4:
        raise SystemExit('usage: stage_unified_calendar.py ORIGINAL CORE CANDIDATE')
    original,core,candidate=map(Path,sys.argv[1:])
    candidate.write_text(patch_adapter(original.read_text(),core.read_text()))
    print('UNIFIED_OPERATION_CALENDAR_CANDIDATE_STAGED')
