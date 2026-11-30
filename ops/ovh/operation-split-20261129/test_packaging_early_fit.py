import unittest
from copy import deepcopy
from packaging_early_fit import install_packaging_early_fit, _packing_earliest_slot

def fixture(start=180, pack_start=300, duration=30):
    pack=dict(order="2601",batch_id="2601.1",batch_quantity=200,batch_unit="m2",
              operation_id="OP_PACK",sequence=2,equipment_ids=["PACK"],
              employee_ids=["E2"],materials=[],start_min=pack_start,end_min=pack_start+duration,duration_min=duration)
    sort=dict(pack,operation_id="OP_SORT",sequence=1,equipment_ids=["SORT"],
              employee_ids=["E1"],start_min=start,end_min=start+30,duration_min=30)
    base={"operations":[sort,pack],"duration_minutes":pack["end_min"],
          "ctx":{"emp_windows":{"E1":[(0,240),(300,540)],"E2":[(0,240),(300,540)]}}}
    model={"start":"2026-11-30T08:00:00","equipment":[dict(id="PACK",kind="packaging",
           timing_profile=dict(timing_mode="rate",rate_value=400,rate_unit="m2/h"))]}
    return base,model

def validate(model,result):
    rows=result["operations"]
    errors=[]
    for i,a in enumerate(rows):
        for b in rows[i+1:]:
            if (a["order"],a["batch_id"])==(b["order"],b["batch_id"]) and a["sequence"]!=b["sequence"]:
                first,last=sorted([a,b],key=lambda r:r["sequence"])
                if first["end_min"]>last["start_min"]+1e-8:errors.append("precedence")
            for field in ("equipment_ids","employee_ids"):
                if set(a[field])&set(b[field]) and min(a["end_min"],b["end_min"])-max(a["start_min"],b["start_min"])>1e-8:
                    errors.append("overlap")
        for e in a["employee_ids"]:
            if e in result["ctx"]["emp_windows"] and not any(a["start_min"]>=s-1e-8 and a["end_min"]<=t+1e-8 for s,t in result["ctx"]["emp_windows"][e]):
                errors.append("calendar")
    return errors

def run(base,model,pins=None,validator=validate):
    original=lambda active,ids:deepcopy(base)
    ga={"_pp_schedule_sequence":original,"_pp_validate_generic":validator}
    install_packaging_early_fit(ga,model,pins)
    assert ga["_pp_validate_generic"] is validator
    return ga["_pp_schedule_sequence"](model,["2601"])

class EarlyFitTests(unittest.TestCase):
    def test_exact_fit(self):
        base,model=fixture()
        r=run(base,model)
        self.assertEqual(r["operations"][0],base["operations"][0])
        self.assertEqual(r["operations"][1],dict(base["operations"][1],start_min=210.,end_min=240.))
        self.assertEqual(r["duration_minutes"],240.)
        self.assertEqual(base["operations"][1]["start_min"],300)
        self.assertEqual(validate(model,r),[])
    def test_lunch_not_crossed(self):
        base,model=fixture(start=195)
        self.assertEqual(run(base,model),base)
    def test_equipment_staff_busy(self):
        for resource in ("equipment_ids","employee_ids"):
            base,model=fixture()
            busy=dict(base["operations"][0],order="2602",batch_id="2602.1",sequence=1,
                      start_min=210,end_min=240,operation_id="BUSY",equipment_ids=["OTHER"],employee_ids=["OTHER"])
            busy[resource]=base["operations"][1][resource]
            base["operations"].append(busy)
            self.assertEqual(run(base,model),base)
    def test_setup_and_materials_preserved(self):
        base,model=fixture()
        base["setup_operations"]=[dict(equipment_ids=["PACK"],employee_ids=["E2"],start_min=290,end_min=300)]
        self.assertEqual(run(base,model),base)
        base,model=fixture()
        base["operations"][1]["material_ids"]=["M"]
        self.assertEqual(run(base,model),base)
    def test_later_real_changeover_does_not_block_first_batch_before_lunch(self):
        base,model=fixture()
        base["setup_operations"]=[dict(equipment_ids=["PACK"],employee_ids=["E2"],start_min=330,end_min=345)]
        model["setup_rules"]=[dict(equipment_ref="PACK",setup_parameter="format",duration_min=15)]
        result=run(base,model)
        self.assertEqual((result["operations"][1]["start_min"],result["operations"][1]["end_min"]),(210,240))
        self.assertEqual(result["setup_operations"],base["setup_operations"])
        self.assertEqual(result["duration_minutes"],345)

    def test_completed_setup_allows_earlier_whole_fit(self):
        base,model=fixture()
        base["setup_operations"]=[dict(equipment_ids=["PACK"],employee_ids=["E2"],start_min=180,end_min=210)]
        result=run(base,model)
        self.assertEqual((result["operations"][1]["start_min"],result["operations"][1]["end_min"]),(210,240))
        self.assertEqual(result["setup_operations"],base["setup_operations"])

    def test_cannot_move_across_required_setup_or_prior_machine_state(self):
        base,model=fixture()
        base["setup_operations"]=[dict(equipment_ids=["PACK"],employee_ids=["E2"],start_min=210,end_min=220)]
        self.assertEqual(run(base,model),base)
        base,model=fixture()
        model["setup_rules"]=[dict(equipment_ref="PACK",setup_parameter="format",duration_min=15)]
        earlier=dict(base["operations"][1],order="2602",batch_id="2602.1",start_min=300,end_min=320,duration_min=20)
        base["operations"][1].update(start_min=330,end_min=360)
        base["operations"].append(earlier)
        base["duration_minutes"]=360
        result=run(base,model)
        # Machine state order must not change, even if both operations
        # can be compacted. No new or removed setup is inferred.
        pack=[r for r in result["operations"] if r["operation_id"]=="OP_PACK"]
        before=next(r for r in pack if r["order"]=="2602")
        after=next(r for r in pack if r["order"]=="2601")
        self.assertGreaterEqual(after["start_min"],before["end_min"])

    def test_pins_and_validator_preserved(self):
        base,model=fixture()
        self.assertEqual(run(base,model,pins=["fixed"]),base)
        self.assertEqual(run(base,model,validator=lambda m,r:["rejected"]),base)
    def test_explicit_equipment_calendar(self):
        base,model=fixture()
        base["ctx"]["eq_windows"]={"PACK":[(0,225),(300,540)]}
        self.assertEqual(run(base,model),base)
    def test_calendar_intersection_and_exact_boundary(self):
        self.assertEqual(_packing_earliest_slot(210,330,30,[[(0,240),(300,540)],[(200,240),(300,540)]],[]),(210,240))
        self.assertEqual(_packing_earliest_slot(210,330,30,[[(0,240),(300,540)]],[(225,240)]),(300,330))
    def test_multiple_nonconflicting_batches(self):
        base,model=fixture(start=120,pack_start=300)
        first=base["operations"]
        second=[dict(first[0],order="2602",batch_id="2602.1",start_min=180,end_min=210),
                dict(first[1],order="2602",batch_id="2602.1",start_min=330,end_min=360)]
        base["operations"]+=second
        base["duration_minutes"]=360
        r=run(base,model)
        self.assertEqual([(x["start_min"],x["end_min"]) for x in r["operations"] if x["operation_id"]=="OP_PACK"],[(150,180),(210,240)])
        self.assertEqual(validate(model,r),[])

if __name__=="__main__":
    unittest.main()
