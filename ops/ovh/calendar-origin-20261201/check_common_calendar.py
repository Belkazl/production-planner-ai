"""Independent acceptance for common scheduler entrypoint regressions."""
import math
from collections import defaultdict

EPS=3e-6

def setup(r):
    return r.get("is_setup") is True or r.get("phase")=="setup" or r.get("type")=="setup"

def close(a,b):
    return abs(float(a)-float(b))<=EPS

def check(model,plan,staffed=False):
    errors=set()
    primary=plan.get("operations") or []
    work=[r for r in primary if not setup(r)]
    # The native result can publish setups separately, while the HTTP
    # bridge also includes the same rows in its combined operations.
    # Inspect all representations; identical copies are not extra setups.
    by_identity={}
    setup_sources={}
    for source in ("operations","setup_operations","generic_operations"):
        selected=[r for r in plan.get(source) or [] if setup(r)]
        setup_sources[source]=len(selected)
        seen=set()
        for row in selected:
            identity=(str(row.get("order")),str(row.get("batch_id")),
                      str(row.get("operation_id")),
                      tuple(sorted(map(str,row.get("equipment_ids",[])))),
                      round(float(row["start_min"]),6),round(float(row["end_min"]),6))
            if identity in seen:
                errors.add("duplicate_setup")
            seen.add(identity)
            if identity in by_identity:
                previous=by_identity[identity]
                for field in ("duration_min","employee_ids","from_state","to_state","setup_parameter"):
                    if previous.get(field)!=row.get(field):
                        errors.add("inconsistent_setup_representations")
            else:
                by_identity[identity]=row
    transitions=list(by_identity.values())
    rows=work+transitions
    if not plan.get("valid"):errors.add("invalid_plan")
    expected=sum(round(float(o["quantity"])/200)*7 for o in model["orders"])
    if len(work)!=expected or len({(str(r.get("order")),str(r.get("batch_id")),str(r.get("operation_id"))) for r in work})!=expected:
        errors.add("operation_count")
    first=min((float(r["start_min"]) for r in work if r.get("operation_id")=="OP_PRESS"),default=float("inf"))
    if not close(first,0):errors.add("first_operation_origin")
    resources=defaultdict(list)
    batches=defaultdict(list)
    colors={str(o["id"]):str(o["parameters"]["color"]) for o in model["orders"]}
    ops={o["id"]:o for p in model["technical_processes"] for o in p["operations"]}
    paused=0
    for row in rows:
        a,b=float(row["start_min"]),float(row["end_min"])
        if not math.isfinite(a+b) or a < -EPS or b<=a or row.get("duration_min") is None or not close(row["duration_min"],b-a):
            errors.add("duration")
        for field in ("employee_ids","equipment_ids"):
            for rid in row.get(field,[]):resources[(field,str(rid))].append(row)
        spans=[(float(s["start_min"]),float(s["end_min"])) for s in row.get("work_intervals") or []] or [(a,b)]
        if row.get("employee_ids"):
            for s,e in spans:
                day=math.floor((s+EPS)/1440)
                if not any(s>=day*1440+lo-EPS and e<=day*1440+hi+EPS for lo,hi in ((0,240),(300,540))):
                    errors.add("employee_shift")
        if setup(row):
            if row.get("work_intervals"):errors.add("split_setup")
            if staffed:
                if row.get("equipment_ids")!=["PRESS"] or row.get("employee_ids")!=["E_PRESS"]:
                    errors.add("setup_staff")
                duration={("0","1"):15,("1","0"):20}.get((str(row.get("from_state")),str(row.get("to_state"))))
                if duration is None or not close(b-a,duration):errors.add("setup_rule_duration")
            elif not close(b-a,10):errors.add("setup_rule_duration")
            continue
        if not close(row.get("batch_quantity",0),200):errors.add("batch_quantity")
        if "segment_index" in row or "segment_count" in row:errors.add("segmentation")
        if len(spans)>1:
            paused+=1
            if not ops[row["operation_id"]].get("allow_interrupt") or not close(sum(e-s for s,e in spans),row.get("work_duration_min",-1)) or not close(row.get("pause_duration_min",-1),b-a-sum(e-s for s,e in spans)):
                errors.add("pause_accounting")
        if not close(sum(e-s for s,e in spans),ops[row["operation_id"]]["duration_min"]):
            errors.add("working_duration")
        batches[(str(row.get("order")),str(row.get("batch_id")))].append(row)
    for timeline in list(resources.values()):
        ordered=sorted(timeline,key=lambda r:float(r["start_min"]))
        if any(float(r["end_min"])>float(s["start_min"])+EPS for r,s in zip(ordered,ordered[1:])):
            errors.add("resource_overlap")
    for chain in batches.values():
        ordered=sorted(chain,key=lambda r:int(r["sequence"]))
        if len(ordered)!=7 or any(float(r["end_min"])>float(s["start_min"])+EPS for r,s in zip(ordered,ordered[1:])):
            errors.add("batch_chain")
    required=0
    for (field,rid),timeline in resources.items():
        if field!="equipment_ids" or (staffed and rid!="PRESS"):continue
        production=sorted((r for r in timeline if not setup(r)),key=lambda r:float(r["start_min"]))
        for previous,current in zip(production,production[1:]):
            old,new=colors[str(previous["order"])],colors[str(current["order"])]
            if old==new:continue
            if not model.get("setup_rules"):continue
            required+=1
            matching=[r for r in timeline if setup(r) and float(r["start_min"])>=float(previous["end_min"])-EPS and float(r["end_min"])<=float(current["start_min"])+EPS]
            if len(matching)!=1:errors.add("missing_changeover")
    if len(transitions)!=required:errors.add("setup_count")
    if staffed and required!=1:errors.add("staffed_fixture")
    if model.get("setup_rules") and not required:errors.add("missing_fixture_transition")
    return {"ok":not errors,"errors":sorted(errors),"firstOffset":first if math.isfinite(first) else None,"operations":len(work),"setups":len(transitions),"setup_sources":setup_sources,"paused":paused}
