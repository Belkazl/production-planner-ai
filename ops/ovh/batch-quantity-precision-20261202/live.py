#!/usr/bin/env python3
"""Real OVH worker regression using disposable QA accounts only."""
import json,os,secrets,time,urllib.error,urllib.request,uuid
from decimal import Decimal
BASE=os.getenv("PP_QA_BASE","https://app.liftorbit.app")
COOKIE=""
def call(path,method="GET",body=None):
    global COOKIE
    headers={"Origin":BASE,"Sec-Fetch-Site":"same-origin","Accept":"application/json"}
    if COOKIE:headers["Cookie"]=COOKIE
    if body is not None:headers["Content-Type"]="application/json"
    req=urllib.request.Request(BASE+path,method=method,headers=headers,data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req,timeout=40) as r:
            status=r.status;data=r.read(8_000_000)
            if path=="/api/auth/register":COOKIE=(r.headers.get("set-cookie") or "").split(";")[0]
    except urllib.error.HTTPError as ex:
        status=ex.code;data=ex.read(8_000_000)
    try:return status,json.loads(data)
    except ValueError:return status,{}
def req(kind,id):
    return {"resource_type":kind,"resource_ref":id,"resource_refs":[id],"match_mode":"specific","quantity":1}
def model(qty,unit,cap):
    equipment=[
        {"id":"E1","name":"Synthetic throughput equipment","kind":"pressing","capacity":cap,"capacity_unit":unit,"timing_profile":{"timing_mode":"throughput","throughput_per_hour":600}},
        {"id":"E2","name":"Synthetic drying equipment","kind":"drying","capacity":cap,"capacity_unit":unit,"timing_profile":{"timing_mode":"fixed","duration_min":5}}
    ]
    return {"scheduler_mode":"resource","quantity_unit":unit,"start":"2026-12-02T08:00:00",
       "equipment":equipment,"autoclaves":equipment,
       "orders":[{"id":"QA","quantity":qty,"area":qty,"unit":unit,"technical_process_id":"TP"}],
       "technical_processes":[{"id":"TP","name":"Synthetic precision process","operations":[
        {"id":"OP1","name":"Throughput","sequence":1,"duration_min":1,"resource_requirements":[req("equipment","E1"),req("employee","EMP")]},
        {"id":"OP2","name":"Drying","sequence":2,"duration_min":5,"resource_requirements":[req("equipment","E2"),req("employee","EMP")]}
       ]}],"employees":[{"id":"EMP","name":"QA operator","role":"operator","shift":"day"}],
       "shifts":{"day":[["08:00","12:00"],["13:00","17:00"]]},"materials":[],"setup_rules":[],"constraints":[]}
def test(qty,unit,cap,scale):
    global COOKIE
    COOKIE=""
    status,data=call("/api/auth/register","POST",{"email":"batch-precision-"+uuid.uuid4().hex+"@liftorbit.invalid","password":secrets.token_urlsafe(32),"company":"Disposable quantity precision QA"})
    assert status==200 and data.get("ok") and COOKIE,("register",status)
    project="batch-precision-"+uuid.uuid4().hex
    m=model(qty,unit,cap)
    storage={"prodplan.projects.v2":json.dumps([{"id":project,"name":"Quantity precision synthetic QA","model":m,"revision":1}]),"prodplan.project.active.v2":project}
    status,data=call("/api/db-storage","POST",{"storage":storage})
    assert status==200 and data.get("ok"),("store",status)
    status,data=call("/api/model")
    canonical=data.get("model") or {}
    assert status==200 and len(canonical.get("orders") or [])==1,("canonical",status)
    assert Decimal(str(canonical["orders"][0].get("quantity",canonical["orders"][0].get("area"))))==Decimal(str(qty)),"canonical order volume changed"
    status,data=call("/api/plan","POST",{"generations":3,"population":6,"seed":123,"objective":"duration","continue":False,"__pp_async_start":True})
    assert status==202 and data.get("started"),("start",status,data.get("error"))
    running=True
    try:
        result=None
        for _ in range(120):
            time.sleep(1)
            status,data=call("/api/plan-progress")
            assert status==200,("progress",status)
            running=bool(data.get("running"))
            if not running and data.get("success"):
                result=data.get("result")
                break
            if not running and data.get("phase") in ("failed","cancelled","interrupted","timed_out","stale","invalid"):
                raise AssertionError(("terminal",data.get("phase"),str(data.get("error"))[:180]))
        assert isinstance(result,dict) and result.get("valid") is True,"worker did not produce valid plan"
        rows=[r for r in (result.get("generic_operations") or result.get("operations") or []) if not r.get("is_setup") and r.get("phase")!="setup"]
        totals={};by_batch={};n=0
        for r in rows:
            assert str(r.get("order"))=="QA","foreign order"
            op=str(r.get("operation_id") or r.get("id"))
            assert op in ("OP1","OP2"),("unexpected operation",op)
            q=Decimal(str(r.get("batch_quantity",r.get("quantity",r.get("area")))))
            assert q>0 and q<=Decimal(str(cap)),("capacity",str(q),cap)
            ticks=q*scale
            assert ticks==ticks.to_integral_value(),("not quantized",str(q),unit)
            totals[op]=totals.get(op,Decimal(0))+q
            bi=str(r.get("batch",r.get("batch_index",r.get("batch_id"))))
            key=(op,bi)
            assert key not in by_batch,("duplicate batch operation",key)
            by_batch[key]=q;n+=1
            if op=="OP1":
                duration=float(r["end_min"])-float(r["start_min"])
                assert abs(duration-float(q)/10)<1e-5,("throughput must use rounded batch quantity",duration,str(q))
        assert totals=={"OP1":Decimal(str(qty)),"OP2":Decimal(str(qty))},("volume conservation",str(totals))
        first={b:q for (op,b),q in by_batch.items() if op=="OP1"}
        second={b:q for (op,b),q in by_batch.items() if op=="OP2"}
        assert first==second and len(first)>=3,"all stages must use the same positive batch quantity"
        assert any(q%1!=0 for q in first.values()) if scale==100 else all(q%1==0 for q in first.values())
        for r in rows:
            if r.get("batch_count") is not None:
                assert int(r["batch_count"])==len(first),("stale batch count",r["batch_count"],len(first))
        batches=result.get("batches") or []
        if batches:
            assert sum(Decimal(str(b.get("quantity",b.get("area")))) for b in batches)==Decimal(str(qty)),"batch records conserve volume"
            assert all((Decimal(str(b.get("quantity",b.get("area"))))*scale)%1==0 for b in batches),"batch records have correct precision"
        print("BATCH_PRECISION_REAL_WORKER_PASS",json.dumps({"unit":unit,"order_quantity":qty,"batches":list(map(str,first.values())),"operations":n,"total_exact":True,"throughput_uses_rounded_quantity":True}),flush=True)
    finally:
        if running:
            call("/api/optimizer-stop","POST",{})
        call("/api/auth/logout","POST",{})
if __name__=="__main__":
    test(600.01,"m2",191.80102925370937,100)
    test(401,"pcs",191.80102925370937,1)
    print("BATCH_PRECISION_LIVE_ACCEPTANCE_PASS",flush=True)
