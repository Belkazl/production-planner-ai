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
    priority=["cycles","wait","deadlines","idle","duration"]
    status,data=qa.call("/api/plan","POST",{"priority_order":["duration"]*5,"generations":3,"population":6,"continue":False,"__pp_async_start":True})
    assert status==422 and data.get("error")=="invalid_ga_priority_order",("invalid order",status,data.get("error"))
    status,data=qa.call("/api/plan","POST",{"generations":20,"population":8,"seed":123,"objective":"duration","priority_order":priority,"continue":False,"__pp_async_start":True})
    assert status==202 and data.get("started"),("start",status,data.get("error"))
    running=True
    seen=[]
    displayed=[]
    seen_seq=0
    result=None
    for _ in range(240):
        status,data=qa.call("/api/plan-progress")
        assert status==200,("progress",status)
        if data.get("running"):
            raw=data.get("candidate_metrics") or {}
            v=metrics(raw.get("metrics") or raw)
            if v:
                # Current candidates are display-only; best-plan selection is verified independently.
                assert raw.get("optimization_priorities")==priority,("live priority",raw.get("optimization_priorities"))
                assert raw.get("ship_by")=={"total":2,"on_time":2,"late":0,"not_planned":0},("shipment KPI",raw.get("ship_by"))
                sequence=raw.get("sequence")
                assert isinstance(sequence,int) and sequence>=seen_seq and sequence>0,("metric sequence",sequence)
                seen_seq=sequence
                displayed.append(v)
                if raw.get("verified_best") is True:seen.append(v)
            # The public progress endpoint can intentionally expose only the
            # current display packet. Inspect full best plans independently.
            best=data.get("best_preview") or data.get("best")
            if isinstance(best,dict) and best.get("valid") is True and not best.get("partial") and best.get("operations"):
                assert best.get("integrity_version")=="resource-integrity-v1"
                best_metrics=metrics(best)
                assert best_metrics is not None
                seen.append(best_metrics)
        running=bool(data.get("running"))
        if not running and data.get("success"):
            result=data.get("result")
            break
        if not running and data.get("phase") in ("failed","cancelled","interrupted","timed_out","stale","invalid"):
            raise AssertionError(("terminal",data.get("phase"),str(data.get("error"))[:180]))
        time.sleep(.5)
    assert isinstance(result,dict) and result.get("valid") is True and result.get("operations"),"valid terminal plan required"
    assert result.get("optimization_priorities")==priority,("result priority",result.get("optimization_priorities"))
    final=metrics(result)
    assert final is not None,"terminal KPI contract missing"
    # A metrics-only candidate is never used as a schedule. The completed
    # plan must retain the actual operations, and a repeated terminal poll
    # must return that same complete result.
    status,stored=qa.call("/api/plan-progress")
    assert status==200 and stored.get("success") and metrics(stored.get("result"))==final
    assert stored["result"]["operations"]==result["operations"]
    assert displayed,"no current candidate metrics captured"
    assert result.get("integrity_version")=="resource-integrity-v1","terminal result must pass the new integrity checker"
    assert isinstance(result.get("input_model"),dict),"terminal model snapshot missing"
    # The exact staged native worker checkpoint selector is already replayed
    # by test.py. Do not rank the terminal plan against display-only candidates.
    print("PP_PRIORITY_DISPLAY_STREAM_PASS",json.dumps({"display_packets":len(displayed),"public_verified_checkpoints":len(seen),"last_sequence":seen_seq}),flush=True)
    import math
    def rank(v,order):
        aliases={"duration":"duration_minutes","cycles":"batch_count","wait":"operator_wait_minutes","idle":"machine_idle_minutes"}
        return tuple(0 if k=="deadlines" else int(v[aliases[k]]) if k=="cycles" else math.floor(v[aliases[k]]*100+.5) for k in order)
    assert all(rank(final,priority)<=rank(v,priority) for v in seen),("terminal rank worse",final,seen)
    # Continue under a different order with the previous complete batch genome
    # as a seed. Its score must be recomputed under the new priorities.
    second=["wait","idle","duration","cycles","deadlines"]
    # Read the native continuation envelope, not an optional top-level field.
    resume=result.get("resume_state") or {}
    genome=resume.get("batch_genome") or result.get("batch_genome")
    assert isinstance(genome,dict),("missing exact continuation seed",resume.get("version"),sorted(result.keys()))
    assert genome.get("order_sequence")==resume.get("order_sequence")
    assert len(genome.get("partitions",[]))==len(m["orders"])
    seed={"batch_genome":genome,"order_sequence":genome["order_sequence"]}
    status,data=qa.call("/api/plan","POST",{"generations":6,"population":6,"seed":456,"objective":"duration","priority_order":second,
        "continue":True,"resume_plan":seed,"__pp_async_start":True})
    assert status==202 and data.get("started"),("continue",status,data.get("error"))
    running=True
    newer=None
    for _ in range(240):
        status,data=qa.call("/api/plan-progress")
        assert status==200,("continue progress",status)
        if data.get("running"):
            raw=data.get("candidate_metrics") or {}
            if raw.get("verified_best") is True:
                assert raw.get("optimization_priorities")==second
        running=bool(data.get("running"))
        if not running and data.get("success"):
            newer=data.get("result")
            break
        if not running and data.get("phase") in ("failed","cancelled","interrupted","timed_out","stale","invalid"):
            raise AssertionError(("continue terminal",data.get("phase"),str(data.get("error"))[:180]))
        time.sleep(.5)
    assert newer and newer.get("valid") is True and newer.get("optimization_priorities")==second
    assert newer.get("integrity_version")=="resource-integrity-v1" and isinstance(newer.get("input_model"),dict)
    assert rank(metrics(newer),second)<=rank(final,second),("continuation lost prior plan under new priority",final,metrics(newer))
    print("PP_PRIORITY_REAL_WORKER_AND_CHANGED_ORDER_CONTINUE_PASS",json.dumps({"observed_candidates":len(displayed),"observed_verified_checkpoints":len(seen),"final":final,"same_complete_plan_on_repeat_poll":True}),flush=True)
finally:
    if running:qa.call("/api/optimizer-stop","POST",{})
    qa.call("/api/auth/logout","POST",{})

# Exercise the new constraints in an actual seven-stage calculation.
from integrity_live import run as run_integrity_acceptance
run_integrity_acceptance(qa)
