"""Independent acceptance of the actual worker output on a synthetic seven-stage model."""
import collections
import datetime
import math
import uuid
import json
from decimal import Decimal, ROUND_CEILING
from integrity import pi_normalize, pi_compatible, pi_setup_check, pi_union, pi_idle, pi_ranges

def model():
    specs=[("pressing",40,600,None),("drying",80,0,5),("glazing",80,600,None),
           ("decoration",80,800,None),("firing",80,0,6),("sorting",80,0,5),("packaging",80,0,5)]
    equipment=[]
    for i,(kind,cap,rate,mins) in enumerate(specs):
        copies=3 if kind=="firing" else 2 if kind in ("pressing","decoration") else 1
        for j in range(copies):
            e={"id":f"E{i}_{j}","name":f"QA {kind} {j}","kind":kind,"capacity":cap,"capacity_unit":"m2",
               "process_multiplier":1,"timing_profile":{"timing_mode":"throughput","throughput_per_hour":rate} if rate else {"timing_mode":"fixed","duration_min":mins}}
            if kind=="firing":e["capabilities"]={"allowed_firing_recipes":[["A"],["A","B"],["A","B","C"]][j]}
            if kind=="decoration":e["capabilities"]={"max_print_width_mm":[900,1400][j]}
            equipment.append(e)
    workers=[{"id":f"W{i}","name":f"QA worker {i}","role":"operator","shift":"day"} for i in (0,2,3,5,6)]
    operations=[]
    rates={0:[("RAW",2.5,"kg")],2:[("COAT",0.15,"kg")],3:[("INK",0.04,"kg")],6:[("BOX",0.7,"pcs"),("PAL",0.02,"pcs")]}
    for i,(kind,_,_,_) in enumerate(specs):
        req=[{"resource_type":"equipment","resource_ref":"kind:"+kind,"match_mode":"any","quantity":1}]
        if i in (0,2,3,5,6):req.append({"resource_type":"employee","resource_ref":f"W{i}","match_mode":"specific","quantity":1})
        req.extend({"resource_type":"material","resource_ref":mid,"match_mode":"specific","quantity":rate,"unit":unit,"consumption_rule":"per_unit"} for mid,rate,unit in rates.get(i,[]))
        # Match the native editor's resource schema, including the fields
        # required when material, employee and setup rules are combined.
        for j,r in enumerate(req):
            r["id"]=f"RR_{i}_{j}"
            r.setdefault("unit","pcs" if r["resource_type"]=="equipment" else "person")
            r.setdefault("consumption_rule","during_operation")
        operations.append({"id":f"OP{i}","name":kind,"sequence":i+1,"duration_min":1,"parallel_allowed":False,"allow_interrupt":True,"resource_requirements":req})
    orders=[]
    for i in range(13):
        r="ABC"[i%3];qty=60.25+10*(i%4);width=1200 if i%2 else 600
        # Deliberately stale nested recipe, as in the old editor; two agreeing
        # explicit values determine the intended manufacturing specification.
        params={"firing_recipe":"A" if i in (1,2,4,5) else r,"Режим обжига":r,"print_feed_width_mm":width,"format":str(width),"color":"XY"[i%2]}
        o={"id":f"O{i+1}","quantity":qty,"area":qty,"unit":"m2","technical_process_id":"TP","firing_recipe":r,"parameters":params.copy(),"production_parameters":params.copy()}
        if i==0:o["ship_by"]="2026-12-07T10:00"
        if i==12:o["ship_by"]="2026-12-04T11:30"
        orders.append(o)
    materials=[{"id":mid,"name":mid,"unit":unit,"initial_stock":0 if mid=="RAW" else 10000,
                "deliveries":[{"at":"2026-12-04T08:05:00","quantity":10000}] if mid=="RAW" else [],"consumption_per_unit":rate,
                "order_ids":[o["id"] for o in orders[:-1]]} for group in rates.values() for mid,rate,unit in group]
    setups=[{"id":"S1","equipment_ref":"pressing","setup_parameter":"format","from_state":"*","to_state":"*","duration_min":3,"employee_count":0},
            {"id":"S2","equipment_ref":"firing","setup_parameter":"Режим обжига","from_state":"*","to_state":"*","duration_min":4,"employee_count":0},
            {"id":"S3","equipment_ref":"glazing","setup_parameter":"color","from_state":"*","to_state":"*","duration_min":2,"employee_count":0}]
    for rule in setups:
        rule.update(employee_ref="",forbidden=False)
    return {"scheduler_mode":"resource","quantity_unit":"m2","schema_version":2,"start":"2026-12-04T08:00:00","equipment":equipment,"autoclaves":equipment,
            "employees":workers,"shifts":{"day":[["08:00","12:00"],["13:00","19:00"]]},
            "shift_calendars":{"day":{"name":"day","days":[1,2,3,4,5],"start":"08:00","end":"19:00","full_day":True,"breaks":[["12:00","13:00"]]}},
            "orders":orders,"materials":materials,"technical_processes":[{"id":"TP","name":"Synthetic seven-stage process","operations":operations}],"setup_rules":setups,"constraints":[]}

def verify(original,plan):
    assert plan.get("valid") is True and not plan.get("partial") and plan.get("integrity_version")=="resource-integrity-v1"
    m=pi_normalize(original);eq={e["id"]:e for e in m["equipment"]};orders={o["id"]:o for o in m["orders"]};mats={x["id"]:x for x in m["materials"]}
    assert isinstance(plan.get("input_model"),dict),"effective input snapshot missing"
    actual_model=plan["input_model"]
    assert {str(o["id"]):o["parameters"]["firing_recipe"] for o in actual_model["orders"]}=={o["id"]:o["firing_recipe"] for o in m["orders"]}
    ops={o["id"]:o for o in m["technical_processes"][0]["operations"]}
    rows=plan["operations"]
    assert isinstance(rows,list) and rows
    batches=collections.defaultdict(list);lanes=collections.defaultdict(list);staff=collections.defaultdict(list);events=collections.defaultdict(list)
    totals=collections.defaultdict(Decimal);machine_work=collections.defaultdict(list)
    for r in rows:
        oid=str(r["order"]);assert oid in orders
        start,end=float(r["start_min"]),float(r["end_min"]);assert 0<=start<end
        w=pi_ranges(r);setup=r.get("is_setup") or r.get("phase")=="setup"
        for eid in r.get("equipment_ids") or []:lanes[eid].append(r);machine_work[eid].extend(w)
        for eid in r.get("employee_ids") or []:staff[eid].extend(w)
        if setup:continue
        op=ops[r["operation_id"]];q=Decimal(str(r["batch_quantity"]))
        assert q>0 and q==q.quantize(Decimal(".01"))
        batches[(oid,str(r.get("batch_id") or r["batch"]))].append(r)
        assert len(r["equipment_ids"])==1
        e=eq[r["equipment_ids"][0]]
        assert q<=Decimal(str(e["capacity"])) and pi_compatible(orders[oid],e)
        t=e["timing_profile"];expected=float(q)*60/t["throughput_per_hour"] if t["timing_mode"]=="throughput" else t["duration_min"]
        assert abs(pi_union(w)-expected)<1e-4,(oid,op["id"],expected,w)
        required={v["resource_ref"] for v in op["resource_requirements"] if v["resource_type"]=="employee"}
        assert set(r.get("employee_ids") or [])==required
        actual={str(x["id"]):Decimal(str(x["quantity"])) for x in r.get("materials") or []}
        needs={v["resource_ref"]:q*Decimal(str(v["quantity"])) for v in op["resource_requirements"] if v["resource_type"]=="material"}
        assert actual.keys()==needs.keys()
        for mid,need in needs.items():
            if mats[mid]["unit"]=="pcs":need=need.to_integral_value(rounding=ROUND_CEILING)
            assert abs(actual[mid]-need)<Decimal(".00001"),(mid,actual[mid],need)
            events[mid].append((start,1,-actual[mid]))
    for (oid,bid),group in batches.items():
        group.sort(key=lambda r:r["sequence"])
        assert [r["operation_id"] for r in group]==list(ops)
        assert all(float(a["end_min"])<=float(b["start_min"])+1e-4 for a,b in zip(group,group[1:]))
        q=Decimal(str(group[0]["batch_quantity"]))
        assert all(Decimal(str(r["batch_quantity"]))==q for r in group)
        totals[oid]+=q
    assert totals=={o["id"]:Decimal(str(o["quantity"])) for o in m["orders"]}
    def no_overlap(xs):
        xs=sorted(xs)
        assert all(b<=c+1e-4 for (a,b),(c,d) in zip(xs,xs[1:]))
    for lane in lanes.values():no_overlap([(float(r["start_min"]),float(r["end_min"])) for r in lane])
    pi_setup_check(m,eq,orders,lanes)
    horizon=max(float(r["end_min"]) for r in rows)
    base=datetime.datetime.fromisoformat(m["start"])
    avail=[]
    for i in range(math.ceil(horizon/1440)+2):
        day=(base+datetime.timedelta(days=i)).replace(hour=0,minute=0,second=0)
        if day.isoweekday()>5:continue
        for a,b in [(8,12),(13,19)]:
            avail.append(((day+datetime.timedelta(hours=a)-base).total_seconds()/60,(day+datetime.timedelta(hours=b)-base).total_seconds()/60))
    idle=0
    for worker in m["employees"]:
        w=staff[worker["id"]];no_overlap(w)
        gap,used=pi_idle(avail,w,horizon);assert abs(used-pi_union(w))<1e-4
        idle+=gap
    machine_idle=sum(horizon-pi_union(machine_work[k]) for k in eq)
    assert abs(float(plan["operator_wait_minutes"])-idle)<.01,(plan["operator_wait_minutes"],idle)
    assert abs(float(plan["machine_idle_minutes"])-machine_idle)<.01,(plan["machine_idle_minutes"],machine_idle)
    for mid,mat in mats.items():
        ledger=events[mid]+[((datetime.datetime.fromisoformat(d["at"])-base).total_seconds()/60,0,Decimal(str(d["quantity"]))) for d in mat["deliveries"]]
        balance=Decimal(str(mat["initial_stock"]))
        for _,_,delta in sorted(ledger):balance+=delta;assert balance>=Decimal("-.00001")
    assert min(t for t,_,_ in events["RAW"])>=5
    due={r["order_id"]:r for r in plan["order_deadlines"]}
    assert len(due)==2 and all(r["status"]=="on_time" for r in due.values()),due
    for oid,r in due.items():
        end=max(float(x["end_min"]) for x in rows if str(x["order"])==oid and not x.get("is_setup") and x.get("phase")!="setup")
        assert abs(end-float(r["completion_min"]))<1e-4
        assert end<=(datetime.datetime.fromisoformat(orders[oid]["ship_by"])-base).total_seconds()/60+1e-4
    print("RESOURCE_INTEGRITY_REAL_WORKER_PASS",json.dumps({"orders":len(totals),"stages":len(ops),"batches":len(batches),"operations":len(rows),"deadlines_on_time":2,"staff_idle":idle,"machine_idle":machine_idle}),flush=True)

def run(qa,baseline=False):
    import secrets,time
    qa.COOKIE=""
    status,data=qa.call("/api/auth/register","POST",{"email":"integrity-"+uuid.uuid4().hex+"@liftorbit.invalid","password":secrets.token_urlsafe(32),"company":"Disposable integrity QA"})
    assert status==200 and data.get("ok") and qa.COOKIE
    project="integrity-"+uuid.uuid4().hex;m=model();running=False
    if baseline:
        # Use the same seven-stage workload with internally consistent recipe
        # fields, so the existing runtime can establish baseline feasibility.
        # The post-install acceptance retains intentionally stale duplicates.
        m=pi_normalize(m)
    try:
        status,data=qa.call("/api/db-storage","POST",{"storage":{"prodplan.projects.v2":json.dumps([{"id":project,"name":"Synthetic integrity QA","model":m,"revision":1}]),"prodplan.project.active.v2":project}})
        assert status==200 and data.get("ok")
        status,data=qa.call("/api/plan","POST",{"generations":6,"population":6,"seed":1729,"priority_order":["deadlines","duration","cycles","wait","idle"],"objective":"duration","continue":False,"__pp_async_start":True})
        assert status==202 and data.get("started"),(status,data.get("error"))
        running=True;deadline=time.monotonic()+210
        while time.monotonic()<deadline:
            status,data=qa.call("/api/plan-progress")
            assert status==200
            running=bool(data.get("running"))
            if not running and data.get("success"):
                if baseline:
                    plan=data["result"]
                    assert plan.get("valid") is True and not plan.get("partial")
                    rows=[x for x in plan.get("operations") or [] if not x.get("is_setup") and x.get("phase")!="setup"]
                    assert {str(x["order"]) for x in rows}=={str(o["id"]) for o in m["orders"]}
                    assert {str(x["operation_id"]) for x in rows}=={str(op["id"]) for op in m["technical_processes"][0]["operations"]}
                    equipment={str(e["id"]):e for e in m["equipment"]}
                    orders={str(o["id"]):o for o in m["orders"]}
                    lanes=collections.defaultdict(list)
                    setup_fields=set()
                    for row in plan["operations"]:
                        for eid in row.get("equipment_ids") or []:
                            lanes[str(eid)].append(row)
                        if row.get("is_setup") or row.get("phase")=="setup":
                            setup_fields.add(row.get("setup_parameter"))
                    assert setup_fields=={r["setup_parameter"] for r in m["setup_rules"]},setup_fields
                    pi_setup_check(m,equipment,orders,lanes)
                    print("RESOURCE_INTEGRITY_BASELINE_ALL_SETUP_TRANSITIONS_PASS",len(plan["operations"])-len(rows),flush=True)
                    print("RESOURCE_INTEGRITY_BASELINE_SEVEN_STAGE_PASS",len(rows),flush=True)
                else:
                    verify(m,data["result"])
                return
            if not running and data.get("phase") in ("failed","cancelled","interrupted","timed_out","stale","invalid"):
                raise AssertionError(("integrity worker terminal",data.get("phase"),str(data.get("error"))[:180]))
            time.sleep(.75)
        raise AssertionError("integrity worker acceptance timed out")
    finally:
        if running:qa.call("/api/optimizer-stop","POST",{})
        qa.call("/api/auth/logout","POST",{})


if __name__=="__main__":
    import importlib.util
    from pathlib import Path
    p=Path(__file__).resolve().parents[1]/"batch-quantity-precision-20261202"/"live.py"
    spec=importlib.util.spec_from_file_location("qa",p)
    qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
    run(qa,baseline=True)
