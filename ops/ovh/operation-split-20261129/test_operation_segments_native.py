"""Unit tests for the native allocation hook, not a post-processing plan repair."""
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from operation_segments_native import allocate_operation_segments, install_native_operation_segments, _logical_count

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
            amount=op["material"]*(order["quantity"] if op.get("per_unit") else 1)
            available=ctx.get("stock",1e9)
            if sum(q for _,q in ctx["consumptions"].get("M",[]))+amount>available:continue
            uses=[("M",amount,True)]
            ctx["consumptions"].setdefault("M",[]).append((t,amount))
        ctx["emp_busy"].setdefault(employee,[]).append((t,e))
        ctx["eq_busy"].setdefault(machine,[]).append((t,e))
        return t,e,[employee],[machine],uses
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
            rows.append({"order":order["id"],"technical_process_id":"P","operation_id":op["id"],"sequence":op["sequence"],"start_min":s,"end_min":e,"duration_min":e-s,"employee_ids":eids,"equipment_ids":qids,"materials":muses})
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


def fixture(first=30,packing=50,offset=105,qty=200,unit="m2",split=True):
    fire={"id":"OP_SORT","name":"QA sort","sequence":1,"employee":"E1","equipment":"SORT","duration_min":first}
    pack={"id":"OP_PACK","name":"QA packing","sequence":2,"employee":"E2","equipment":"PACK","duration_min":packing,"allow_split":split}
    equipment=[{"id":"SORT","timing_profile":{"timing_mode":"fixed"}},{"id":"PACK","timing_profile":{"timing_mode":"rate"}}]
    ctx={"employees":[{"id":"E1"},{"id":"E2"}],"equipment":equipment,"emp_windows":{"E1":[(0,45),(offset,offset+150)],"E2":[(0,45),(offset,offset+150)]},"emp_busy":{},"eq_busy":{},"consumptions":{},"model":{"quantity_unit":unit}}
    order={"id":"A","quantity":qty,"area":qty,"unit":unit,"technical_process_id":"P"}
    model={"orders":[order],"technical_processes":[{"id":"P","operations":[fire,pack]}],"ctx":ctx,"quantity_unit":unit}
    return model


class NativeSegmentsTests(unittest.TestCase):
    def test_unconfigured_printing_stays_indivisible(self):
        for flag in (None,False):
            ga={}
            exec(compile(NATIVE,str(self.path),"exec"),ga)
            model=fixture()
            op=model["technical_processes"][0]["operations"][1]
            op.update(id="PRINT",name="Print")
            if flag is None:op.pop("allow_split")
            else:op["allow_split"]=flag
            self.assertTrue(install_native_operation_segments(ga,self.path))
            result=ga["_pp_schedule_sequence"](model,["A"])
            self.assertEqual(len(result["operations"]),2)
            self.assertFalse(any("segment_index" in row for row in result["operations"]))

    def test_packaging_release_keeps_other_rate_stations_whole(self):
        for kind, expected_rows in (("sorting", 2), ("packaging", 3)):
            model=fixture()
            model["ctx"]["equipment"][1]["kind"]=kind
            namespace={}
            exec(compile(NATIVE,str(self.path),"exec"),namespace)
            self.assertTrue(install_native_operation_segments(namespace,self.path,packaging_only=True))
            result=namespace["_pp_schedule_sequence"](model,["A"])
            self.assertEqual(len(result["operations"]),expected_rows)

    def setUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path=Path(self.temp.name)/"core.py"
        self.path.write_text(NATIVE)
        self.ga={}
        exec(compile(NATIVE,str(self.path),"exec"),self.ga)

    def solve(self,model,pins=None):
        self.assertTrue(install_native_operation_segments(self.ga,self.path,pins))
        result=self.ga["_pp_schedule_sequence"](model,["A"])
        self.assertEqual(self.ga["_pp_validate_generic"](model,result),[])
        return result

    def test_native_reservations_and_split(self):
        model=fixture()
        result=self.solve(model)
        rows=result["operations"]
        self.assertEqual([(r["start_min"],r["end_min"]) for r in rows],[(0,30),(30,45),(105,140)])
        self.assertEqual([r["operation_quantity"] for r in rows[1:]],[60,140])
        self.assertEqual(model["ctx"]["eq_busy"]["PACK"],[(30,45),(105,140)])
        self.assertEqual(model["ctx"]["emp_busy"]["E2"],[(30,45),(105,140)])
        self.assertEqual(result["duration_minutes"],140)
        self.assertEqual(_logical_count(rows,model),(2,[]))
        for mut in ("quantity","segment_index","resource","start"):
            bad=deepcopy(result)
            r=bad["operations"][-1]
            if mut=="quantity":r["operation_quantity"]-=1
            elif mut=="segment_index":r["segment_index"]=1
            elif mut=="resource":r["employee_ids"]=["E3"]
            else:r["start_min"]=20
            self.assertTrue(self.ga["_pp_validate_generic"](model,bad))

    def test_shift_and_whole_quantity(self):
        model=fixture(offset=945)
        result=self.solve(model)
        self.assertEqual([(r["start_min"],r["end_min"],r.get("operation_quantity")) for r in result["operations"][1:]],[(30,45,60),(945,980,140)])

    def test_fractional_lunch_gap_rate_and_fixed_work(self):
        for fixed in (False,True):
            model=fixture(first=30+1/3,packing=15)
            ctx=model["ctx"]
            machine=ctx["equipment"][1]
            machine["kind"]="packaging"
            if fixed:
                machine["timing_profile"]={"timing_mode":"fixed","duration_min":15}
            before=deepcopy(machine)
            op=model["technical_processes"][0]["operations"][1]
            op.pop("allow_split")
            result=self.solve(model)
            rows=result["operations"][1:]
            self.assertEqual(len(rows),2)
            self.assertAlmostEqual(rows[0]["start_min"],30+1/3)
            self.assertAlmostEqual(rows[0]["end_min"],45)
            self.assertAlmostEqual(rows[1]["start_min"],105)
            self.assertAlmostEqual(rows[1]["end_min"],105+1/3)
            self.assertAlmostEqual(sum(r["operation_quantity"] for r in rows),200)
            self.assertAlmostEqual(sum(r["duration_min"] for r in rows),15)
            self.assertEqual(machine,before)
            # Reset native namespace between independent candidates.
            self.ga={}
            exec(compile(NATIVE,str(self.path),"exec"),self.ga)

    def test_fixed_profile_and_minimum_minute(self):
        model=fixture(first=30+1/3,packing=15)
        ctx=model["ctx"]
        ctx["equipment"][1].update(kind="packaging",timing_profile={"timing_mode":"fixed","duration_min":15})
        op=model["technical_processes"][0]["operations"][1]
        op["allow_interrupt"]=True
        def native(ctx,order,op,earliest):
            profile=next(x for x in ctx["equipment"] if x["id"]==op["equipment"])["timing_profile"]
            timed=dict(op)
            timed["duration_min"]=max(1.0,profile["duration_min"])
            return self.ga["_pp_schedule_operation"](ctx,order,timed,earliest)
        parts=allocate_operation_segments(native,ctx,model["orders"][0],op,30+1/3)
        self.assertEqual(len(parts),2)
        self.assertAlmostEqual(parts[0][0],30+1/3)
        self.assertAlmostEqual(parts[0][1],44+1/3)
        self.assertAlmostEqual(parts[1][0],105)
        self.assertAlmostEqual(parts[1][1],106)
        self.assertAlmostEqual(sum(p[5] for p in parts),200)
        self.assertEqual(ctx["equipment"][1]["timing_profile"]["duration_min"],15)

    def test_fixed_firing_stays_whole_without_explicit_interrupt_permission(self):
        model=fixture()
        model["ctx"]["equipment"][1].update(kind="firing",timing_profile={"timing_mode":"fixed","duration_min":50})
        model["technical_processes"][0]["operations"][1].update(id="OP_FIRE",name="Firing",allow_split=True)
        result=self.solve(model)
        self.assertEqual(len(result["operations"]),2)
        self.assertEqual(result["operations"][1]["start_min"],105)

    def test_fixed_packing_explicit_denial_remains_whole(self):
        model=fixture()
        model["ctx"]["equipment"][1].update(kind="packaging",timing_profile={"timing_mode":"fixed","duration_min":50})
        model["technical_processes"][0]["operations"][1]["allow_interrupt"]=False
        result=self.solve(model)
        self.assertEqual(len(result["operations"]),2)
        self.assertEqual(result["operations"][1]["start_min"],105)

    def test_exact_fit_is_not_split(self):
        model=fixture(first=15,packing=30)
        result=self.solve(model)
        self.assertEqual(len(result["operations"]),2)
        self.assertEqual((result["operations"][1]["start_min"],result["operations"][1]["end_min"]),(15,45))

    def test_nondivisible_and_fixed_cycle_remain_whole(self):
        for split,fixed in ((False,False),(True,True)):
            ga={}
            exec(compile(NATIVE,str(self.path),"exec"),ga)
            model=fixture(split=split)
            if fixed:model["ctx"]["equipment"][1]["timing_profile"]["timing_mode"]="fixed"
            self.assertTrue(install_native_operation_segments(ga,self.path))
            result=ga["_pp_schedule_sequence"](model,["A"])
            self.assertEqual(len(result["operations"]),2)
            self.assertEqual(result["operations"][1]["start_min"],105)
            self.assertEqual(ga["_pp_validate_generic"](model,result),[])

    def test_material_consumption_is_not_duplicated(self):
        model=fixture()
        op=model["technical_processes"][0]["operations"][1]
        op.update(material=0.5,per_unit=True)
        result=self.solve(model)
        self.assertEqual(model["ctx"]["consumptions"]["M"],[(30,30),(105,70)])
        self.assertEqual(sum(q for _,q in model["ctx"]["consumptions"]["M"]),100)

    def test_fixed_material_and_affected_setup_stay_whole(self):
        for setup in (False,True):
            model=fixture()
            if setup:model["ctx"]["model"]["setup_rules"]=[{"equipment_id":"PACK"}]
            else:model["technical_processes"][0]["operations"][1].update(material=1,per_unit=False)
            ctx=model["ctx"]
            op=model["technical_processes"][0]["operations"][1]
            parts=allocate_operation_segments(self.ga["_pp_schedule_operation"],ctx,model["orders"][0],op,30)
            self.assertEqual(len(parts),1)
            self.assertEqual(parts[0][:2],(105,155))
            self.assertEqual(ctx["eq_busy"]["PACK"],[(105,155)])
            if not setup:self.assertEqual(ctx["consumptions"]["M"],[(105,1)])

    def test_no_overlapping_resources_or_fractional_pieces(self):
        model=fixture(qty=7,unit="pcs",packing=50)
        ctx=model["ctx"]
        ctx["emp_busy"]["E2"]=[(30,35)]
        parts=allocate_operation_segments(self.ga["_pp_schedule_operation"],ctx,model["orders"][0],model["technical_processes"][0]["operations"][1],30)
        self.assertEqual([p[-1] for p in parts],[1,6])
        self.assertGreaterEqual(parts[0][0],35)
        self.assertLessEqual(parts[0][1],45+1e-7)
        self.assertEqual(sum(p[-1] for p in parts),7)

    def test_downstream_waits_for_last_segment(self):
        model=fixture()
        model["technical_processes"][0]["operations"].append({"id":"SHIP","sequence":3,"employee":"E1","equipment":"SORT","duration_min":10})
        result=self.solve(model)
        self.assertEqual(result["operations"][-1]["start_min"],140)
        self.assertEqual(result["operations"][-1]["end_min"],150)

    def test_sorting_and_explicitly_divisible_operation(self):
        for operation_id,name,explicit in (("OP_SORT","Сортировка и контроль",False),("OP_FINISH","Finishing",True)):
            ga={}
            exec(compile(NATIVE,str(self.path),"exec"),ga)
            model=fixture()
            first,op=model["technical_processes"][0]["operations"]
            first["id"]="PREP"
            op["id"]=operation_id
            op["name"]=name
            if not explicit:op.pop("allow_split")
            self.assertTrue(install_native_operation_segments(ga,self.path))
            result=ga["_pp_schedule_sequence"](model,["A"])
            self.assertEqual([(r["start_min"],r["end_min"],r["operation_quantity"]) for r in result["operations"] if r["operation_id"]==operation_id],[(30,45,60),(105,140,140)])
            self.assertFalse(ga["_pp_validate_generic"](model,result))

    def test_sorting_exact_fit_before_lunch(self):
        model=fixture(first=15,packing=30)
        first,op=model["technical_processes"][0]["operations"]
        first["id"]="PREP"
        op["id"]="OP_SORT"
        op["name"]="Сортировка и контроль"
        op.pop("allow_split")
        result=self.solve(model)
        self.assertEqual([(r["start_min"],r["end_min"]) for r in result["operations"]],[(0,15),(15,45)])

    def test_interrupt_across_multiple_non_lunch_gaps(self):
        model=fixture()
        ctx=model["ctx"]
        # Five different work windows with an overnight and a weekend gap.
        ctx["emp_windows"]["E2"]=[(0,40),(50,60),(100,110),(4000,4010),(6000,6100)]
        result=self.solve(model)
        parts=result["operations"][1:]
        self.assertEqual([(r["start_min"],r["end_min"]) for r in parts],[(30,40),(50,60),(100,110),(4000,4010),(6000,6010)])
        self.assertEqual(sum(r["operation_quantity"] for r in parts),200)
        self.assertEqual(sum(r["duration_min"] for r in parts),50)
        self.assertEqual(parts[-1]["end_min"]-parts[0]["start_min"],5980)

    def test_interrupt_equipment_downtime_and_employee_reservation(self):
        model=fixture()
        ctx=model["ctx"]
        ctx["emp_windows"]["E2"]=[(0,45),(60,250)]
        ctx["eq_windows"]={"PACK":[(0,40),(75,250)]}
        ctx["emp_busy"]["E2"]=[(90,100)]
        native=self.ga["_pp_schedule_operation"]
        # Fixture native allocator does not itself model equipment windows;
        # the generic preemption candidate must nevertheless respect them.
        parts=allocate_operation_segments(native,ctx,model["orders"][0],model["technical_processes"][0]["operations"][1],30)
        self.assertEqual([(a[0],a[1],a[5]) for a in parts],[(30,40,40),(75,90,60),(100,125,100)])

    def test_interrupt_long_operation_without_contiguous_slot(self):
        model=fixture(packing=50)
        ctx=model["ctx"]
        ctx["emp_windows"]["E2"]=[(30,40),(60,80),(1440,1460)]
        result=self.solve(model)
        parts=result["operations"][1:]
        self.assertEqual([(r["start_min"],r["end_min"],r["operation_quantity"]) for r in parts],[(30,40,40),(60,80,80),(1440,1460,80)])
        self.assertEqual(sum(r["duration_min"] for r in parts),50)

    def test_interrupt_flag_overrides_legacy_split_flag(self):
        for flag in (True,False):
            ga={}
            exec(compile(NATIVE,str(self.path),"exec"),ga)
            model=fixture(split=not flag)
            op=model["technical_processes"][0]["operations"][1]
            op.update(id="FINISH",name="Finishing",allow_interrupt=flag)
            self.assertTrue(install_native_operation_segments(ga,self.path))
            rows=ga["_pp_schedule_sequence"](model,["A"])["operations"]
            self.assertEqual(len(rows),3 if flag else 2)

    def test_existing_setup_rule_does_not_block_first_use(self):
        model=fixture()
        model["ctx"]["equipment"][1].update(kind="packaging",name="FASTWRAP")
        model["ctx"]["model"]["setup_rules"]=[{"equipment_ref":"kind:packaging","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":30}]
        model["orders"][0]["parameters"]={"format":"600x600"}
        model["ctx"]["model"]["orders"]=model["orders"]
        rows=self.solve(model)["operations"]
        self.assertEqual([(r["start_min"],r["end_min"],r.get("operation_quantity")) for r in rows[1:]],[(30,45,60),(105,140,140)])

    def test_setup_transition_checks_actual_neighbor_state(self):
        for state,expect_split in (("A",True),("B",False)):
            model=fixture()
            ctx=model["ctx"]
            ctx["equipment"][1].update(kind="packaging",name="FASTWRAP")
            order=model["orders"][0]
            order["parameters"]={"format":"A"}
            before={"id":"PREVIOUS","parameters":{"format":state}}
            ctx["model"]["orders"]=[order,before]
            ctx["model"]["setup_rules"]=[{"equipment_ref":"FASTWRAP","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":20}]
            ctx["eq_busy"]["PACK"]=[(0,20)]
            history=[{"order":"PREVIOUS","equipment_ids":["PACK"],"start_min":0,"end_min":20}]
            op=model["technical_processes"][0]["operations"][1]
            parts=allocate_operation_segments(self.ga["_pp_schedule_operation"],ctx,order,op,30,history=history)
            if expect_split:
                self.assertEqual([(p[0],p[1],p[5]) for p in parts],[(30,45,60),(105,140,140)])
            else:
                self.assertEqual(len(parts),1)
                self.assertEqual(parts[0][:2],(105,155))
                self.assertEqual(ctx["eq_busy"]["PACK"],[(0,20),(105,155)])

    def test_setup_guard_respects_future_reservation_and_forbidden_transition(self):
        for state,forbidden,expect_split in (("A",False,True),("B",True,False),("B",False,False)):
            model=fixture()
            ctx=model["ctx"]
            ctx["equipment"][1].update(kind="packaging")
            order=model["orders"][0]
            order["parameters"]={"format":"A"}
            next_order={"id":"NEXT","parameters":{"format":state}}
            ctx["model"]["orders"]=[order,next_order]
            ctx["model"]["setup_rules"]=[{"equipment_ref":"PACK","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":20,"forbidden":forbidden}]
            ctx["eq_busy"]["PACK"]=[(180,200)]
            history=[{"order":"NEXT","equipment_ids":["PACK"],"start_min":180,"end_min":200}]
            op=model["technical_processes"][0]["operations"][1]
            parts=allocate_operation_segments(self.ga["_pp_schedule_operation"],ctx,order,op,30,history=history)
            self.assertEqual(len(parts),2 if expect_split else 1)

    def test_positive_setup_on_other_equipment_does_not_block_packaging(self):
        model=fixture()
        model["ctx"]["model"]["setup_rules"]=[{"equipment_ref":"SORT","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":60}]
        rows=self.solve(model)["operations"]
        self.assertEqual([(r["start_min"],r["end_min"]) for r in rows],[(0,30),(30,45),(105,140)])

    def test_setup_unknown_neighbor_fails_closed(self):
        model=fixture()
        ctx=model["ctx"]
        ctx["model"]["setup_rules"]=[{"equipment_ref":"PACK","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":20}]
        ctx["eq_busy"]["PACK"]=[(0,20)]
        parts=allocate_operation_segments(self.ga["_pp_schedule_operation"],ctx,model["orders"][0],model["technical_processes"][0]["operations"][1],30)
        self.assertEqual(len(parts),1)
        self.assertEqual(parts[0][:2],(105,155))

    def test_install_contract_fail_closed(self):
        before=self.ga["_pp_schedule_sequence"]
        self.assertFalse(install_native_operation_segments(self.ga,self.path,pins=[{}]))
        self.assertIs(self.ga["_pp_schedule_sequence"],before)
        self.path.write_text("pass")
        self.assertFalse(install_native_operation_segments(self.ga,self.path))
        self.assertIs(self.ga["_pp_schedule_sequence"],before)

    def test_capacity_metadata_does_not_override_segment_quantity(self):
        model=fixture()
        order=model["orders"][0]
        order.update(_batch_quantity=200,_batch_capacity=200,_batch_index=1,_batch_count=2)
        original=deepcopy(order)
        native=self.ga["_pp_schedule_operation"]
        def capacity_aware(ctx,active,op,earliest):
            op=dict(op,duration_min=active["_batch_quantity"]*0.25)
            return native(ctx,active,op,earliest)
        parts=allocate_operation_segments(capacity_aware,model["ctx"],order,model["technical_processes"][0]["operations"][1],30)
        self.assertEqual([(p[0],p[1],p[5]) for p in parts],[(30,45,60),(105,140,140)])
        self.assertEqual(order,original)


if __name__=="__main__":
    unittest.main()

