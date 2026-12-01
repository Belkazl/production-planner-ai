"""Replace the native setup pass's blind global shift with calendar placement.

The existing native function remains responsible for matching setup rules and
constructing setup rows. This change replaces only the timing mechanism, before
the candidate reaches any feasibility check, scoring, progress or finalization.
Load in the operation-pause helper namespace.
"""
from collections import defaultdict
from datetime import datetime, timedelta


def _setup_row_key(row):
    return (str(row.get("order")),str(row.get("batch_id") or row.get("batch")),
            str(row.get("operation_id")))


def _setup_resource_ids(row,field):
    value=row.get(field) or []
    if not isinstance(value,(list,tuple)):
        raise _setup_calendar_error()
    return list(dict.fromkeys(value))


def _setup_material_items(row):
    for item in row.get("materials") or []:
        if isinstance(item,dict):
            mid=item.get("id",item.get("material_id"))
            amount=item.get("quantity",item.get("amount"))
        elif isinstance(item,(tuple,list)) and len(item)>=2:
            mid,amount=item[:2]
            if len(item)>=3 and item[2] is False:
                continue
        else:
            raise _setup_calendar_error()
        if mid is None or amount is None:
            raise _setup_calendar_error()
        amount=_n(amount)
        if amount<0:raise _setup_calendar_error()
        if amount>EPS:yield str(mid),amount


def _setup_external_reservations(ctx,base):
    # Preserve reservations not made by this candidate. The original native
    # context holds exact full-operation envelopes, including breaks.
    result={}
    for ledger,field in (("emp_busy","employee_ids"),("eq_busy","equipment_ids")):
        old=ctx.get(ledger)
        if not isinstance(old,dict):raise _setup_calendar_error()
        remaining={rid:list(values) for rid,values in old.items()}
        for row in base:
            a,b=_n(row["start_min"]),_n(row["end_min"])
            for rid in _setup_resource_ids(row,field):
                slots=remaining.get(rid,[])
                i=next((i for i,(s,e) in enumerate(slots)
                        if _clock_close(s,a) and _clock_close(e,b)),None)
                if i is None:
                    # Some native decoders publish a plan without retaining
                    # the corresponding busy ledger. Never erase an unknown
                    # reservation, and independently verify the new rows.
                    continue
                slots.pop(i)
        result[ledger]=remaining
    return result


def _setup_move_materials(ctx,base,rows):
    source=ctx.get("consumptions")
    if not isinstance(source,dict):raise _setup_calendar_error()
    moved=defaultdict(list)
    for old,new in zip(base,rows):
        for mid,amount in _setup_material_items(old):
            if _n(new["start_min"])<_n(old["start_min"])-CLOCK_EPS:
                raise _setup_calendar_error()
            moved[mid].append((_n(old["start_min"]),amount,_n(new["start_min"])))
    result={}
    for rid,events in source.items():
        pending=list(moved.get(str(rid),[]))
        out=[]
        for item in events:
            if not isinstance(item,(list,tuple)) or len(item)<2:
                raise _setup_calendar_error()
            start,quantity=map(_n,item[:2])
            i=next((i for i,(a,q,b) in enumerate(pending)
                    if _clock_close(a,start) and _close(q,quantity)),None)
            if i is None:
                # A pre-existing transaction is kept at its original time.
                out.append(item)
                continue
            _,_,end=pending.pop(i)
            converted=[end,*item[1:]]
            out.append(tuple(converted) if isinstance(item,tuple) else converted)
        result[rid]=sorted(out,key=lambda item:float(item[0]))
    return result


def _setup_map_offset(old,intervals,value):
    a,b=map(_n,(old["start_min"],old["end_min"]))
    value=_n(value)
    if _clock_close(value,a):return intervals[0][0]
    if _clock_close(value,b):return intervals[-1][1]
    if not a-CLOCK_EPS<=value<=b+CLOCK_EPS:
        raise _setup_calendar_error()
    old_intervals=verified_staff_work_intervals(old) if old.get("work_intervals") else [(a,b)]
    offset=0
    for s,e in old_intervals:
        if value<s-CLOCK_EPS:
            raise _setup_calendar_error()
        if value<=e+CLOCK_EPS:
            offset+=max(0,min(value,e)-s)
            break
        offset+=e-s
    for s,e in intervals:
        if offset<=e-s+CLOCK_EPS:
            return min(e,s+offset)
        offset-=e-s
    raise _setup_calendar_error()


def _setup_write_times(row,old,intervals,work,model):
    # Preserve any existing subphase's position within actual working time.
    for field in ("process_start_min","process_end_min","finish_min",
                  "setup_start_min","setup_end_min","load_start_min","load_end_min",
                  "unload_start_min","unload_end_min"):
        if old.get(field) is not None:
            row[field]=_setup_map_offset(old,intervals,old[field])
    setup_apply_work_intervals(row,intervals,work)
    for field,minute in (("start",row["start_min"]),("end",row["end_min"]),("finish",row["end_min"])):
        if isinstance(old.get(field),str):
            origin=datetime.fromisoformat(model["start"])
            row[field]=(origin+timedelta(minutes=minute)).isoformat()
    return row


def _setup_calendar_ready(view,free,ready,eids,qids):
    return max([_n(ready),0]+[free.get(("emp_busy",rid),0) for rid in eids]+
               [free.get(("eq_busy",rid),0) for rid in qids])


def _setup_calendar_reserve(view,free,intervals,eids,qids):
    a,b=intervals[0][0],intervals[-1][1]
    for ledger,ids in (("emp_busy",eids),("eq_busy",qids)):
        for rid in ids:
            free[(ledger,rid)]=b
            view[ledger].setdefault(rid,[]).append((a,b))


def _setup_staff_for_rule(model,rule,row):
    existing=_setup_resource_ids(row,"employee_ids")
    count=_n(rule.get("employee_count") or len(existing))
    if count<0 or int(count)!=count:
        raise _setup_calendar_error()
    count=int(count)
    if existing:
        if len(existing)!=count:
            raise _setup_calendar_error()
        return [existing]
    if count==0:return [[]]
    # The native rule owns the staffing requirement. Only choose from the
    # declared matching staff, not an arbitrary person with an empty slot.
    ref=str(rule.get("employee_ref") or "").strip()
    staff=[]
    for person in model.get("employees") or []:
        rid=str(person.get("id"))
        if ref.lower().startswith("role:"):
            if str(person.get("role") or "").casefold()!=ref[5:].strip().casefold():continue
        elif ref and ref not in (rid,str(person.get("name"))):
            continue
        staff.append(rid)
    if len(staff)<count:
        raise _setup_calendar_error()
    from itertools import combinations
    import math
    if math.comb(len(staff),count)>1024:
        # Keep the original constraint, rather than silently truncating a
        # resource search and pretending it has no feasible assignment.
        raise _setup_calendar_error()
    return [list(pick) for pick in combinations(staff,count)]


def _setup_place_transition(view,free,model,row,rule,duration):
    qids=_setup_resource_ids(row,"equipment_ids")
    if not qids:raise _setup_calendar_error()
    candidates=[]
    for eids in _setup_staff_for_rule(model,rule,row):
        ready=_setup_calendar_ready(view,free,0,eids,qids)
        try:
            intervals=setup_calendar_slot(view,model,ready,duration,eids,qids,False)
        except Exception as error:
            if type(error).__name__!="PinConstraintError":raise
            continue
        candidates.append((intervals[-1][1],intervals[0][0],tuple(map(str,eids)),intervals,eids))
    if not candidates:raise _setup_calendar_error()
    _,_,_,intervals,eids=min(candidates)
    old=dict(row)
    old["duration_min"]=duration
    # The native transition row defines exact rule duration; its former
    # temporary layout is not a resource reservation.
    row["employee_ids"]=eids
    _setup_write_times(row,old,intervals,duration,model)
    if isinstance(row.get("resources"),list):
        resource_rows=[r for r in row["resources"] if r.get("resource_type")!="employee"]
        people={str(p["id"]):p for p in model.get("employees",[])}
        resource_rows.extend({"resource_type":"employee","id":rid,
                              "name":people.get(str(rid),{}).get("name",rid)} for rid in eids)
        row["resources"]=resource_rows
    _setup_calendar_reserve(view,free,intervals,eids,qids)


def place_native_setup_calendar(model,sim,ordered,setups,bindings):
    """Place all operations once in their original native resource order.

    Each transition has its original native setup rule and target operation.
    No extra optimization, order change, batch split or post-score reschedule.
    """
    if not setups:return
    if len(bindings)!=len(setups):raise _setup_calendar_error()
    if any(row.get("manual_locked") for row in ordered):
        raise _setup_calendar_error()
    ctx=sim.get("ctx")
    if not isinstance(ctx,dict):raise _setup_calendar_error()
    base=[deepcopy(row) for row in ordered]
    if len({_setup_row_key(r) for r in base})!=len(base):
        raise _setup_calendar_error()
    by_target=defaultdict(list)
    for setup_row,target,rule,duration in bindings:
        by_target[id(target)].append((setup_row,rule,_n(duration)))
    view=setup_calendar_context(sim,model)
    view.update(_setup_external_reservations(ctx,base))
    free={}
    batch_history=defaultdict(list)
    wait=0.0
    for row,old in zip(ordered,base):
        work=setup_production_work(old)
        eids=_setup_resource_ids(row,"employee_ids")
        qids=_setup_resource_ids(row,"equipment_ids")
        key=_setup_row_key(row)[:2]
        seq=_n(row.get("sequence",0))
        batch_ready=0.0
        for prev_seq,prev_old,prev_end,parallel in batch_history[key]:
            if prev_seq<seq and (not parallel or prev_old<=_n(old["start_min"])+CLOCK_EPS):
                batch_ready=max(batch_ready,prev_end)
        for transition,rule,duration in by_target.get(id(row),[]):
            _setup_place_transition(view,free,model,transition,rule,duration)
        ready=_setup_calendar_ready(view,free,batch_ready,eids,qids)
        intervals=setup_production_slot(view,model,old,ready,work,eids,qids)
        _setup_write_times(row,old,intervals,work,model)
        _setup_calendar_reserve(view,free,intervals,eids,qids)
        op=_operation_from_model(row,model)
        batch_history[key].append((seq,_n(old["end_min"]),row["end_min"],
                                  bool(op and op.get("parallel_allowed"))))
        wait+=max(0,row["start_min"]-batch_ready)
    ctx["consumptions"]=_setup_move_materials(ctx,base,ordered)
    ctx["emp_busy"]=view["emp_busy"]
    ctx["eq_busy"]=view["eq_busy"]
    makespan=max([0]+[float(r["end_min"]) for r in ordered+setups])
    machines=model.get("equipment") or model.get("autoclaves") or []
    occupied=sum(float(r.get("work_duration_min",r["end_min"]-r["start_min"]))
                 for r in ordered+setups for _ in r.get("equipment_ids") or [])
    sim["duration_minutes"]=makespan
    sim["fitness"]=makespan
    sim["operator_wait_minutes"]=wait
    sim["machine_idle_minutes"]=max(0,makespan*len(machines)-occupied)


def patch_native_setup_function(node):
    """Remove only the proven blind global-shift loop and retain rule discovery."""
    if node.name!="_pp_setup_generic_apply" or [a.arg for a in node.args.args]!=["model","sim"]:
        raise RuntimeError("native_setup_calendar_signature")
    def is_subscript(node,key):
        return (isinstance(node,ast.Subscript) and isinstance(node.value,ast.Name)
                and node.value.id=="x" and isinstance(node.slice,ast.Constant)
                and node.slice.value==key)
    loops=[]
    appends=[]
    for parent in ast.walk(node):
        for field,body in ast.iter_fields(parent):
            if not isinstance(body,list):continue
            for index,stmt in enumerate(body):
                if (isinstance(stmt,ast.For) and isinstance(stmt.target,ast.Name)
                        and stmt.target.id=="x" and isinstance(stmt.iter,ast.Name)
                        and stmt.iter.id=="rows"):
                    assigned={key for key in ("start_min","end_min") if any(
                        isinstance(a,ast.Assign) and any(is_subscript(t,key) for t in a.targets)
                        and any(isinstance(v,ast.Name) and v.id=="shift" for v in ast.walk(a.value))
                        for a in ast.walk(stmt))}
                    if assigned=={"start_min","end_min"}:loops.append((body,index))
                if (isinstance(stmt,ast.Expr) and isinstance(stmt.value,ast.Call)
                        and isinstance(stmt.value.func,ast.Attribute)
                        and isinstance(stmt.value.func.value,ast.Name)
                        and stmt.value.func.value.id=="setups" and stmt.value.func.attr=="append"
                        and len(stmt.value.args)==1 and isinstance(stmt.value.args[0],ast.Dict)):
                    appends.append((body,index))
    if len(loops)!=1 or len(appends)!=1:
        raise RuntimeError("native_setup_calendar_shift_or_transition_contract")
    loop_body,loop_i=loops[0]
    loop_body[loop_i]=ast.copy_location(ast.Pass(),loop_body[loop_i])
    append_body,append_i=appends[0]
    append_body[append_i+1:append_i+1]=ast.parse("_pp_setup_bindings.append((setups[-1],row,rule,dur))").body
    batch_indices=[i for i,s in enumerate(node.body) if isinstance(s,ast.For)
                   and isinstance(s.target,ast.Name) and s.target.id=="b"
                   and any(isinstance(c,ast.Constant) and c.value=="batches" for c in ast.walk(s.iter))]
    if len(batch_indices)!=1:
        raise RuntimeError("native_setup_calendar_batch_contract")
    i=batch_indices[0]
    node.body[i:i]=ast.parse("if setups:\n    _pp_place_native_setup_calendar(model,sim,ordered,setups,_pp_setup_bindings)").body
    node.body[0:0]=ast.parse("_pp_setup_bindings=[]").body
    return ast.fix_missing_locations(node)


def install_native_setup_calendar(ga,source_path,pins=None):
    if pins:
        # Existing locked-plan path stays unchanged until the dedicated pin
        # and continuation regressions can prove the new setup placement.
        return False
    old=ga.get("_pp_setup_generic_apply")
    if not callable(old):
        raise RuntimeError("native_setup_calendar_missing")
    if ga.get("_pp_setup_calendar_installed") is True:return True
    nodes=list(_native_nodes(source_path,{"_pp_setup_generic_apply"}))
    exact=_exact_node(old,nodes)
    patched=patch_native_setup_function(exact)
    ga["_pp_place_native_setup_calendar"]=place_native_setup_calendar
    ga["_pp_setup_generic_apply"]=_compile_function(patched,ga)
    ga["_pp_setup_calendar_installed"]=True
    return True
