"""Read the public result of disposable synthetic QA calculations only."""
import copy, importlib.util, json, sys, collections
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"priority-order-20261203"))
from integrity import pi_normalize, pi_setup, pi_rule_ref, pi_param, pi_transition, pi_setup_check
import integrity_live as fixture
p=root/"batch-quantity-precision-20261202"/"live.py"
spec=importlib.util.spec_from_file_location("qa",p)
qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
original_model=fixture.model
original_call=qa.call
current={}
def inspect(m,plan):
    orders={str(o["id"]):o for o in m["orders"]}
    eq={str(e["id"]):e for e in m["equipment"]}
    lanes=collections.defaultdict(list)
    for row in plan.get("operations") or []:
        for eid in row.get("equipment_ids") or []:lanes[str(eid)].append(row)
    setup_counts=collections.Counter()
    missing=[]
    for eid,lane in lanes.items():
        states={}
        rules=collections.defaultdict(list)
        for rule in m.get("setup_rules") or []:
            if pi_rule_ref(rule,eq[eid]):rules[rule["setup_parameter"]].append(rule)
        for row in sorted(lane,key=lambda r:(float(r["start_min"]),0 if pi_setup(r) else 1,float(r["end_min"]))):
            o=orders[str(row["order"])]
            if pi_setup(row):
                key=row.get("setup_parameter")
                setup_counts[str(key)]+=1
                states[key]=row.get("to_state")
                if setup_counts[str(key)]<=2:
                    print("SYNTHETIC_SETUP_ROW",json.dumps({k:row.get(k) for k in ("order","batch","operation_id","setup_rule_id","setup_parameter","from_state","to_state","start_min","end_min","equipment_ids")},ensure_ascii=False),flush=True)
            else:
                for key,rs in rules.items():
                    target=pi_param(o,key)
                    if target is None:continue
                    old=states.get(key)
                    if old is not None and old!=target:
                        rule=pi_transition(rs,old,target)
                        if rule and float(rule.get("duration_min") or 0)>0:
                            missing.append({"equipment":eid,"order":row["order"],"operation":row.get("operation_id"),"parameter":key,"from":old,"to":target,"start":row["start_min"]})
                    states[key]=target
    print("SYNTHETIC_SETUP_SUMMARY",json.dumps({"mode":current["mode"],"counts":dict(setup_counts),"missing":len(missing),"examples":missing[:12],"plan_setup_count":plan.get("setup_count"),"setup_operations":len(plan.get("setup_operations") or [])},ensure_ascii=False),flush=True)
    try:pi_setup_check(m,eq,orders,lanes)
    except ValueError as ex:print("SYNTHETIC_SETUP_CHECK",current["mode"],str(ex),flush=True);return False
    print("SYNTHETIC_SETUP_CHECK",current["mode"],"PASS",flush=True);return True
def call(path,method="GET",body=None):
    status,data=original_call(path,method,body)
    if path=="/api/db-storage" and status==200:
        code,stored=original_call("/api/model")
        actual=stored.get("model") or {}
        if code==200:
            print("CANONICAL_SETUP_CONTRACT",current["mode"],json.dumps({"rules":actual.get("setup_rules"),"operations":[{"id":o.get("id"),"setup_parameter":o.get("setup_parameter")} for p in actual.get("technical_processes") or [] for o in p.get("operations") or []],"order_parameters":(actual.get("orders") or [{}])[0].get("parameters")},ensure_ascii=False),flush=True)
    if path=="/api/plan-progress" and data.get("success") and not data.get("running"):
        current["passed"]=inspect(pi_normalize(current["model"]),data["result"])
    return status,data
qa.call=call
for mode in ("original","explicit_setup_parameters","native_parameter_labels"):
    m=original_model()
    if mode!="original":
        names={"pressing":"format","glazing":"color","firing":"Режим обжига"}
        if mode=="native_parameter_labels":
            names={"pressing":"Формат пресса","glazing":"Глазурь/цвет","firing":"Режим обжига"}
            for o in m["orders"]:
                for k in ("parameters","production_parameters"):
                    o[k]["Формат пресса"]=o[k].pop("format")
                    o[k]["Глазурь/цвет"]=o[k].pop("color")
            for rule in m["setup_rules"]:rule["setup_parameter"]=names[rule["equipment_ref"]]
        for op in m["technical_processes"][0]["operations"]:
            op["setup_parameter"]=names.get(op["name"],"")
            for req in op["resource_requirements"]:
                req["resource_refs"]=[req["resource_ref"]]
    current.update(mode=mode,model=m,passed=False)
    fixture.model=lambda:copy.deepcopy(m)
    fixture.run(qa,baseline=True)
    print("DIAGNOSTIC_RESULT",mode,current["passed"],flush=True)
    if current["passed"]:break
