"""Independent acceptance check for the disposable seven-stage ceramic fixture.

The fixture uses fixed-duration stages, two daily working windows, directional
color changes of ten minutes and specific equipment/staff. No production
configuration is changed and no application validator is replaced.
"""
import math
from collections import defaultdict

EPS = 3e-6
WORK = {"OP_PRESS":13,"OP_DRY":75,"OP_GLAZE":12,"OP_DECOR":10,
        "OP_FIRE":70,"OP_SORT":30,"OP_PACK":30}
INTERRUPTIBLE = {"OP_SORT","OP_PACK"}

def setup(row):
    return row.get("is_setup") is True or row.get("phase")=="setup" or row.get("type")=="setup"

def close(a,b):
    return math.isclose(float(a),float(b),rel_tol=0,abs_tol=EPS)

def in_shift(a,b):
    day=math.floor(a/1440)
    return any(a>=day*1440+lo-EPS and b<=day*1440+hi+EPS
               for lo,hi in ((0,240),(300,540)))

def spans(row):
    a,b=float(row["start_min"]),float(row["end_min"])
    intervals=row.get("work_intervals")
    if not intervals:return [(a,b)]
    return [(float(s["start_min"]),float(s["end_min"])) for s in intervals]

def key(row):
    return (str(row.get("order")),str(row.get("batch_id")),str(row.get("operation_id")))

def audit(model,plan):
    errors=set()
    if plan.get("valid") is not True:errors.add("invalid_native_plan")
    rows=plan.get("operations") or []
    work=[r for r in rows if not setup(r)]
    unique={key(r) for r in work}
    if len(work)!=len(unique) or len(work)!=84*len(model["orders"]):
        errors.add("operation_count")
    changes={}
    for row in rows+(plan.get("setup_operations") or [])+(plan.get("generic_operations") or []):
        if not setup(row):continue
        fingerprint=(tuple(sorted(map(str,row.get("equipment_ids",[])))),
                     tuple(sorted(map(str,row.get("employee_ids",[])))),
                     round(float(row["start_min"]),6),round(float(row["end_min"]),6))
        changes[fingerprint]=row
    allrows=work+list(changes.values())
    machines=defaultdict(list)
    people=defaultdict(list)
    batches=defaultdict(list)
    color={str(o["id"]):str(o.get("parameters",{}).get("color")) for o in model["orders"]}
    paused=0
    for row in allrows:
        a,b=float(row["start_min"]),float(row["end_min"])
        if not math.isfinite(a+b) or a < -EPS or b<=a or not close(row["duration_min"],b-a):
            errors.add("duration")
        interval=spans(row)
        if any(e<=s for s,e in interval) or not close(interval[0][0],a) or not close(interval[-1][1],b):
            errors.add("work_bounds")
        if any(p[1]>q[0]+EPS for p,q in zip(interval,interval[1:])):
            errors.add("work_overlap")
        if row.get("employee_ids") and not all(in_shift(s,e) for s,e in interval):
            errors.add("employee_shift")
        for rid in row.get("equipment_ids",[]):machines[str(rid)].append(row)
        for rid in row.get("employee_ids",[]):people[str(rid)].append(row)
        if setup(row):
            if not close(b-a,10) or row.get("work_intervals"):
                errors.add("changeover_duration")
            continue
        if not close(row.get("batch_quantity",0),200) or not close(row.get("quantity",row.get("batch_quantity",0)),200):
            errors.add("batch_quantity")
        if any(k in row for k in ("segment_index","segment_count")):
            errors.add("segmentation")
        nominal=WORK.get(row.get("operation_id"))
        actual=sum(e-s for s,e in interval)
        if nominal is None or not close(actual,nominal):
            errors.add("nominal_work_duration")
        if len(interval)>1:
            paused+=1
            if row.get("operation_id") not in INTERRUPTIBLE:
                errors.add("unauthorized_pause")
            if not all(k in row for k in ("work_duration_min","pause_duration_min","calendar_duration_min")):
                errors.add("pause_fields")
            elif not (close(row["work_duration_min"],actual)
                      and close(row["pause_duration_min"],b-a-actual)
                      and close(row["calendar_duration_min"],b-a)):
                errors.add("pause_accounting")
        batches[key(row)[:2]].append(row)
    for timeline in list(machines.values())+list(people.values()):
        ordered=sorted(timeline,key=lambda r:(float(r["start_min"]),float(r["end_min"])))
        if any(float(r["end_min"])>float(s["start_min"])+EPS for r,s in zip(ordered,ordered[1:])):
            errors.add("resource_overlap")
    for chain in batches.values():
        ordered=sorted(chain,key=lambda r:float(r.get("sequence",0)))
        if len(ordered)!=7 or set(r["operation_id"] for r in ordered)!=set(WORK):
            errors.add("batch_chain")
        if any(float(r["end_min"])>float(s["start_min"])+EPS for r,s in zip(ordered,ordered[1:])):
            errors.add("batch_precedence")
    required=0
    used=set()
    if model.get("setup_rules"):
        for rid,timeline in machines.items():
            production=sorted((r for r in timeline if not setup(r)),key=lambda r:float(r["start_min"]))
            setup_rows=[r for r in timeline if setup(r)]
            for previous,current in zip(production,production[1:]):
                old,new=color.get(str(previous["order"])),color.get(str(current["order"]))
                if old is None or new is None:
                    errors.add("unknown_order")
                    continue
                if old==new:continue
                required+=1
                matching=[r for r in setup_rows if float(r["start_min"])>=float(previous["end_min"])-EPS
                          and float(r["end_min"])<=float(current["start_min"])+EPS
                          and close(float(r["end_min"])-float(r["start_min"]),10)]
                if len(matching)!=1:
                    errors.add("required_changeover")
                else:
                    used.add(id(matching[0]))
                    for field,value in (("from_state",old),("to_state",new)):
                        if matching[0].get(field) is not None and str(matching[0][field])!=value:
                            errors.add("changeover_state")
        if not required:errors.add("fixture_has_no_transitions")
        if len(used)!=len(changes):errors.add("extraneous_changeovers")
    elif changes:errors.add("unexpected_changeovers")
    if not paused:errors.add("fixture_has_no_pauses")
    if not allrows or not close(plan.get("duration_minutes",-1),max(float(r["end_min"]) for r in allrows)):
        errors.add("makespan")
    return {"ok":not errors,"errors":sorted(errors),"operations":len(work),
            "batches":len(batches),"paused":paused,
            "changeovers":len(changes),"required_changeovers":required}
