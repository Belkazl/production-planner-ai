import unittest
from copy import deepcopy
from checkpoint_pause_repair import retime_plain_checkpoint_row, patch_checkpoint_source
from operation_pause_native import verified_staff_work_intervals, _validate_work_intervals


def fixture():
    op={"id":"OP_PACK","name":"Packaging","sequence":7,"duration_min":30}
    model={"orders":[{"id":"QA-1","quantity":200,"technical_process_id":"P"}],
           "technical_processes":[{"id":"P","operations":[op]}],
           "equipment":[{"id":"PACK","kind":"packaging"}]}
    ctx={"model":model,"equipment":model["equipment"],
         "emp_windows":{"E_PACK":[(0,240),(300,540),(1440,1680)]},
         "emp_busy":{},"eq_busy":{},"consumptions":{}}
    row={"order":"QA-1","batch_id":"QA-1-1","batch":1,"batch_quantity":200,
         "quantity":200,"technical_process_id":"P","operation_id":"OP_PACK",
         "sequence":7,"start_min":230,"end_min":260,"duration_min":30,
         "employee_ids":["E_PACK"],"equipment_ids":["PACK"]}
    return row,ctx


class CheckpointRepair(unittest.TestCase):
    def test_exact_rejected_row(self):
        row,ctx=fixture()
        self.assertTrue(retime_plain_checkpoint_row(row,ctx,230))
        self.assertEqual((row["start_min"],row["end_min"],row["duration_min"]),(230,320,90))
        self.assertEqual((row["work_duration_min"],row["pause_duration_min"]),(30,60))
        self.assertEqual(verified_staff_work_intervals(row),[(230,240),(300,320)])
        self.assertEqual(_validate_work_intervals([row],ctx["model"],ctx),[])
        self.assertEqual((row["quantity"],row["batch_quantity"],row["batch_id"]),(200,200,"QA-1-1"))
        self.assertNotIn("segment_index",row)

    def test_existing_readiness_preserved(self):
        row,ctx=fixture()
        self.assertTrue(retime_plain_checkpoint_row(row,ctx,235))
        self.assertEqual(verified_staff_work_intervals(row),[(235,240),(300,325)])

    def test_all_staff_and_machine_calendars(self):
        row,ctx=fixture()
        row["employee_ids"].append("E2")
        ctx["emp_windows"]["E2"]=[(0,238),(305,540)]
        ctx["eq_windows"]={"PACK":[(0,239),(310,540)]}
        self.assertTrue(retime_plain_checkpoint_row(row,ctx,230))
        self.assertEqual(verified_staff_work_intervals(row),[(230,238),(310,332)])
        self.assertEqual(_validate_work_intervals([row],ctx["model"],ctx),[])

    def test_disallowed_pause_preserves_native_path(self):
        row,ctx=fixture()
        ctx["model"]["technical_processes"][0]["operations"][0]["allow_interrupt"]=False
        before=deepcopy(row)
        self.assertIsNone(retime_plain_checkpoint_row(row,ctx,230))
        self.assertEqual(row,before)

    def test_setup_lock_and_material_rows_preserve_native_path(self):
        for flag,value in (("is_setup",True),("manual_locked",True),
                           ("materials",[["M",2,True]]),("segment_index",0)):
            with self.subTest(flag=flag):
                row,ctx=fixture()
                row[flag]=value
                before=deepcopy(row)
                self.assertIsNone(retime_plain_checkpoint_row(row,ctx,230))
                self.assertEqual(row,before)

    def test_no_pause_needed_preserves_native_path(self):
        row,ctx=fixture()
        before=deepcopy(row)
        self.assertIsNone(retime_plain_checkpoint_row(row,ctx,300))
        self.assertEqual(row,before)

    def test_no_sufficient_capacity_preserves_native_path(self):
        row,ctx=fixture()
        ctx["emp_windows"]["E_PACK"]=[(0,240),(300,310)]
        before=deepcopy(row)
        self.assertIsNone(retime_plain_checkpoint_row(row,ctx,230))
        self.assertEqual(row,before)

    def test_preserve_phase_times(self):
        row,ctx=fixture()
        row.update(process_start_min=230,process_end_min=260,finish_min=260)
        self.assertTrue(retime_plain_checkpoint_row(row,ctx,230))
        self.assertEqual((row["process_start_min"],row["process_end_min"],row["finish_min"]),(230,320,320))

    def test_patch_anchor_and_reject_source_drift(self):
        source="""def checkpoint(rows, retimed, at):
    changed=0
    for row in rows:
        if True:
            if row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
                if moved is None:
                    return None
                if moved:
                    changed+=1
            else:
                changed+=10
    return changed
"""
        updated=patch_checkpoint_source(source)
        ns={"_packing_helper":{"retime_plain_checkpoint_row":retime_plain_checkpoint_row}}
        exec(updated,ns)
        row,ctx=fixture()
        self.assertEqual(ns["checkpoint"]([row],{"ctx":ctx},230),1)
        self.assertEqual(row["end_min"],320)
        with self.assertRaises(ValueError):
            patch_checkpoint_source("def checkpoint(): pass")
