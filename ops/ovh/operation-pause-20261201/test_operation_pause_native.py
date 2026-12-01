"""One logical operation, one native quantity, no product fragmentation."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from copy import deepcopy
from operation_pause_native import allocate_operation_with_pauses,install_native_operation_pauses,_validate_work_intervals,retime_paused_checkpoint_row,verified_staff_work_intervals,patch_independent_shift_verification

NATIVE = '''
def _pp_schedule_operation(ctx, order, op, earliest):
    duration=float(op["duration_min"])
    employee=op["employee"]
    machine=op["equipment"]
    times={earliest}
    for a,b in ctx["emp_windows"][employee]:
        times.add(max(a,earliest))
    for key,rid in (("emp_busy",employee),("eq_busy",machine)):
        times.update(max(earliest,b) for a,b in ctx[key].get(rid,[]))
    for t in sorted(times):
        e=t+duration
        if not any(a<=t and e<=b+1e-8 for a,b in ctx["emp_windows"][employee]):continue
        if any(t<b-1e-8 and e>a+1e-8 for key,rid in (("emp_busy",employee),("eq_busy",machine)) for a,b in ctx[key].get(rid,[])):continue
        uses=[]
        if op.get("material"):
            amount=op["material"]*order["quantity"]
            available=ctx.get("stock",1e9) if t>=ctx.get("material_ready",0) else 0
            if sum(q for _,q in ctx["consumptions"].get("M",[]))+amount>available:continue
            uses=[("M",amount,True)]
            ctx["consumptions"].setdefault("M",[]).append((t,amount))
        ctx["emp_busy"].setdefault(employee,[]).append((t,e))
        ctx["eq_busy"].setdefault(machine,[]).append((t,e))
        return round(t,6),round(e,6),[employee],[machine],uses
    raise RuntimeError("no feasible operation")

def _pp_schedule_sequence(model, order_ids):
    ctx=model["ctx"]; rows=[]; wait_total=0
    for order in model["orders"]:
        if order["id"] not in order_ids:continue
        ready=0
        for op in model["technical_processes"][0]["operations"]:
            earliest=ready
            s,e,eids,qids,muses=_pp_schedule_operation(ctx,order,op,earliest)
            wait_total+=s-earliest
            if not op.get("parallel_allowed"):ready=e
            stage_end=max(ready,e)
            rows.append({"order":order["id"],"technical_process_id":"P","operation_id":op["id"],"sequence":op["sequence"],"start_min":s,"end_min":e,"duration_min":e-s,"employee_ids":eids,"equipment_ids":qids,"materials":muses,"batch_quantity":order["quantity"],"quantity":order["quantity"]})
        ready=stage_end
    return {"operations":rows,"duration_minutes":max(r["end_min"] for r in rows),"ctx":ctx,"operator_wait_minutes":wait_total}

def _pp_validate_generic(model,res):
    errs=[]; rows=res.get("operations") or []
    expected=len(model["orders"])*len(model["technical_processes"][0]["operations"])
    if len(rows)!=expected:errs.append("operation_count")
    for field in ("equipment_ids","employee_ids"):
        ints={}
        for r in rows:
            for k in r[field]:
                ints.setdefault(k,[]).append((r["start_min"],r["end_min"]))
        for intervals in ints.values():
            intervals.sort()
            if any(a[1]>b[0]+1e-8 for a,b in zip(intervals,intervals[1:])):errs.append("resource_overlap")
    byorder={}
    for r in rows:byorder.setdefault(r["order"],[]).append(r)
    for chain in byorder.values():
        prev=0
        for seq in sorted(set(r["sequence"] for r in chain)):
            stage=[r for r in chain if r["sequence"]==seq]
            if min(r["start_min"] for r in stage)<prev-1e-8:errs.append("precedence")
            prev=max(r["end_min"] for r in stage)
    return sorted(set(errs))
'''
def fixture(first=210+1/3,work=30,windows=None,kind="packaging",mode="fixed",permission=None):
    emp=[{"id":"E1"},{"id":"E2"}]
    eq=[{"id":"SORT","kind":"sorting","timing_profile":{"timing_mode":"fixed"}},{"id":"PACK","kind":kind,"timing_profile":{"timing_mode":mode}}]
    ops=[{"id":"PREP","name":"Preparation","sequence":1,"employee":"E1","equipment":"SORT","duration_min":first},
         {"id":"OP_PACK","name":"Packaging","sequence":2,"employee":"E2","equipment":"PACK","duration_min":work}]
    if permission is not None:ops[-1]["allow_interrupt"]=permission
    order={"id":"A","quantity":200,"area":200,"unit":"m2","technical_process_id":"P"}
    model={"orders":[order],"technical_processes":[{"id":"P","operations":ops}],"equipment":eq,"quantity_unit":"m2"}
    model["ctx"]={"employees":emp,"equipment":eq,"emp_windows":{"E1":[(0,240),(300,540)],"E2":windows or [(0,240),(300,540)]},"emp_busy":{},"eq_busy":{},"consumptions":{},"model":{"quantity_unit":"m2"}}
    return model

class PauseTests(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path=Path(self.temp.name)/"core.py"
        self.path.write_text(NATIVE)
        self.ga={}
        exec(compile(NATIVE,str(self.path),"exec"),self.ga)

    def solve(self,model):
        self.assertTrue(install_native_operation_pauses(self.ga,self.path))
        res=self.ga["_pp_schedule_sequence"](model,["A"])
        self.assertEqual(self.ga["_pp_validate_generic"](model,res),[])
        return res

    def assert_fractional(self,res):
        self.assertEqual(len(res["operations"]),2)
        row=res["operations"][1]
        self.assertAlmostEqual(row["start_min"],210+1/3,places=5)
        self.assertAlmostEqual(row["end_min"],300+1/3,places=5)
        self.assertAlmostEqual(row["duration_min"],90)
        self.assertEqual(row["quantity"],200)
        self.assertEqual(row["batch_quantity"],200)
        self.assertNotIn("segment_index",row)
        self.assertNotIn("operation_quantity",row)
        self.assertAlmostEqual(row["work_duration_min"],30)
        self.assertAlmostEqual(row["pause_duration_min"],60)
        self.assertAlmostEqual(row["work_intervals"][0]["end_min"],240)
        self.assertAlmostEqual(row["work_intervals"][1]["start_min"],300)
        self.assertEqual(res["ctx"]["eq_busy"]["PACK"],[(row["start_min"],row["end_min"])])

    def test_fractional_fixed_work(self):
        model=fixture()
        self.assert_fractional(self.solve(model))

    def test_fractional_rate_work(self):
        model=fixture(mode="rate")
        self.assert_fractional(self.solve(model))

    def test_material_consumed_once_for_full_batch(self):
        model=fixture()
        model["technical_processes"][0]["operations"][1]["material"]=0.5
        result=self.solve(model)
        self.assert_fractional(result)
        self.assertEqual(len(model["ctx"]["consumptions"]["M"]),1)
        self.assertEqual(model["ctx"]["consumptions"]["M"][0][1],100)

    def test_material_not_available_before_lunch(self):
        model=fixture()
        model["technical_processes"][0]["operations"][1]["material"]=0.5
        model["ctx"]["material_ready"]=300
        result=self.solve(model)
        self.assertEqual(result["operations"][-1]["start_min"],300)
        self.assertNotIn("work_intervals",result["operations"][-1])

    def test_legacy_no_product_split_does_not_forbid_pauses(self):
        model=fixture()
        model["technical_processes"][0]["operations"][1]["allow_split"]=False
        self.assert_fractional(self.solve(model))

    def test_explicit_no_pause(self):
        model=fixture(permission=False)
        row=self.solve(model)["operations"][-1]
        self.assertEqual((row["start_min"],row["end_min"]),(300,330))
        self.assertNotIn("work_intervals",row)

    def test_indivisible_firing(self):
        model=fixture(kind="firing")
        model["technical_processes"][0]["operations"][1].update(id="OP_FIRE",name="Firing")
        row=self.solve(model)["operations"][-1]
        self.assertEqual((row["start_min"],row["end_min"]),(300,330))
        self.assertNotIn("work_intervals",row)

    def test_explicit_permission_generic_operation(self):
        model=fixture(kind="finishing",permission=True)
        model["technical_processes"][0]["operations"][1].update(id="OP_FINISH",name="Finishing")
        self.assert_fractional(self.solve(model))

    def test_downstream_waits_for_complete_operation(self):
        model=fixture()
        model["technical_processes"][0]["operations"].append({"id":"SHIP","name":"Shipping","sequence":3,"employee":"E1","equipment":"SORT","duration_min":5})
        result=self.solve(model)
        self.assertEqual(len(result["operations"]),3)
        self.assertAlmostEqual(result["operations"][-1]["start_min"],300+1/3,places=5)

    def test_multiple_breaks_and_no_contiguous_slot(self):
        model=fixture(first=10,work=50,windows=[(0,20),(30,45),(55,70),(1000,1020)])
        r=self.solve(model)["operations"][-1]
        self.assertEqual(len(r["work_intervals"]),4)
        self.assertEqual(r["start_min"],10)
        self.assertEqual(r["end_min"],1010)
        self.assertEqual(r["duration_min"],1000)
        self.assertEqual(r["work_duration_min"],50)
        self.assertEqual(r["pause_duration_min"],950)
        self.assertEqual(r["quantity"],200)

    def test_actual_equipment_downtime(self):
        model=fixture(first=180,work=80)
        model["ctx"]["eq_windows"]={"PACK":[(0,200),(210,240),(300,540)]}
        r=self.solve(model)["operations"][-1]
        self.assertEqual(r["start_min"],180)
        self.assertEqual(r["end_min"],330)
        self.assertEqual(r["work_duration_min"],80)
        self.assertEqual(r["pause_duration_min"],70)

    def test_cannot_pause_across_booked_resource(self):
        model=fixture()
        model["ctx"]["eq_busy"]["PACK"]=[(260,270)]
        r=self.solve(model)["operations"][-1]
        self.assertEqual(r["start_min"],300)
        self.assertNotIn("work_intervals",r)

    def test_matching_setup_rules_do_not_require_new_setup(self):
        model=fixture()
        model["orders"][0]["parameters"]={"format":"A"}
        model["ctx"]["model"]["orders"]=model["orders"]
        model["ctx"]["model"]["setup_rules"]=[{"equipment_ref":"PACK","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":20}]
        self.assert_fractional(self.solve(model))

    def test_required_setup_not_moved_or_erased(self):
        model=fixture()
        ctx=model["ctx"]
        ctx["eq_busy"]["PACK"]=[(0,200)]
        model["orders"][0]["parameters"]={"format":"A"}
        ctx["model"]["orders"]=model["orders"]+[{"id":"B","parameters":{"format":"B"}}]
        ctx["model"]["setup_rules"]=[{"equipment_ref":"PACK","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":20}]
        history=[{"order":"B","equipment_ids":["PACK"],"start_min":0,"end_min":200}]
        a=allocate_operation_with_pauses(self.ga["_pp_schedule_operation"],ctx,model["orders"][0],model["technical_processes"][0]["operations"][1],210+1/3,history)
        self.assertEqual(a[:2],(300,330))
        self.assertIsNone(a[-1])

    def test_checkpoint_retains_correct_fractional_pause(self):
        model=fixture()
        res=self.solve(model)
        row=deepcopy(res["operations"][-1])
        before=deepcopy(row)
        self.assertFalse(retime_paused_checkpoint_row(row,res["ctx"],row["start_min"]))
        self.assertEqual(row,before)

    def test_checkpoint_recomputes_pause_when_predecessor_moves(self):
        model=fixture()
        res=self.solve(model)
        row=deepcopy(res["operations"][-1])
        self.assertTrue(retime_paused_checkpoint_row(row,res["ctx"],220))
        self.assertEqual((row["start_min"],row["end_min"],row["duration_min"]),(220,310,90))
        self.assertEqual(row["work_duration_min"],30)
        self.assertEqual(row["pause_duration_min"],60)
        self.assertEqual(row["work_intervals"],[{"start_min":220,"end_min":240},{"start_min":300,"end_min":310}])
        self.assertEqual(row["quantity"],200)

    def test_checkpoint_later_contiguous_window_removes_pause_only(self):
        model=fixture()
        res=self.solve(model)
        row=deepcopy(res["operations"][-1])
        self.assertTrue(retime_paused_checkpoint_row(row,res["ctx"],300))
        self.assertEqual((row["start_min"],row["end_min"],row["duration_min"]),(300,330,30))
        self.assertNotIn("work_intervals",row)
        self.assertEqual(row["quantity"],200)

    def test_checkpoint_rejects_insufficient_horizon(self):
        model=fixture()
        res=self.solve(model)
        row=deepcopy(res["operations"][-1])
        self.assertIsNone(retime_paused_checkpoint_row(row,res["ctx"],520))

    def test_independent_shift_check_uses_work_not_envelope(self):
        model=fixture()
        res=self.solve(model)
        row=res["operations"][-1]
        intervals=verified_staff_work_intervals(row)
        windows=model["ctx"]["emp_windows"]["E2"]
        self.assertFalse(any(row["start_min"]>=a and row["end_min"]<=b for a,b in windows))
        self.assertTrue(all(any(s>=a-1e-6 and e<=b+1e-6 for a,b in windows) for s,e in intervals))
        self.assertEqual(len(intervals),2)
        self.assertAlmostEqual(sum(e-s for s,e in intervals),30)
        for key in ("work_duration_min","pause_duration_min","calendar_duration_min","duration_min"):
            bad=deepcopy(row);bad[key]+=1
            with self.assertRaises(ValueError):verified_staff_work_intervals(bad)
        bad=deepcopy(row);bad["is_setup"]=True
        with self.assertRaises(ValueError):verified_staff_work_intervals(bad)
        bad=deepcopy(row);bad["work_intervals"][1]["start_min"]-=1
        with self.assertRaises(ValueError):verified_staff_work_intervals(bad)
        ordinary={"start_min":300,"end_min":330,"duration_min":30}
        self.assertEqual(verified_staff_work_intervals(ordinary),[(300,330)])

    def test_independent_shift_patch_fails_closed_on_drift(self):
        with self.assertRaises(RuntimeError):
            patch_independent_shift_verification("def _verify(): pass")

    def test_validator_rejects_bad_work_time(self):
        model=fixture()
        result=self.solve(model)
        for key in ("work_duration_min","pause_duration_min","calendar_duration_min"):
            bad=deepcopy(result);bad["operations"][-1][key]+=1
            self.assertTrue(self.ga["_pp_validate_generic"](model,bad))
        bad=deepcopy(result)
        bad["operations"][-1]["work_intervals"]=[{"start_min":210+1/3,"end_min":240+1/3}]
        self.assertTrue(self.ga["_pp_validate_generic"](model,bad))

if __name__=="__main__":
    unittest.main()
