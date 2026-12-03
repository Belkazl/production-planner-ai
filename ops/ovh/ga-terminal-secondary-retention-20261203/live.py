"""Check a real isolated worker run and the persisted terminal result."""
import importlib.util, json, secrets, time, uuid
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'ga-worker-secondary-tiebreak-20261203'))
from selection import _pp_joint_secondary_prefers as prefer
p=Path(__file__).resolve().parents[1]/"batch-quantity-precision-20261202"/"live.py"
spec=importlib.util.spec_from_file_location("qa",p)
qa=importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
keys=("duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes")
def metrics(plan):
    if not isinstance(plan,dict):return None
    try:
        values={k:float(plan[k]) for k in keys}
        return values if all(0<=v<float("inf") for v in values.values()) else None
    except (KeyError,ValueError,TypeError):return None
status,data=qa.call("/api/auth/register","POST",{"email":"ga-secondary-"+uuid.uuid4().hex+"@liftorbit.invalid","password":secrets.token_urlsafe(32),"company":"Disposable secondary objective QA"})
assert status==200 and data.get("ok") and qa.COOKIE,("registration",status)
project="ga-secondary-"+uuid.uuid4().hex
m=qa.model(81.25,"m2",40.0)
for i,q in [(2,62.5),(3,47.25),(4,95.75),(5,112.5),(6,84.25)]:
    m["orders"].append(dict(m["orders"][0],id="QA"+str(i),quantity=q,area=q))
m["orders"][0]["ship_by"]="2026-12-10T08:00"
m["orders"][1]["ship_by"]="2026-12-10T10:30"
status,data=qa.call("/api/db-storage","POST",{"storage":{"prodplan.projects.v2":json.dumps([{"id":project,"name":"Secondary objective synthetic QA","model":m,"revision":1}]),"prodplan.project.active.v2":project}})
assert status==200 and data.get("ok"),("store",status)
status,data=qa.call("/api/model")
assert status==200 and len((data.get("model") or {}).get("orders") or [])==6,("model",status)
running=False
try:
    status,data=qa.call("/api/plan","POST",{"generations":20,"population":8,"seed":123,"objective":"duration","continue":False,"__pp_async_start":True})
    assert status==202 and data.get("started"),("start",status,data.get("error"))
    running=True
    seen=[]
    seen_seq=0
    result=None
    for _ in range(240):
        status,data=qa.call("/api/plan-progress")
        assert status==200,("progress",status)
        if data.get("running"):
            raw=data.get("candidate_metrics") or {}
            v=metrics(raw.get("metrics") or raw)
            if v:
                assert raw.get("verified_best") is True, "unverified candidate KPI leaked"
                assert raw.get("ship_by")=={"total":2,"on_time":2,"late":0,"not_planned":0},("shipment KPI",raw.get("ship_by"))
                sequence=raw.get("sequence")
                assert isinstance(sequence,int) and sequence>=seen_seq and sequence>0,("metric sequence",sequence)
                seen_seq=sequence
                seen.append(v)
        running=bool(data.get("running"))
        if not running and data.get("success"):
            result=data.get("result")
            break
        if not running and data.get("phase") in ("failed","cancelled","interrupted","timed_out","stale","invalid"):
            raise AssertionError(("terminal",data.get("phase"),str(data.get("error"))[:180]))
        time.sleep(.5)
    assert isinstance(result,dict) and result.get("valid") is True and result.get("operations"),"valid terminal plan required"
    final=metrics(result)
    assert final is not None,"terminal KPI contract missing"
    # A metrics-only candidate is never used as a schedule. The completed
    # plan must retain the actual operations, and a repeated terminal poll
    # must return that same complete result.
    status,stored=qa.call("/api/plan-progress")
    assert status==200 and stored.get("success") and metrics(stored.get("result"))==final
    assert stored["result"]["operations"]==result["operations"]
    assert len(seen)>0,"no actual intermediate metrics captured; cannot pass the live regression"
    for v in seen:
        if abs(v["duration_minutes"]-final["duration_minutes"])<=.01:
            assert not prefer("duration",(v["duration_minutes"],),v,(final["duration_minutes"],),final,lambda p:()),("displayed candidate dominates terminal plan",v,final)
    print("GA_TERMINAL_SECONDARY_REAL_METRIC_STREAM_PASS",json.dumps({"observed_candidates":len(seen),"final":final,"same_complete_plan_on_repeat_poll":True}),flush=True)
finally:
    if running:qa.call("/api/optimizer-stop","POST",{})
    qa.call("/api/auth/logout","POST",{})
