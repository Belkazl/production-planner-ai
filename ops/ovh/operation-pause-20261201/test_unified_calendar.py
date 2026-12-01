import unittest
from pathlib import Path
from copy import deepcopy
import runpy
from stage_unified_calendar import patch_adapter

HERE=Path(__file__).resolve().parent
engine=runpy.run_path(str(HERE/'operation_pause_native.py'))
exec(compile((HERE/'unified_calendar.py').read_text(),'<unified-operation-calendar>','exec'),engine)


def fixture():
    op={"id":"OP_PACK","name":"Packaging","sequence":7,"duration_min":30}
    model={"start":"2026-12-03T08:00:00","employees":[{"id":"E_PACK","shift":"day"}],
           "shifts":{"day":[["08:00","12:00"],["13:00","17:00"]]},
           "orders":[{"id":"QA-1","quantity":200,"technical_process_id":"P"}],
           "technical_processes":[{"id":"P","operations":[op]}],
           "equipment":[{"id":"PACK","kind":"packaging"}]}
    ctx={"equipment":model["equipment"],"emp_windows":{"E_PACK":[(0,240),(300,540),(1440,1680)]},
         "emp_busy":{},"eq_busy":{},"consumptions":{}}
    row={"order":"QA-1","batch_id":"QA-1-1","batch":1,"batch_quantity":200,"quantity":200,
         "technical_process_id":"P","operation_id":"OP_PACK","sequence":7,"start_min":230,
         "end_min":260,"duration_min":30,"employee_ids":["E_PACK"],"equipment_ids":["PACK"]}
    return model,ctx,row


class UnifiedCalendar(unittest.TestCase):
    def test_calendar_is_initialized_once(self):
        model,ctx,row=fixture()
        ctx["emp_windows"]={"E_PACK":[(480,720),(780,1020)]}
        engine["normalize_context_calendar"](ctx,model)
        self.assertEqual(ctx["emp_windows"]["E_PACK"],[(0,240),(300,540)])
        first=deepcopy(ctx)
        engine["normalize_context_calendar"](ctx,model)
        self.assertEqual(ctx,first)

    def test_weekly_converter_is_authoritative(self):
        model,ctx,row=fixture()
        model['shift_calendars']={'day':{}}
        ctx["emp_windows"]={"E_PACK":[(480,720),(780,1020)]}
        def converter(active,origin,raw,corrected):
            self.assertEqual(raw["E_PACK"],[(480,720),(780,1020)])
            self.assertEqual(corrected["E_PACK"],[(0,240),(300,540)])
            return {"E_PACK":[(0,120),(180,540)]}
        engine["normalize_context_calendar"](ctx,model,converter)
        self.assertEqual(ctx["emp_windows"]["E_PACK"],[(0,120),(180,540)])

    def test_primary_and_checkpoint_use_same_lunch_intervals(self):
        model,ctx,row=fixture()
        spans=next(engine["_work_span_candidates"](ctx,["E_PACK"],["PACK"],230,540,30,300))
        self.assertEqual(spans,[(230,240),(300,320)])
        self.assertIs(engine["retime_operation_calendar"](row,ctx,230,model),True)
        self.assertEqual(engine["verified_staff_work_intervals"](row),spans)
        self.assertEqual((row["start_min"],row["end_min"],row["work_duration_min"],row["pause_duration_min"]),(230,320,30,60))
        self.assertEqual((row["quantity"],row["batch_quantity"],row["batch_id"]),(200,200,"QA-1-1"))
        self.assertEqual(engine["_validate_work_intervals"]([row],model,ctx),[])

    def test_noninterruptible_operation_uses_same_contiguous_search(self):
        model,ctx,row=fixture()
        model["technical_processes"][0]["operations"][0]["allow_interrupt"]=False
        self.assertIs(engine["retime_operation_calendar"](row,ctx,230,model),True)
        self.assertEqual((row["start_min"],row["end_min"]),(300,330))
        self.assertNotIn("work_intervals",row)

    def test_booked_resource_is_not_a_calendar_break(self):
        model,ctx,row=fixture()
        ctx["eq_busy"]["PACK"]=[(300,315)]
        slots=list(engine["operation_envelopes"](ctx,["E_PACK"],["PACK"],230,540,30,540,True))
        self.assertEqual(slots[0],[(315,345)])

    def test_shared_equipment_and_staff_calendar(self):
        model,ctx,row=fixture()
        ctx["eq_windows"]={"PACK":[(0,235),(310,540)]}
        self.assertIs(engine["retime_operation_calendar"](row,ctx,230,model),True)
        self.assertEqual(engine["verified_staff_work_intervals"](row),[(230,235),(310,335)])
        self.assertEqual(engine["_validate_work_intervals"]([row],model,ctx),[])

    def test_repeat_retiming_does_not_accumulate_pause(self):
        model,ctx,row=fixture()
        engine["retime_operation_calendar"](row,ctx,230,model)
        self.assertIs(engine["retime_operation_calendar"](row,ctx,230,model),False)
        self.assertIs(engine["retime_operation_calendar"](row,ctx,300,model),True)
        self.assertEqual((row["start_min"],row["end_min"],row["duration_min"]),(300,330,30))
        self.assertNotIn("work_intervals",row)

    def test_unavailable_horizon_rejects(self):
        model,ctx,row=fixture()
        ctx["emp_windows"]={"E_PACK":[(0,240),(300,310)]}
        before=deepcopy(row)
        self.assertEqual(engine["retime_operation_calendar"](row,ctx,230,model),"impossible")
        self.assertEqual(row,before)

    def test_locked_setup_and_unknown_rows_keep_native_path(self):
        for key,value in (("manual_locked",True),("is_setup",True),("operation_id","unknown")):
            model,ctx,row=fixture()
            row[key]=value
            before=deepcopy(row)
            self.assertEqual(engine["retime_operation_calendar"](row,ctx,230,model),"native")
            self.assertEqual(row,before)

    def test_patch_preserves_model_argument_and_source_contract(self):
        original="""def _pp_shift_safe_checkpoint(sim, normalized_model, ga):
    retimed=sim
    changed=0
    for row in sim['operations']:
        at=start=row['start_min']
        if True:
            if row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
            else:
                pass
    return retimed
def install(ga,pins):
    _packing_helper["install_native_operation_segments"](ga, None, pins, prepared=_packing_contract)
_pause_tools={'__name__':'operation_pause_native'}
"""
        patched=patch_adapter(original,(HERE/'unified_calendar.py').read_text())
        self.assertIn("retime_operation_calendar'](row,retimed['ctx'],at,normalized_model)",patched)
        self.assertIn("install_primary_calendar'](ga,pins)",patched)
        compile(patched,'candidate.py','exec')
        with self.assertRaises(ValueError):
            patch_adapter(original.replace("if row.get('work_intervals') is not None:","if False:"),"")
