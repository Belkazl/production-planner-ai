"""Regression tests for the native validator count adapter and physical segment checks."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from packaging_segments import install_packaging_validator, packaging_segments
import packaging_segments as packing
from unittest.mock import patch

# Minimal native-validator contract: retain its physical resource and precedence checks.
NATIVE = '''
def _pp_validate_generic(model, res):
    errs = []; rows = res.get("operations") or []
    expected = model["expected"]
    if len(rows) != expected: errs.append("operation_count")
    for field in ("equipment_ids", "employee_ids"):
        intervals = {}
        for row in rows:
            for resource in row.get(field, []):
                intervals.setdefault(resource, []).append((row["start_min"], row["end_min"]))
        for values in intervals.values():
            values.sort()
            for a,b in zip(values, values[1:]):
                if a[1] > b[0] + 1e-8: errs.append("overlap")
    for order in set(r["order"] for r in rows):
        group = [r for r in rows if r["order"] == order]
        previous_end = 0
        for sequence in sorted(set(r["sequence"] for r in group)):
            step = [r for r in group if r["sequence"] == sequence]
            if min(r["start_min"] for r in step) < previous_end - 1e-8:
                errs.append("precedence")
            previous_end = max(r["end_min"] for r in step)
    return sorted(set(errs))
'''
EQUIPMENT = {"PACK": {"kind": "packaging", "timing_profile": {"timing_mode": "rate", "rate_value": 240, "rate_unit": "m2/h"}}}

def fixture(offset=105):
    row=dict(order="QA", batch_id="QA.1", batch_quantity=200, batch_unit="m2",
             operation_id="PACK_OP", sequence=2, equipment_ids=["PACK"], employee_ids=["E2"], materials=[])
    rows=[dict(row,operation_id="FIRE",sequence=1,equipment_ids=["OVEN"],employee_ids=["E1"],start_min=0,end_min=30,duration_min=30),
          dict(row,start_min=30,end_min=45,duration_min=15,quantity=60,operation_quantity=60,segment_index=1,segment_count=2),
          dict(row,start_min=offset,end_min=offset+35,duration_min=35,quantity=140,operation_quantity=140,segment_index=2,segment_count=2)]
    return {"operations":rows,"ctx":{"emp_windows":{"E2":[(0,45),(offset,offset+150)],"E1":[(0,45)]}}}

class ValidationTests(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        p=Path(self.temp.name)/"native.py"
        p.write_text(NATIVE)
        self.ga={}
        exec(compile(NATIVE,str(p),"exec"),self.ga)
        self.original=self.ga["_pp_validate_generic"]
        self.validate=install_packaging_validator(self.ga,EQUIPMENT,p)

    def test_break_and_shift(self):
        for offset in (105,945):
            res=fixture(offset)
            self.assertEqual(self.original({"expected":2},res),["operation_count"])
            self.assertEqual(self.validate({"expected":2},res),[])
            self.assertEqual(packaging_segments(200,240,30,[(0,45),(offset,offset+150)]),[(30,45,60),(offset,offset+35,140)])

    def test_normal_unchanged(self):
        res=fixture()
        res["operations"]=res["operations"][:1]
        for expected in (1,2):
            self.assertEqual(self.original({"expected":expected},res),self.validate({"expected":expected},res))

    def test_reject_invalid_segments(self):
        mutations=[
            lambda r:r["operations"][2].update(quantity=139),
            lambda r:r["operations"][2].update(operation_quantity=139),
            lambda r:r["operations"][2].update(segment_index=1),
            lambda r:r["operations"][2].update(segment_count=3),
            lambda r:r["operations"][2].update(employee_ids=["E3"]),
            lambda r:r["operations"][2].update(end_min=150),
            lambda r:r["operations"][2].update(start_min=90,end_min=125),
            lambda r:r["operations"].pop(),
            lambda r:r["operations"][1].update(operation_id="OTHER"),
            lambda r:r["operations"][2].update(batch_quantity=190),
        ]
        for mutate in mutations:
            res=fixture()
            mutate(res)
            self.assertTrue(self.validate({"expected":2},res))

    def test_preserve_native_physical_checks(self):
        res=fixture()
        res["operations"][0].update(end_min=35)
        self.assertIn("precedence",self.validate({"expected":2},res))
        res=fixture()
        extra=dict(res["operations"][0],order="OTHER",batch_id="OTHER.1",equipment_ids=["PACK"],start_min=35,end_min=40)
        res["operations"].append(extra)
        self.assertIn("overlap",self.validate({"expected":3},res))

    def test_embedded_native_source(self):
        p=Path(self.temp.name)/"embedded.py"
        p.write_text("exec(" + repr(NATIVE) + ")")
        ns={}
        exec(compile(p.read_text(),str(p),"exec"),ns)
        self.assertEqual(ns["_pp_validate_generic"].__code__.co_filename,"<string>")
        validate=install_packaging_validator(ns,EQUIPMENT,p)
        self.assertEqual(validate({"expected":2},fixture()),[])

    def test_reject_different_executing_contract(self):
        p=Path(self.temp.name)/"different.py"
        p.write_text(NATIVE.replace('return sorted(set(errs))','return sorted(errs)'))
        ns={}
        exec(compile(NATIVE,"<string>","exec"),ns)
        original=ns["_pp_validate_generic"]
        with self.assertRaises(RuntimeError):
            install_packaging_validator(ns,EQUIPMENT,p)
        self.assertIs(ns["_pp_validate_generic"],original)

    def test_exact_fit_before_lunch_moves_whole_operation(self):
        p=Path(self.temp.name)/"native.py"
        ns={}
        exec(compile(NATIVE,str(p),"exec"),ns)
        row=dict(order="2601",batch_id="2601.1",batch_quantity=200,batch_unit="m2",operation_id="OP_PACK",sequence=2,equipment_ids=["PACK"],employee_ids=["E2"],materials=[])
        rows=[dict(row,operation_id="OP_SORT",sequence=1,equipment_ids=["SORT"],employee_ids=["E1"],start_min=180,end_min=210,duration_min=30),
              dict(row,start_min=300,end_min=330,duration_min=30)]
        base={"operations":rows,"duration_minutes":330,"ctx":{"emp_windows":{"E1":[(0,240),(300,540)],"E2":[(0,240),(300,540)]}}}
        model={"expected":2,"start":"2026-11-30T08:00:00","equipment":[dict(id="PACK",kind="packaging",timing_profile=dict(timing_mode="rate",rate_value=400,rate_unit="m2/h"))]}
        ns["_pp_schedule_sequence"]=lambda active,ids:deepcopy(base)
        with patch.object(packing,"SOURCE",p,create=True):
            packing.install_packaging_split(ns,model,None)
            result=ns["_pp_schedule_sequence"](model,["2601"])
        self.assertEqual(result["operations"][0],rows[0])
        self.assertEqual(result["operations"][1],dict(rows[1],start_min=210.0,end_min=240.0,duration_min=30.0))
        self.assertEqual(result["duration_minutes"],240)
        self.assertEqual(ns["_pp_validate_generic"](model,result),[])
        self.assertEqual(base["operations"][1]["start_min"],300)

    def test_exact_fit_respects_occupied_equipment_and_staff(self):
        p=Path(self.temp.name)/"native.py"
        for resource in ("equipment_ids","employee_ids"):
            ns={}
            exec(compile(NATIVE,str(p),"exec"),ns)
            rows=[dict(order="2601",batch_id="2601.1",batch_quantity=200,batch_unit="m2",operation_id="OP_PACK",sequence=2,equipment_ids=["PACK"],employee_ids=["E2"],materials=[],start_min=300,end_min=330,duration_min=30),
                  dict(order="2601",batch_id="2601.1",batch_quantity=200,batch_unit="m2",operation_id="OP_SORT",sequence=1,equipment_ids=["SORT"],employee_ids=["E1"],materials=[],start_min=180,end_min=210,duration_min=30)]
            occupied=dict(rows[1],order="OTHER",batch_id="OTHER.1",start_min=210,end_min=240,sequence=1,equipment_ids=["OTHER_MACHINE"],employee_ids=["OTHER_STAFF"])
            occupied[resource]=rows[0][resource]
            rows.append(occupied)
            base={"operations":rows,"duration_minutes":330,"ctx":{"emp_windows":{"E1":[(0,240),(300,540)],"E2":[(0,240),(300,540)]}}}
            model={"expected":3,"start":"2026-11-30T08:00:00","equipment":[dict(id="PACK",kind="packaging",timing_profile=dict(timing_mode="rate",rate_value=400,rate_unit="m2/h"))]}
            ns["_pp_schedule_sequence"]=lambda active,ids:deepcopy(base)
            with patch.object(packing,"SOURCE",p,create=True):
                packing.install_packaging_split(ns,model,None)
                result=ns["_pp_schedule_sequence"](model,["2601","OTHER"])
            self.assertEqual(result,base)

if __name__=="__main__":
    unittest.main()
