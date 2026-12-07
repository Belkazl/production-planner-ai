"""Source-only regression; also run against the installed worker module."""
import copy
from pathlib import Path
import runpy

def run_checks(m):
    normalize, audit, round_qty = m["pi_normalize"],m["pi_audit"],m["pi_round"]
    recipe_label=m["_PI_RECIPE_LABEL"]
    model={"scheduler_mode":"resource","start":"2026-12-04T08:00:00",
        "orders":[{"id":"A","quantity":100,"technical_process_id":"TP","firing_recipe":"B",
                   "parameters":{"firing_recipe":"A",recipe_label:"B"},
                   "production_parameters":{"firing_recipe":"A",recipe_label:"B"}}],
        "technical_processes":[{"id":"TP","operations":[{"id":"OP","resource_requirements":[
            {"resource_type":"material","resource_ref":"M","quantity":0.007,"consumption_rule":"per_unit"}]}]}],
        "equipment":[{"id":"F1","kind":"firing","capabilities":{"allowed_firing_recipes":["A"]}},
                     {"id":"F2","kind":"firing","capabilities":{"allowed_firing_recipes":["B"]}}],
        "employees":[{"id":"W"}],"setup_rules":[],
        "materials":[{"id":"M","unit":"pcs","initial_stock":1,"deliveries":[],"order_ids":[]}]}
    n=normalize(model)
    assert model["orders"][0]["parameters"]["firing_recipe"]=="A"
    assert n["orders"][0]["parameters"]["firing_recipe"]=="B"
    assert n["orders"][0]["production_parameters"]["firing_recipe"]=="B"
    assert n["materials"][0]["order_ids"]==["A"]
    assert normalize(n)==n
    def rejects(fn,code):
        try:fn()
        except ValueError as exc:assert str(exc)==code,(str(exc),code)
        else:raise AssertionError("Expected "+code)
    conflict=copy.deepcopy(model)
    conflict["orders"][0]["firing_recipe"]="C"
    rejects(lambda:normalize(conflict),"integrity_conflicting_firing_recipe")
    assert round_qty(0.7,"pcs")==1 and round_qty(1.00000000001,"pcs")==1
    assert round_qty(1.2,"kg")==1.2
    ga={"_pp_material_need":lambda req,order:0.7}
    m["pi_install_materials"](ga,n)
    assert ga["_pp_material_need"]({"resource_ref":"M"},{})==1
    row={"order":"A","batch":1,"batch_quantity":100,"operation_id":"OP","start_min":10,"end_min":70,
         "work_intervals":[{"start_min":10,"end_min":30},{"start_min":50,"end_min":70}],
         "equipment_ids":["F2"],"employee_ids":["W"],"materials":[{"id":"M","quantity":1}]}
    sim={"operations":[row],"duration_minutes":100,"ctx":{"emp_windows":{"W":[(0,30),(50,100)]}}}
    assert audit(n,sim) and sim["integrity_version"]==m["PI_VERSION"]
    # 80 available minutes minus 40 working minutes, with a 20-minute break excluded.
    assert sim["operator_wait_minutes"]==40 and sim["machine_idle_minutes"]==160
    for field,val,code in (
        ("equipment_ids",["F1"],"integrity_incompatible_equipment"),
        ("materials",[{"id":"M","quantity":0.7}],"integrity_fractional_material"),
        ("work_intervals",[{"start_min":10,"end_min":70}],"integrity_staff_outside_calendar")):
        bad=copy.deepcopy(sim);bad["operations"][0][field]=val
        rejects(lambda:audit(n,bad),code)
    late=copy.deepcopy(n)
    late["materials"][0].update(initial_stock=0,deliveries=[{"at":"2026-12-04T08:11","quantity":1}])
    rejects(lambda:audit(late,copy.deepcopy(sim)),"integrity_material_shortage")
    late["materials"][0]["deliveries"][0]["at"]="2026-12-04T08:10"
    assert audit(late,copy.deepcopy(sim))
    eqcal=copy.deepcopy(sim);eqcal["ctx"]["eq_windows"]={"F1":[(0,20)],"F2":[(0,30),(50,100)]}
    assert audit(n,eqcal) and eqcal["machine_idle_minutes"]==60
    # Native setup rows: a specific transition overrides a wildcard;
    # neither an unsupported recipe nor an omitted setup may be accepted.
    sm=copy.deepcopy(n)
    sm["orders"].append({"id":"C","technical_process_id":"TP","parameters":{"firing_recipe":"A",recipe_label:"A"}})
    sm["equipment"][1]["capabilities"]["allowed_firing_recipes"]=["A","B"]
    sm["setup_rules"]=[{"equipment_ref":"firing","setup_parameter":recipe_label,"from_state":"*","to_state":"*","duration_min":20},
                      {"equipment_ref":"firing","setup_parameter":recipe_label,"from_state":"B","to_state":"A","duration_min":10}]
    sm=normalize(sm);order={str(o["id"]):o for o in sm["orders"]};eq={x["id"]:x for x in sm["equipment"]}
    first={"order":"A","start_min":0,"end_min":10}
    last={"order":"C","start_min":20,"end_min":30}
    setup={"order":"C","is_setup":True,"setup_parameter":recipe_label,"from_state":"B","to_state":"A","start_min":10,"end_min":20}
    m["pi_setup_check"](sm,eq,order,{"F2":[first,setup,last]})
    rejects(lambda:m["pi_setup_check"](sm,eq,order,{"F2":[first,last]}),"integrity_required_setup_missing")
    wrong=dict(setup,end_min=15)
    rejects(lambda:m["pi_setup_check"](sm,eq,order,{"F2":[first,wrong,last]}),"integrity_wrong_setup_duration")
    print("RESOURCE_INTEGRITY_REGRESSION_PASS",flush=True)

if __name__=="__main__":
    run_checks(runpy.run_path(str(Path(__file__).with_name("integrity.py"))))
