import ast
import copy
import runpy
import sys
import types
import unittest
from pathlib import Path

HERE=Path(__file__).resolve().parent
PAUSE=HERE.parent/"operation-pause-20261201"
worker=types.ModuleType("ga_workers")
constraints=types.ModuleType("ga_workers.constraints")
class PinConstraintError(ValueError):pass
constraints.PinConstraintError=PinConstraintError
sys.modules.setdefault("ga_workers",worker)
sys.modules.setdefault("ga_workers.constraints",constraints)
engine=runpy.run_path(str(PAUSE/"operation_pause_native.py"))
for p in (PAUSE/"unified_calendar.py",HERE/"placement.py",HERE/"native_setup_calendar.py"):
    exec(compile(p.read_text(),str(p),"exec"),engine)


def fixture():
    op={"id":"OP_PACK","name":"Packaging","sequence":2,"duration_min":30}
    model={"start":"2026-12-03T08:00:00",
           "equipment":[{"id":"PREP_A","kind":"preparation"},{"id":"PREP_B","kind":"preparation"},{"id":"PACK","kind":"packaging"}],
           "employees":[{"id":"E_PACK","shift":"day"},{"id":"E_SETUP","shift":"day","role":"setup"}],
           "shifts":{"day":[["08:00","12:00"],["13:00","17:00"]]},
           "orders":[{"id":"A","quantity":200,"parameters":{"color":"A"}},{"id":"B","quantity":200,"parameters":{"color":"B"}}],
           "technical_processes":[{"id":"P","operations":[{"id":"PREP","name":"Prep","sequence":1},op]}]}
    rule={"id":"AB","equipment_ref":"PACK","setup_parameter":"color","from_state":"A","to_state":"B","duration_min":10,"employee_count":0}
    model["setup_rules"]=[rule]
    def row(oid,op,seq,a,b,eids,qids):
        return {"order":oid,"batch":1,"batch_id":oid+"-1","batch_quantity":200,"quantity":200,
                "technical_process_id":"P","operation_id":op,"sequence":seq,"start_min":a,"end_min":b,
                "duration_min":b-a,"employee_ids":eids,"equipment_ids":qids,"materials":[]}
    rows=[row("A","PREP",1,0,195,[],["PREP_A"]),
          row("B","PREP",1,0,215,[],["PREP_B"]),
          row("A","OP_PACK",2,195,225,["E_PACK"],["PACK"]),
          row("B","OP_PACK",2,225,315,["E_PACK"],["PACK"])]
    rows[-1].update(work_duration_min=30,pause_duration_min=60,calendar_duration_min=90,
                   work_intervals=[{"start_min":225,"end_min":240},{"start_min":300,"end_min":315}])
    setup={"order":"B","batch":1,"batch_id":"B-1","operation_id":"setup:AB",
           "phase":"setup","start_min":225,"end_min":235,"duration_min":10,
           "employee_ids":[],"equipment_ids":["PACK"],"materials":[]}
    ctx={"equipment":model["equipment"],"emp_windows":{"E_PACK":[(0,240),(300,540)],"E_SETUP":[(0,230),(300,540)]},
         "emp_busy":{},"eq_busy":{},"consumptions":{}}
    for r in rows:
        for ledger,field in (("emp_busy","employee_ids"),("eq_busy","equipment_ids")):
            for rid in r[field]:ctx[ledger].setdefault(rid,[]).append((r["start_min"],r["end_min"]))
    sim={"operations":rows,"batches":[],"ctx":ctx,"valid":True}
    return model,sim,setup,rule


def solve(model,sim,setup,rule):
    rows=sim["operations"]
    engine["place_native_setup_calendar"](model,sim,rows,[setup],[(setup,rows[-1],rule,10)])
    return rows[-1]


class NativeSetupCalendar(unittest.TestCase):
    def test_setup_shifts_work_not_calendar_envelope(self):
        model,sim,setup,rule=fixture()
        row=solve(model,sim,setup,rule)
        self.assertEqual((setup["start_min"],setup["end_min"]),(225,235))
        self.assertEqual((row["start_min"],row["end_min"],row["duration_min"]),(235,325,90))
        self.assertEqual(engine["verified_staff_work_intervals"](row),[(235,240),(300,325)])
        self.assertEqual((row["quantity"],row["batch_quantity"],row["batch_id"]),(200,200,"B-1"))
        self.assertEqual(len(sim["operations"]),4)
        self.assertEqual(sim["duration_minutes"],325)
        self.assertEqual(engine["_validate_work_intervals"](sim["operations"],model,sim["ctx"]),[])

    def test_setup_staff_must_fit_contiguous_window(self):
        model,sim,setup,rule=fixture()
        rule.update(employee_count=1,employee_ref="role:setup")
        row=solve(model,sim,setup,rule)
        self.assertEqual(setup["employee_ids"],["E_SETUP"])
        self.assertEqual((setup["start_min"],setup["end_min"]),(300,310))
        self.assertEqual((row["start_min"],row["end_min"]),(310,340))
        self.assertNotIn("work_intervals",row)

    def test_noninterruptible_production_waits_for_lunch(self):
        model,sim,setup,rule=fixture()
        model["technical_processes"][0]["operations"][1]["allow_interrupt"]=False
        row=solve(model,sim,setup,rule)
        self.assertEqual((row["start_min"],row["end_min"]),(300,330))
        self.assertNotIn("work_intervals",row)

    def test_material_ledger_is_delayed_once(self):
        model,sim,setup,rule=fixture()
        sim["operations"][-1]["materials"]=[{"id":"M","quantity":50}]
        sim["ctx"]["consumptions"]={"M":[(225,50)]}
        row=solve(model,sim,setup,rule)
        self.assertEqual(row["materials"],[{"id":"M","quantity":50}])
        self.assertEqual(sim["ctx"]["consumptions"],{"M":[(235,50)]})

    def test_external_machine_booking_is_not_a_pause(self):
        model,sim,setup,rule=fixture()
        sim["ctx"]["eq_busy"]["PACK"].append((320,340))
        row=solve(model,sim,setup,rule)
        self.assertEqual((row["start_min"],row["end_min"]),(340,370))
        self.assertIn((320,340),sim["ctx"]["eq_busy"]["PACK"])
        self.assertNotIn("work_intervals",row)

    def test_locked_row_is_not_changed(self):
        model,sim,setup,rule=fixture()
        sim["operations"][-1]["manual_locked"]=True
        before=copy.deepcopy(sim)
        with self.assertRaises(PinConstraintError):solve(model,sim,setup,rule)
        self.assertEqual(sim,before)

    def test_exact_native_shift_replacement(self):
        native="""def _pp_setup_generic_apply(model,sim):
    rows=sim['operations']
    setups=[]
    ordered=sorted(rows,key=lambda row:row['start_min'])
    for row in ordered:
        if row['order']!='B' or row['operation_id']!='OP_PACK':
            continue
        changes=[('PACK','A','B',10,model['setup_rules'][0])]
        shift=10
        t0=row['start_min']
        for x in rows:
            if x['start_min']>=t0:
                x['start_min']=x['start_min']+shift
                x['end_min']=x['end_min']+shift
        for eqid,prev,to,dur,rule in changes:
            setups.append({'order':'B','batch_id':'B-1','operation_id':'setup:AB','phase':'setup','start_min':t0,'end_min':t0+dur,'duration_min':dur,'equipment_ids':[eqid],'employee_ids':[]})
    for b in sim.get('batches',[]):
        br=[r for r in rows if r['batch_id']==b['batch_id']]
        b['start_min']=min(r['start_min'] for r in br)
        b['end_min']=max(r['end_min'] for r in br)
    sim['setup_operations']=setups
    return sim
"""
        node=engine["patch_native_setup_function"](ast.parse(native).body[0])
        ns={"_pp_place_native_setup_calendar":engine["place_native_setup_calendar"]}
        exec(compile(ast.Module(body=[node],type_ignores=[]),"<native-test>","exec"),ns)
        model,sim,_,_=fixture()
        result=ns["_pp_setup_generic_apply"](model,sim)
        self.assertEqual(result["operations"][-1]["end_min"],325)
        self.assertEqual(len(result["setup_operations"]),1)
        self.assertEqual(result["setup_operations"][0]["end_min"],235)
        self.assertEqual(result["operations"][1]["start_min"],0)

    def test_unknown_native_shape_fails_closed(self):
        with self.assertRaises(RuntimeError):
            engine["patch_native_setup_function"](ast.parse("def _pp_setup_generic_apply(model,sim): return sim").body[0])
