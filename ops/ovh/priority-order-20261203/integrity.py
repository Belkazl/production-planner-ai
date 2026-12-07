"""Independent resource-plan invariants. No I/O or deployment behavior."""
import copy as _pi_copy
import math as _pi_math
from collections import defaultdict as _pi_dd
from decimal import Decimal as _pi_decimal, ROUND_CEILING as _pi_ceiling
from datetime import datetime as _pi_datetime

PI_VERSION = "resource-integrity-v1"
_PI_EPS = 1e-4
_PI_RECIPE = "firing_recipe"
_PI_RECIPE_LABEL = "\u0420\u0435\u0436\u0438\u043c \u043e\u0431\u0436\u0438\u0433\u0430"

def pi_require(ok, code):
    if not ok:
        raise ValueError(code)

def pi_maps(order):
    maps = [order]
    for key in ("parameters", "production_parameters"):
        value = order.get(key)
        if value is not None:
            pi_require(isinstance(value, dict), "integrity_invalid_parameter_map")
            maps.append(value)
    return maps

def pi_values(order, key):
    values = []
    for mapping in pi_maps(order):
        value = mapping.get(key)
        if value is not None and value != "" and value not in values:
            values.append(value)
    return values

def pi_recipe(order):
    values = pi_values(order, _PI_RECIPE)
    aliases = pi_values(order, _PI_RECIPE_LABEL)
    all_values = list(dict.fromkeys(values + aliases))
    if len(all_values) <= 1:
        return all_values[0] if all_values else None
    # Repair the legacy stale duplicate only if the explicit top-level and
    # setup-state values agree. Any other conflict must be rejected.
    if len(aliases) == 1 and order.get(_PI_RECIPE) == aliases[0]:
        return aliases[0]
    raise ValueError("integrity_conflicting_firing_recipe")

def pi_param(order, key):
    if key in (_PI_RECIPE, _PI_RECIPE_LABEL):
        return pi_recipe(order)
    values = pi_values(order, key)
    pi_require(len(values) <= 1, "integrity_conflicting_production_parameter")
    return values[0] if values else None

def pi_setup_bindings(model):
    """Populate the native operation setup field from unambiguous machine rules.

    Arbitrary production-parameter names need an explicit operation binding;
    the native decoder otherwise only recognizes some legacy labels.
    Respect existing bindings. Never invent a transition or choose arbitrarily
    between several applicable parameters.
    """
    machines = model.get("equipment") or model.get("autoclaves") or []
    rules = [r for r in model.get("setup_rules") or [] if r.get("setup_parameter")]
    if not rules:
        return
    for process in model.get("technical_processes") or []:
        process_orders = [o for o in model.get("orders") or []
                          if str(o.get("technical_process_id")) == str(process.get("id"))]
        for op in process.get("operations") or []:
            if op.get("setup_parameter"):
                continue
            targets = []
            for req in op.get("resource_requirements") or []:
                if (req.get("resource_type") or req.get("type")) != "equipment":
                    continue
                refs = req.get("resource_refs")
                if not isinstance(refs,list):
                    refs = []
                refs = set(str(x) for x in refs if x not in (None,""))
                if req.get("resource_ref") not in (None,""):
                    refs.add(str(req["resource_ref"]))
                if not refs and req.get("kind"):
                    refs.add("kind:"+str(req["kind"]))
                for eq in machines:
                    aliases = {str(eq.get(k)) for k in ("id","name","__ppid","kind") if eq.get(k) is not None}
                    if eq.get("kind"):
                        aliases.add("kind:"+str(eq["kind"]))
                    if refs.intersection(aliases) or "*" in refs or (not refs and req.get("match_mode")=="any"):
                        targets.append(eq)
            params = {r["setup_parameter"] for r in rules
                      if any(pi_rule_ref(r,eq) for eq in targets)
                      and any(pi_param(order,r["setup_parameter"]) is not None for order in process_orders)}
            pi_require(len(params)<=1,"integrity_ambiguous_setup_parameter")
            if params:
                op["setup_parameter"] = next(iter(params))

def pi_normalize(model):
    result = _pi_copy.deepcopy(model)
    if not result.get("technical_processes"):
        return result
    keys = {"width_mm", "print_feed_width_mm"}
    for eq in result.get("equipment") or result.get("autoclaves") or []:
        cap = eq.get("capabilities") or {}
        for name in ("max_parameters", "min_parameters", "allowed_parameters"):
            keys.update((cap.get(name) or {}).keys())
    for rule in result.get("setup_rules") or []:
        if rule.get("setup_parameter"):
            keys.add(rule["setup_parameter"])
    keys.difference_update((_PI_RECIPE, _PI_RECIPE_LABEL))
    for order in result.get("orders") or []:
        merged = {}
        for mapping in pi_maps(order)[1:]:
            merged.update(mapping)
        for key in set(merged) | keys:
            if key in (_PI_RECIPE, _PI_RECIPE_LABEL):
                continue
            value = pi_param(order, key)
            if value is not None:
                merged[key] = value
        recipe = pi_recipe(order)
        if recipe is not None:
            order[_PI_RECIPE] = recipe
            merged[_PI_RECIPE] = recipe
            if pi_values(order, _PI_RECIPE_LABEL):
                merged[_PI_RECIPE_LABEL] = recipe
                if _PI_RECIPE_LABEL in order:
                    order[_PI_RECIPE_LABEL] = recipe
        if merged:
            order["parameters"] = _pi_copy.deepcopy(merged)
            order["production_parameters"] = _pi_copy.deepcopy(merged)
    pi_setup_bindings(result)
    processes = {str(p["id"]): p for p in result["technical_processes"]}
    refs = {pid: {str(req["resource_ref"])
                  for op in p.get("operations") or []
                  for req in op.get("resource_requirements") or []
                  if req.get("resource_type") == "material" and req.get("resource_ref")}
            for pid,p in processes.items()}
    known = set().union(*refs.values()) if refs else set()
    for mat in result.get("materials") or []:
        mid = str(mat["id"])
        if mid in known:
            old = set(map(str,mat.get("order_ids") or []))
            mat["order_ids"] = [o["id"] for o in result["orders"]
                if mid in refs.get(str(o.get("technical_process_id")),set())
                or (str(o.get("technical_process_id")) not in processes and str(o["id"]) in old)]
    return result

def pi_discrete(unit):
    return str(unit or "").strip().casefold().rstrip(".") in {
        "pcs","pc","piece","pieces","ea","each","unit","units",
        "\u0448\u0442","\u0448\u0442\u0443\u043a\u0430","\u0448\u0442\u0443\u043a\u0438"}

def pi_round(q, unit):
    if not pi_discrete(unit):
        return q
    v = _pi_decimal(str(q))
    pi_require(v.is_finite() and v >= 0,"integrity_bad_material_quantity")
    nearest = v.to_integral_value()
    return float(nearest if abs(v-nearest)<=_pi_decimal("0.000000001") else v.to_integral_value(rounding=_pi_ceiling))

def pi_install_materials(ga, model):
    units = {str(m["id"]):m.get("unit") for m in model.get("materials") or []}
    if not any(pi_discrete(u) for u in units.values()):
        return
    original = ga.get("_pp_material_need")
    pi_require(callable(original),"integrity_material_demand_missing")
    def demand(req, order):
        unit = units.get(str(req.get("resource_ref"))) or req.get("unit")
        return pi_round(original(req,order),unit)
    ga["_pp_material_need"] = demand

def pi_compatible(order, eq):
    cap = eq.get("capabilities") or {}
    for typ,sign in (("max_parameters",1),("min_parameters",-1)):
        for key,limit in (cap.get(typ) or {}).items():
            val = pi_param(order,key)
            if val is None or not _pi_math.isfinite(float(val)) or sign*(float(val)-float(limit))>_PI_EPS:
                return False
    for key,allowed in (cap.get("allowed_parameters") or {}).items():
        if pi_param(order,key) not in allowed:
            return False
    if cap.get("max_print_width_mm") is not None:
        val = pi_param(order,"print_feed_width_mm")
        if val is None:
            val = pi_param(order,"width_mm")
        if val is None or float(val)>float(cap["max_print_width_mm"])+_PI_EPS:
            return False
    return cap.get("allowed_firing_recipes") is None or pi_recipe(order) in cap["allowed_firing_recipes"]

def pi_setup(row):
    return row.get("is_setup") is True or row.get("phase")=="setup"

def pi_ranges(row):
    if row.get("work_intervals"):
        return [(float(w["start_min"]),float(w["end_min"])) if isinstance(w,dict) else (float(w[0]),float(w[1]))
                for w in row["work_intervals"]]
    return [(float(row["start_min"]),float(row["end_min"]))]

def pi_rows(sim):
    seen,out=set(),[]
    for row in (sim.get("operations") or [])+(sim.get("setup_operations") or []):
        key=(str(row.get("order")),str(row.get("batch_id",row.get("batch"))),str(row.get("operation_id")),
             float(row["start_min"]),float(row["end_min"]),tuple(map(str,row.get("equipment_ids") or [])),
             tuple(map(str,row.get("employee_ids") or [])))
        if key not in seen:
            seen.add(key)
            out.append(row)
    return out

def pi_merge(intervals):
    merged=[]
    for a,b in sorted(intervals):
        if b<=a:continue
        if merged and a<=merged[-1][1]+1e-9:
            merged[-1]=(merged[-1][0],max(b,merged[-1][1]))
        else:merged.append((a,b))
    return merged

def pi_union(intervals):
    return sum(b-a for a,b in pi_merge(intervals))

def pi_idle(available,busy,horizon):
    def clipped(xs):
        return pi_merge((max(0.,float(a)),min(horizon,float(b))) for a,b in xs if float(b)>0 and float(a)<horizon)
    a,b=clipped(available),clipped(busy)
    i=j=0
    used=0.
    while i<len(a) and j<len(b):
        x,y=a[i];u,v=b[j]
        used+=max(0.,min(y,v)-max(x,u))
        if y<=v:i+=1
        else:j+=1
    return max(0.,sum(y-x for x,y in a)-used),used

def pi_rule_ref(rule,eq):
    ref=str(rule.get("equipment_ref") or "*")
    return ref in ("*",str(eq.get("id")),str(eq.get("name")),str(eq.get("kind")),"kind:"+str(eq.get("kind")))

def pi_transition(rules,state,target):
    found=[r for r in rules if r.get("from_state","*") in ("*",state) and r.get("to_state","*") in ("*",target)]
    if not found:return None
    best=max((r.get("from_state","*")!="*")+(r.get("to_state","*")!="*") for r in found)
    choices=[r for r in found if (r.get("from_state","*")!="*")+(r.get("to_state","*")!="*")==best]
    pi_require(not any(r.get("forbidden") for r in choices),"integrity_forbidden_setup")
    return choices[0]

def pi_setup_check(model,eqs,orders,lanes):
    for eid,lane in lanes.items():
        eq=eqs[eid]
        rules=_pi_dd(list)
        for rule in model.get("setup_rules") or []:
            if rule.get("setup_parameter") and pi_rule_ref(rule,eq):
                rules[rule["setup_parameter"]].append(rule)
        if not rules:continue
        states={}
        for row in sorted(lane,key=lambda x:(float(x["start_min"]),0 if pi_setup(x) else 1,float(x["end_min"]))):
            order=orders[str(row["order"])]
            if pi_setup(row):
                key=row.get("setup_parameter")
                if key not in rules:continue
                before,after=row.get("from_state"),row.get("to_state")
                if key in states:
                    pi_require(states[key]==before,"integrity_wrong_setup_from_state")
                target=pi_param(order,key)
                pi_require(target is None or target==after,"integrity_wrong_setup_to_state")
                rule=pi_transition(rules[key],before,after)
                pi_require(rule is not None,"integrity_setup_rule_missing")
                pi_require(abs(pi_union(pi_ranges(row))-float(rule.get("duration_min") or 0))<=_PI_EPS,"integrity_wrong_setup_duration")
                cap=eq.get("capabilities") or {}
                if key in (_PI_RECIPE,_PI_RECIPE_LABEL) and cap.get("allowed_firing_recipes") is not None:
                    pi_require(after in cap["allowed_firing_recipes"],"integrity_incompatible_setup")
                if key in (cap.get("allowed_parameters") or {}):
                    pi_require(after in cap["allowed_parameters"][key],"integrity_incompatible_setup")
                states[key]=after
            else:
                for key,rs in rules.items():
                    target=pi_param(order,key)
                    if target is None:continue
                    if key in states and states[key]!=target:
                        rule=pi_transition(rs,states[key],target)
                        pi_require(rule is None or float(rule.get("duration_min") or 0)<=_PI_EPS,"integrity_required_setup_missing")
                    states[key]=target

def pi_material_check(row,op,mats):
    actual=_pi_dd(float)
    for item in row.get("materials") or []:
        if not isinstance(item,dict):continue
        mid=str(item.get("id",item.get("material_id")))
        if mid not in mats:continue
        amount=float(item["quantity"])
        pi_require(_pi_math.isfinite(amount) and amount>=0,"integrity_bad_material_quantity")
        if pi_discrete(mats[mid].get("unit")):
            pi_require(abs(amount-round(amount))<=_PI_EPS,"integrity_fractional_material")
        actual[mid]+=amount
    expected=_pi_dd(float)
    for req in (op or {}).get("resource_requirements") or []:
        mid=str(req.get("resource_ref"))
        if req.get("resource_type")=="material" and req.get("consumption_rule")=="per_unit" and mid in mats:
            q=_pi_decimal(str(row["batch_quantity"]))*_pi_decimal(str(req["quantity"]))
            expected[mid]+=float(pi_round(q,mats[mid].get("unit")))
    for mid,amount in expected.items():
        pi_require(abs(actual[mid]-amount)<=max(_PI_EPS,1e-8*amount),"integrity_material_rate_mismatch")
    return actual

def pi_stock_check(model,mats,events):
    # Explicit, canonical delivery ledger. Other legacy stock formats remain
    # covered by the existing native verifier. At equal times supply is first.
    start=_pi_datetime.fromisoformat(model["start"]).replace(tzinfo=None)
    for mid,mat in mats.items():
        if "initial_stock" not in mat or not isinstance(mat.get("deliveries"),list):continue
        ledger=list(events[mid])
        for item in mat["deliveries"]:
            if "at" not in item or "quantity" not in item:
                ledger=None
                break
            at=(_pi_datetime.fromisoformat(item["at"]).replace(tzinfo=None)-start).total_seconds()/60
            ledger.append((at,0,float(item["quantity"])))
        if ledger is None:continue
        balance=float(mat["initial_stock"])
        for at,kind,amount in sorted(ledger):
            balance+=amount
            pi_require(balance>=-_PI_EPS,"integrity_material_shortage")

def pi_audit(model,sim):
    """Call after native verification, before scoring and before formatting."""
    if not model.get("technical_processes"):return False
    orders={str(o["id"]):o for o in model["orders"]}
    eqs={str(e["id"]):e for e in model.get("equipment") or model.get("autoclaves") or []}
    mats={str(m["id"]):m for m in model.get("materials") or []}
    ops={(str(p["id"]),str(o["id"])):o for p in model["technical_processes"] for o in p.get("operations") or []}
    rows=pi_rows(sim)
    pi_require(bool(rows),"integrity_empty_schedule")
    horizon=float(sim["duration_minutes"])
    pi_require(_pi_math.isfinite(horizon) and horizon>=0,"integrity_invalid_duration")
    staff_busy,machine_busy,lanes,events=_pi_dd(list),_pi_dd(list),_pi_dd(list),_pi_dd(list)
    for row in rows:
        order=orders[str(row["order"])]
        intervals=pi_ranges(row)
        for a,b in intervals:
            pi_require(_pi_math.isfinite(a) and _pi_math.isfinite(b) and a>=-_PI_EPS and b>=a and b<=horizon+_PI_EPS,"integrity_invalid_work_interval")
        for mid in map(str,row.get("equipment_ids") or []):
            eq=eqs[mid]
            if not pi_setup(row):
                pi_require(pi_compatible(order,eq),"integrity_incompatible_equipment")
            lanes[mid].append(row)
            machine_busy[mid].extend(intervals)
        for eid in map(str,row.get("employee_ids") or []):
            staff_busy[eid].extend(intervals)
        if not pi_setup(row):
            pid=str(row.get("technical_process_id") or order.get("technical_process_id"))
            for mid,amount in pi_material_check(row,ops.get((pid,str(row.get("operation_id")))),mats).items():
                events[mid].append((float(row["start_min"]),1,-amount))
    pi_setup_check(model,eqs,orders,lanes)
    if mats and model.get("start"):pi_stock_check(model,mats,events)
    ctx=sim.get("ctx") or {}
    employees=model.get("employees") or []
    emp_windows=ctx.get("emp_windows")
    if employees:
        pi_require(isinstance(emp_windows,dict),"integrity_employee_calendar_missing")
    wait=0.
    for employee in employees:
        eid=str(employee["id"])
        windows=emp_windows.get(eid,emp_windows.get(employee["id"]))
        pi_require(isinstance(windows,(list,tuple)),"integrity_employee_calendar_missing")
        idle,used=pi_idle(windows,staff_busy[eid],horizon)
        pi_require(pi_union(staff_busy[eid])<=used+_PI_EPS,"integrity_staff_outside_calendar")
        wait+=idle
    eq_windows=ctx.get("eq_windows") or ctx.get("equipment_windows") or {}
    idle_machine=0.
    for eid,eq in eqs.items():
        windows=eq_windows.get(eid,eq_windows.get(eq["id"],[(0.,horizon)]))
        idle,used=pi_idle(windows,machine_busy[eid],horizon)
        idle_machine+=idle
    sim["operator_wait_minutes"]=wait
    sim["machine_idle_minutes"]=idle_machine
    sim["integrity_version"]=PI_VERSION
    return True


def pi_attach_evidence(plan, model, report):
    """Attach the exact effective model and deadlines to each verified plan.
    The input is the worker-owned normalized model, never a client resume plan.
    """
    if not model.get("technical_processes"):
        return
    pi_require(plan.get("integrity_version") == PI_VERSION, "integrity_unverified_result")
    plan["input_model"] = _pi_copy.deepcopy(model)
    plan["order_deadlines"] = report(model, plan)


def pi_exact_resume(plan, model, objective, pins, ga, exporter):
    """Export the exact partition of this independently checked worker plan.

    An initial feasible schedule can precede the joint-search incumbent cache.
    In that case the native exporter returns its legacy order-only envelope.
    Upgrade only that worker-owned, already verified plan, using the native
    batch signature, capacity/quantity/lattice checks and pin validator.
    Never import a client-supplied genome or a genome from another candidate.
    """
    state = exporter(plan, model, objective, pins, ga=ga)
    if not model.get("technical_processes"):
        return state
    from .joint_continuation import _hooks, _validated_genome, _bounded_json, JOINT_SCHEMA
    pi_require(plan.get("integrity_version") == PI_VERSION, "integrity_unverified_resume")
    pi_require(_hooks(ga) is not None, "integrity_joint_resume_unavailable")
    sequence = plan.get("order_sequence")
    pi_require(isinstance(sequence, list) and len(sequence) == len(model["orders"])
               and len(set(map(str, sequence))) == len(sequence)
               and set(map(str, sequence)) == {str(o["id"]) for o in model["orders"]},
               "integrity_resume_order_sequence")
    exact = _batch_signature(plan, tuple(map(str, sequence)))
    specs = _model_specs(ga, model, exact.mapping())
    validated = validate_genome(exact, specs)
    pi_require(validated == exact, "integrity_resume_partition_changed")
    _pins_accept(validated, pins or [])
    genome = _validated_genome(validated.json(), model, sequence)
    if state.get("version") == 2:
        pi_require(state.get("batch_genome") == genome, "integrity_resume_genome_mismatch")
    else:
        pi_require(state.get("version") == 1, "integrity_resume_version")
        state = dict(state, version=2, joint_schema=JOINT_SCHEMA, batch_genome=genome)
    state = _bounded_json(state)
    # The browser's selected-plan continuation path consumes this exact
    # genome as an unscored proposal; the native loader validates it again.
    plan["batch_genome"] = _pi_copy.deepcopy(genome)
    return state


def pi_failure_code(error):
    """Only fixed machine-readable categories, never exception details or data."""
    import re
    known = ("integrity_", "joint_", "batch_precision_", "schedule_", "continuation_")
    code = None
    seen = set()
    while error is not None and id(error) not in seen:
        seen.add(id(error))
        candidate = str(error)
        if len(candidate) <= 100 and candidate.startswith(known) and re.fullmatch(r"[a-z0-9_]+",candidate):
            code = candidate
        error = getattr(error, "__cause__", None)
    if code is not None:
        return code
    # Deliberately do not expose message text, identifiers or traceback.
    return "integrity_native_runtime_error"

def pi_record_rejection(state, error):
    code = pi_failure_code(error)
    reasons = state.setdefault("integrity_rejection_codes",{})
    reasons[code] = reasons.get(code,0)+1

def pi_no_feasible(state):
    reasons = state.get("integrity_rejection_codes") or {}
    if reasons:
        code = min(reasons,key=lambda k:(-reasons[k],k))
        raise JointContractError("integrity_no_feasible_"+code)
    raise JointContractError("joint_no_feasible_solution")
