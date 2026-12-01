"""One native production operation with working time and calendar pauses.

The native allocator receives the full order, full duration and full materials once.
Only disposable resource calendars are compressed for a candidate. The original
batch, order and operation identity are never split.
"""
import ast
import base64
import dis
import bisect
import gzip
import math
import os
import types
from copy import deepcopy
from pathlib import Path

EPS=1e-8
CLOCK_EPS=2e-6
LEDGERS=("emp_busy","eq_busy","consumptions")
DISCRETE={"pcs","pc","piece","pieces","unit","units","шт"}


def _n(value):
    x=float(value)
    if not math.isfinite(x):
        raise ValueError("invalid operation quantity or time")
    return x


def _close(a,b):
    return math.isclose(_n(a),_n(b),rel_tol=1e-8,abs_tol=1e-7)


def _qty(order):
    return _n(order.get("quantity",order.get("area",order.get("batch_quantity"))))


def _copy_context(ctx):
    clone=dict(ctx)
    for key in LEDGERS:
        if not isinstance(ctx.get(key),dict):
            raise ValueError("native reservation ledger changed")
        clone[key]={rid:list(intervals) for rid,intervals in ctx[key].items()}
    return clone


def _commit(ctx,trial):
    for key in LEDGERS:
        ctx[key].clear()
        ctx[key].update(trial[key])


def _machine_map(ctx):
    eq=ctx.get("equipment") or []
    return {str(e["id"]):e for e in (eq.values() if isinstance(eq,dict) else eq)}


def _policy(op):
    if "allow_interrupt" in op:
        return op["allow_interrupt"] is True
    if op.get("allow_split") is True:
        return True
    # Product partitioning is independent of working-time pauses.
    # The explicit allow_interrupt flag is the authoritative opt-out.
    # Existing processes without a split flag keep a conservative migration
    # default for quantity-based packing and quality sorting only. All other
    # operations may opt in explicitly; timing calculation mode alone never
    # determines whether a work operation may pause.
    return str(op.get("id","")).upper() in {"OP_PACK","PACK_OP","OP_SORT","SORT_OP"} or str(op.get("name","")).strip().casefold() in {"packaging","packing","упаковка","qa packing","sorting","sorting and quality control","quality control","сортировка и контроль","сортировка","контроль качества","qa sorting"}


def _setup_parameter(order,key):
    for field in ("parameters","production_parameters"):
        values=order.get(field) or {}
        if isinstance(values,dict) and values.get(key) is not None:
            return str(values[key]).strip()
    value=order.get(key)
    return None if value is None else str(value).strip()


def _machine_setup_rules(ctx,op,eids,qid):
    """Recognize the setup engine's equipment selector and state contract.

    Unknown rule schemas affecting the operation are not guessed at.
    """
    rules=(ctx.get("model") or {}).get("setup_rules") or []
    eq=_machine_map(ctx).get(str(qid),{})
    kind=str(eq.get("kind") or "").strip().casefold()
    names={"*",str(qid).casefold(),str(eq.get("name") or "").strip().casefold(),kind,"kind:"+kind}
    names.discard("")
    relevant=[]
    for rule in rules:
        if not isinstance(rule,dict):
            return None
        ref=rule.get("equipment_ref")
        aliases=rule.get("equipment_ids",rule.get("equipment_id"))
        if ref is None and aliases is not None:
            refs=aliases if isinstance(aliases,(list,tuple)) else [aliases]
            if not any(str(r).strip().casefold() in names for r in refs):
                continue
            # The established transition engine uses equipment_ref, not aliases.
            return None
        if ref is None or ref=="":
            ref="*"
        if not isinstance(ref,(str,int)):
            return None
        if str(ref).strip().casefold() not in names:
            # Explicitly unrelated equipment never blocks this interval.
            continue
        if any(rule.get(key) for key in ("operation_id","operation_ids","employee_id","resource_ref","resource_refs","initial_state","initial_setup")):
            return None
        if not isinstance(rule.get("setup_parameter"),str) or not rule["setup_parameter"].strip():
            return None
        try:
            if _n(rule.get("duration_min"))<0:
                return None
        except (ValueError,TypeError):
            return None
        relevant.append(rule)
    return relevant


def _transition_without_setup(rules,previous,next_order):
    if previous is None or next_order is None:
        # The existing transition engine has no changeover before first use.
        return True
    for key in dict.fromkeys(r["setup_parameter"] for r in rules):
        old,new=_setup_parameter(previous,key),_setup_parameter(next_order,key)
        if old is None or new is None or old=="" or new=="":
            return False
        if old==new:
            continue
        chosen=None
        rank=-1
        for rule in rules:
            if rule["setup_parameter"]!=key:
                continue
            source=str(rule.get("from_state") or "*")
            target=str(rule.get("to_state") or "*")
            if source not in ("*",old) or target not in ("*",new):
                continue
            specificity=int(source!="*")+int(target!="*")
            if specificity>rank:
                chosen,rank=rule,specificity
        if chosen is None or chosen.get("forbidden") or _n(chosen["duration_min"])>EPS:
            return False
    return True


def _setup_window_safe(ctx,op,order,eids,qids,start,end,history,parts):
    """Check only the actual neighboring machine states of this candidate.

    If inserting an operation needs a positive/forbidden/unknown transition,
    leave it to the existing setup-aware scheduler. Never delete or assume a
    required setup is free. Existing reservations remain authoritative.
    """
    model=ctx.get("model") or {}
    if not model.get("setup_rules"):
        return True
    orders={str(o.get("id")):o for o in model.get("orders",[]) if isinstance(o,dict)}
    orders[str(order.get("id"))]=order
    for qid in qids:
        rules=_machine_setup_rules(ctx,op,eids,qid)
        if rules is None:
            return False
        if not rules:
            continue
        previous=None
        following=None
        before=-math.inf
        after=math.inf
        # The native ledger may contain future reservations from an earlier
        # scheduled batch. Map the immediate neighbors to actual order state.
        events=[]
        for row in history or ():
            if str(qid) not in {str(x) for x in row.get("equipment_ids",[])}:
                continue
            if row.get("is_setup") or row.get("phase")=="setup" or row.get("type")=="setup":
                continue
            row_order=orders.get(str(row.get("order",row.get("order_id"))))
            events.append((_n(row["start_min"]),_n(row["end_min"]),row_order))
        for alloc in parts:
            if str(qid) in {str(x) for x in alloc[3]}:
                events.append((_n(alloc[0]),_n(alloc[1]),order))
        for a,b in ctx["eq_busy"].get(qid,[]):
            a,b=_n(a),_n(b)
            if a<end-EPS and b>start+EPS:
                return False
            if b<=start+EPS and b>before:
                before=b
                previous=(a,b)
            elif a>=end-EPS and a<after:
                after=a
                following=(a,b)
        def state(interval):
            if interval is None:
                return True,None
            matches=[o for a,b,o in events if _close(a,interval[0]) and _close(b,interval[1])]
            if len(matches)!=1 or matches[0] is None:
                return False,None
            return True,matches[0]
        ok1,old=state(previous)
        ok2,new=state(following)
        if not ok1 or not ok2:
            return False
        # Keep any existing positive-duration state change intact; only
        # insert a candidate when both new adjacencies require no changeover.
        if not (_transition_without_setup(rules,old,new)
                and _transition_without_setup(rules,old,order)
                and _transition_without_setup(rules,order,new)):
            return False
    return True


def _merge_intervals(spans,start,end):
    out=[]
    for a,b in sorted((max(start,_n(a)),min(end,_n(b))) for a,b in spans if b>start and a<end):
        if b<=a+EPS:
            continue
        if out and a<=out[-1][1]+EPS:
            out[-1]=(out[-1][0],max(b,out[-1][1]))
        else:
            out.append((a,b))
    return out


def _intersect_intervals(left,right):
    out=[]
    i=j=0
    while i<len(left) and j<len(right):
        a,b=left[i]
        c,d=right[j]
        s,e=max(a,c),min(b,d)
        if e>s+EPS:
            out.append((s,e))
        if b<=d:
            i+=1
        else:
            j+=1
    return out


def _available_windows(ctx,eids,qids,start,end):
    """Intersect all resource calendars and remove all existing reservations.

    No assumption about time of day, number of breaks, or their duration.
    """
    if end<=start+EPS:
        return []
    free=[(start,end)]
    for rid in eids:
        spans=(ctx.get("emp_windows") or {}).get(rid)
        if spans is None:
            return []
        free=_intersect_intervals(free,_merge_intervals(spans,start,end))
    eq_cal=ctx.get("eq_windows") or {}
    for rid in qids:
        if rid in eq_cal:
            free=_intersect_intervals(free,_merge_intervals(eq_cal[rid],start,end))
    busy=[]
    for key,rids in (("emp_busy",eids),("eq_busy",qids)):
        for rid in rids:
            busy.extend(ctx[key].get(rid,[]))
    blocked=_merge_intervals(busy,start,end)
    available=[]
    j=0
    for a,b in free:
        while j<len(blocked) and blocked[j][1]<=a+EPS:
            j+=1
        cursor=a
        k=j
        while k<len(blocked) and blocked[k][0]<b-EPS:
            s,e=blocked[k]
            if s>cursor+EPS:
                available.append((cursor,min(s,b)))
            cursor=max(cursor,e)
            if cursor>=b-EPS:
                break
            k+=1
        if cursor<b-EPS:
            available.append((cursor,b))
    return available


def _calendar_end(ctx,eids,qids):
    limits=[]
    for rid in eids:
        spans=(ctx.get("emp_windows") or {}).get(rid)
        if not spans:
            raise ValueError("unknown employee availability")
        limits.append(max(_n(b) for _,b in spans))
    for rid in qids:
        spans=(ctx.get("eq_windows") or {}).get(rid)
        if spans is not None:
            if not spans:
                raise ValueError("equipment unavailable")
            limits.append(max(_n(b) for _,b in spans))
    if not limits:
        raise ValueError("unknown operation horizon")
    return min(limits)


def _consumption(allocations):
    totals={}
    for alloc in allocations:
        for mid,amount,consumable in alloc[4]:
            if consumable:
                totals[str(mid)]=totals.get(str(mid),0.0)+_n(amount)
    return totals


def _same_consumption(left,right):
    return set(left)==set(right) and all(_close(left[k],right[k]) for k in left)


def _pause_policy(op,equipment,qids):
    if not _policy(op):
        return False
    # True is explicit process-level permission. Existing packing/sorting
    # defaults remain limited to the matching physical resource types.
    if op.get("allow_interrupt") is True:
        return True
    if op.get("allow_split") is True:
        # Legacy explicit permission is retained for rate-based work.
        rate_modes={"rate","throughput","per_unit","unit_rate","units_per_hour","min_per_unit"}
        if all(str((equipment[str(r)].get("timing_profile") or {}).get("timing_mode","")).lower() in rate_modes for r in qids):
            return True
    return all(str(equipment[str(r)].get("kind","")).strip().casefold() in {"sorting","packaging"} for r in qids)


def _clock_close(a,b):
    # The native allocator rounds offsets to six decimal minutes. Tolerance
    # reconciles serialization only; never round away working time or a break.
    return abs(_n(a)-_n(b))<=CLOCK_EPS


def _reserved(ctx,eids,qids,start,end):
    return any(a<end-EPS and b>start+EPS for key,ids in
               (("emp_busy",eids),("eq_busy",qids))
               for rid in ids for a,b in ctx[key].get(rid,[]))


def _work_span_candidates(ctx,eids,qids,earliest,limit,duration,latest_start):
    windows=_available_windows(ctx,eids,qids,earliest,limit)
    for i,(start,_) in enumerate(windows):
        if start>=latest_start-EPS:
            break
        remaining=duration
        spans=[]
        for a,b in windows[i:]:
            # Calendar closures are pauses; another booked operation is not
            # a calendar closure. Keep the assigned machine configuration
            # and the operation's resources reserved until completion.
            if _reserved(ctx,eids,qids,start,a):
                break
            used=min(remaining,b-a)
            if used<=EPS:
                continue
            spans.append((a,a+used))
            remaining-=used
            if remaining<=EPS:
                yield spans
                break


def _set_virtual_window(ctx,eids,qids,start,end):
    # This view is private to ONE native allocator call. It is not the
    # actual working calendar, and it is never committed or exported.
    for field,rids in (("emp_windows",eids),("eq_windows",qids)):
        windows=ctx.get(field)
        if isinstance(windows,dict):
            ctx[field]=dict(windows)
            for rid in rids:
                if rid in windows:
                    ctx[field][rid]=[(start,end)]


def _replace_reservation(ctx,tmp,eids,qids,allocated,start,end):
    s,e=allocated[:2]
    # Prove exactly the native reservations that will be replaced. Leave
    # all unrelated reservations and material transactions untouched.
    for key,rids in (("emp_busy",eids),("eq_busy",qids)):
        old=ctx[key]
        new=tmp[key]
        selected=set(rids)
        if any(rid not in selected and new.get(rid,[])!=old.get(rid,[]) for rid in set(new)|set(old)):
            return False
        for rid in rids:
            remaining=list(new.get(rid,[]))
            matches=[i for i,(a,b) in enumerate(remaining)
                     if _clock_close(a,s) and _clock_close(b,e)]
            if len(matches)!=1:
                return False
            remaining.pop(matches[0])
            if sorted(remaining)!=sorted(old.get(rid,[])):
                return False
            new[rid]=remaining+[(start,end)]
    return True


def allocate_operation_with_pauses(native,ctx,order,op,earliest,history=None):
    """Return one native allocation tuple and optional work-window metadata.

    Quantity, resource requirements, nominal work duration and material
    demand are unchanged. Calendar gaps elongate only the operation envelope.
    """
    def whole():
        return (*native(ctx,order,op,earliest),None)
    if not _policy(op):
        return whole()
    try:
        baseline_ctx=_copy_context(ctx)
        baseline=None
        error=None
        try:
            baseline=native(baseline_ctx,order,op,earliest)
        except RuntimeError as exc:
            error=exc
        def fallback():
            if baseline is None:
                raise error
            _commit(ctx,baseline_ctx)
            return (*baseline,None)
        equipment=_machine_map(ctx)
        if baseline is not None:
            s,e,eids,qids,muses=baseline
            duration=_n(e)-_n(s)
            if s<=earliest+CLOCK_EPS:
                return fallback()
            limit=float(e)
            latest_start=float(s)
        else:
            # When no contiguous window can contain the job, obtain its full
            # native timing/resources using a disposable duration probe.
            # Nothing from that probe is committed; actual calendars below
            # still have to accommodate every minute of the operation.
            probe=_copy_context(ctx)
            emp=ctx.get("emp_windows") or {}
            ends=[_n(b) for spans in emp.values() for _,b in spans]
            if not ends:
                return fallback()
            horizon=max(ends)
            if horizon<=earliest:
                return fallback()
            _set_virtual_window(probe,list(emp),list((ctx.get("eq_windows") or {})),float(earliest),horizon)
            try:
                baseline_probe=native(probe,order,op,earliest)
            except RuntimeError:
                return fallback()
            s,e,eids,qids,muses=baseline_probe
            duration=_n(e)-_n(s)
            limit=_calendar_end(ctx,eids,qids)
            latest_start=limit
        if not eids or not qids or duration<=EPS or not _pause_policy(op,equipment,qids):
            return fallback()
        for rid in qids:
            eq=equipment[str(rid)]
            if any(eq.get(k) for k in ("calendar","work_schedule","schedule","shift")) and rid not in (ctx.get("eq_windows") or {}):
                return fallback()
        expected_materials=_consumption([(s,e,eids,qids,muses)])
        for spans in _work_span_candidates(ctx,eids,qids,float(earliest),limit,duration,latest_start):
            start,end=spans[0][0],spans[-1][1]
            if baseline is not None and end>baseline[1]+CLOCK_EPS:
                continue
            if _reserved(ctx,eids,qids,start,end):
                continue
            if not _setup_window_safe(ctx,op,order,eids,qids,start,end,history,[]):
                continue
            trial=_copy_context(ctx)
            # The native availability index uses whole-minute buckets. Cover
            # both boundary buckets in this disposable timing probe. The
            # actual calendar spans and exact native timestamps are checked
            # independently before any reservation is committed.
            _set_virtual_window(trial,eids,qids,math.floor(start),math.ceil(start+duration)+CLOCK_EPS)
            try:
                # The native allocator sees the full ORIGINAL quantity,
                # operation duration and material requirements exactly once.
                allocation=native(trial,order,op,start)
            except RuntimeError:
                continue
            a,b,staff,machines,materials=allocation
            if not _clock_close(a,start) or not _clock_close(b-a,duration):
                continue
            if set(staff)!=set(eids) or set(machines)!=set(qids):
                continue
            if not _same_consumption(_consumption([allocation]),expected_materials):
                continue
            # The scratch allocator may choose a rounded start, but the
            # committed work intervals always start within real availability.
            if not _replace_reservation(ctx,trial,eids,qids,allocation,start,end):
                continue
            _commit(ctx,trial)
            if len(spans)==1:
                return (start,end,staff,machines,materials,None)
            metadata={"work_intervals":[{"start_min":a,"end_min":b} for a,b in spans],
                      "work_duration_min":duration,
                      "pause_duration_min":end-start-duration,
                      "calendar_duration_min":end-start}
            return (start,end,staff,machines,materials,metadata)
        return fallback()
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        # Original ledgers have not been changed until a fully checked
        # candidate is committed. Unknown native schemas stay indivisible.
        return whole()


def verified_staff_work_intervals(row):
    """Only valid, complete pause metadata can replace the contiguous shift test.

    Resource overlap remains checked on the complete calendar reservation.
    The original independent validator still verifies ownership, locks, stock,
    native precedence, and operation identity.
    """
    fields={"work_intervals","work_duration_min","pause_duration_min","calendar_duration_min"}
    start,end=map(_n,(row["start_min"],row["end_min"]))
    if not fields.intersection(row):
        return [(start,end)]
    if not fields.issubset(row) or row.get("is_setup") or row.get("phase")=="setup" or row.get("type")=="setup":
        raise ValueError("invalid pause metadata")
    if row.get("manual_locked") or "segment_index" in row or "segment_count" in row:
        raise ValueError("invalid paused operation identity")
    spans=row["work_intervals"]
    if not isinstance(spans,list) or not 2<=len(spans)<=4096:
        raise ValueError("invalid working intervals")
    intervals=[]
    for span in spans:
        a,b=map(_n,(span["start_min"],span["end_min"]))
        if b<=a or (intervals and a<=intervals[-1][1]+EPS):
            raise ValueError("invalid working interval ordering")
        intervals.append((a,b))
    w,p,d=map(_n,(row["work_duration_min"],row["pause_duration_min"],row["calendar_duration_min"]))
    if not (w>0 and p>0 and _clock_close(d,end-start) and _clock_close(row["duration_min"],d)
            and _clock_close(w+p,d) and _clock_close(intervals[0][0],start)
            and _clock_close(intervals[-1][1],end)
            and _clock_close(sum(b-a for a,b in intervals),w)):
        raise ValueError("invalid working interval accounting")
    return intervals


def joint_calendar_check(original):
    """Check staff calendars on work spans while preserving the original plan."""
    def check(ga, model, plan):
        if not isinstance(plan, dict):
            return original(ga, model, plan)
        projected = plan
        for field in ("operations", "setup_operations"):
            rows = plan.get(field) or []
            if not any(isinstance(row, dict) and "work_intervals" in row for row in rows):
                continue
            if projected is plan:
                projected = plan.copy()
            calendar_rows = []
            for row in rows:
                if not isinstance(row, dict) or "work_intervals" not in row:
                    calendar_rows.append(row)
                    continue
                try:
                    spans = verified_staff_work_intervals(row)
                except (KeyError, TypeError, ValueError, OverflowError):
                    return True
                calendar_rows.extend(dict(row, start_min=a, end_min=b, duration_min=b-a)
                                     for a, b in spans)
            projected[field] = calendar_rows
        return original(ga, model, projected)
    check.operation_pause_calendar = True
    return check


def patch_independent_shift_verification(source):
    """Use actual work intervals only for the existing employee shift test.

    All other independent checks and the exact operation count are unchanged.
    Require the known repository guard to occur exactly once.
    """
    old="""                    if not ga['_pp_in_window'](sim['ctx']['emp_windows'], rid, start, end-start):
                        raise PinConstraintError('schedule_staff_shift_invalid')
"""
    new="""                    try:
                        work_intervals=_pp_verified_staff_work_intervals(r)
                    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                        raise PinConstraintError('schedule_staff_shift_invalid') from None
                    if not all(ga['_pp_in_window'](sim['ctx']['emp_windows'],rid,a,b-a)
                               for a,b in work_intervals):
                        raise PinConstraintError('schedule_staff_shift_invalid')
"""
    if source.count(old)!=1:
        raise RuntimeError("independent shift validator anchor changed")
    return source.replace(old,new,1)


def retime_paused_checkpoint_row(row,ctx,earliest):
    """Retiming preserves a single operation and recomputes calendar closures.

    The caller has already enforced machine/resource order and batch
    precedence. No production or setup row is added, removed, or reordered.
    A pause never creates an extra material transaction.
    """
    if not isinstance(row.get("work_intervals"),list):
        return None
    start,end,work=map(_n,(row["start_min"],row["end_min"],row["work_duration_min"]))
    if not _clock_close(row["work_intervals"][0]["start_min"],start) or not _clock_close(row["work_intervals"][-1]["end_min"],end):
        return None
    if not _clock_close(sum(_n(x["end_min"])-_n(x["start_min"]) for x in row["work_intervals"]),work):
        return None
    eids=row.get("employee_ids") or []
    qids=row.get("equipment_ids") or []
    if not eids or not qids or work<=EPS:
        return None
    # The checkpoint's own preceding-reservation boundary is authoritative.
    # Do not use the pre-retiming ledger, which contains these same rows.
    view=dict(ctx,emp_busy={},eq_busy={})
    at=max(_n(earliest),start)
    limit=_calendar_end(view,eids,qids)
    windows=_available_windows(view,eids,qids,at,limit)
    spans=[]
    remaining=work
    for a,b in windows:
        take=min(remaining,b-a)
        if take>EPS:
            spans.append((a,a+take))
            remaining-=take
        if remaining<=EPS:
            break
    if remaining>EPS or not spans:
        return None
    a,b=spans[0][0],spans[-1][1]
    if a>end+120*1440:
        return None
    moved=not _clock_close(a,start) or not _clock_close(b,end)
    # This operation has a working-time envelope, not independent load/setup
    # stages. Do not invent subphase timestamps if those stages are present.
    if moved and any(row.get(k) is not None for k in ("setup_start_min","setup_end_min","load_start_min","load_end_min")):
        return None
    if moved:
        for key,old,new in (("process_start_min",start,a),("process_end_min",end,b),("finish_min",end,b)):
            if row.get(key) is not None:
                if not _clock_close(row[key],old):
                    return None
                row[key]=new
    row.update(start_min=a,end_min=b,duration_min=b-a)
    if len(spans)>1:
        row.update(work_intervals=[{"start_min":x,"end_min":y} for x,y in spans],
                   work_duration_min=work,pause_duration_min=b-a-work,calendar_duration_min=b-a)
    else:
        for key in ("work_intervals","work_duration_min","pause_duration_min","calendar_duration_min"):
            row.pop(key,None)
    return moved


def patch_shift_checkpoint_source(source):
    """Narrow change to the known shift-retiming path, not its safety checks."""
    before="""            if staff:
                intervals=windows.get(staff[0])
                if not isinstance(intervals,list):
                    return None
                found=False
                for lo,hi in intervals:
                    candidate=max(at,float(lo))
                    if (candidate+duration<=float(hi)+1e-7 and
                        all(ga['_pp_in_window'](windows,emp,candidate,duration)
                            for emp in staff)):
                        at=candidate
                        found=True
                        break
                if not found:
                    return None
            if not math.isfinite(at) or at>end+120*1440:
                return None
            delta=at-start
            if delta>1e-7:
                for key in ('start_min','end_min','finish_min','process_start_min',
                            'process_end_min','setup_start_min','setup_end_min',
                            'load_start_min','load_end_min'):
                    if row.get(key) is not None:
                        row[key]=round(float(row[key])+delta,6)
                changed+=1
"""
    after="""            if row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
                if moved is None:
                    return None
                if moved:
                    changed+=1
            else:
"""+''.join('    '+line if line.strip() else line for line in before.splitlines(keepends=True))
    if source.count(before)!=1:
        raise RuntimeError("verified shift checkpoint changed")
    source=source.replace(before,after,1)
    # Actual work, not the lunch/overnight pause, contributes to busy minutes.
    before_idle="""        occupied_total=sum(float(r['end_min'])-float(r['start_min'])
                           for r in timeline for _ in r.get('equipment_ids') or [])
"""
    after_idle="""        occupied_total=sum(float(r.get('work_duration_min',float(r['end_min'])-float(r['start_min'])))
                           for r in timeline for _ in r.get('equipment_ids') or [])
"""
    if source.count(before_idle)!=1:
        raise RuntimeError("verified checkpoint utilization changed")
    return source.replace(before_idle,after_idle,1)


def _validate_work_intervals(rows,model,ctx):
    errors=[]
    equipment=_machine_map(ctx) if isinstance(ctx,dict) and ctx.get("equipment") else {str(e["id"]):e for e in model.get("equipment",model.get("autoclaves",[]))}
    orders={str(o["id"]):o for o in model.get("orders",[])}
    processes={str(t["id"]):t for t in model.get("technical_processes",[])}
    fields={"work_intervals","work_duration_min","pause_duration_min","calendar_duration_min"}
    try:
        for r in rows:
            if not fields.intersection(r):
                continue
            if not fields.issubset(r) or "segment_index" in r or "segment_count" in r or r.get("is_setup"):
                raise ValueError("invalid paused operation identity")
            op=next((x for x in processes[str(r["technical_process_id"])]["operations"] if str(x["id"])==str(r["operation_id"])),None)
            if op is None or not _pause_policy(op,equipment,r["equipment_ids"]):
                raise ValueError("operation cannot pause")
            spans=r["work_intervals"]
            if not isinstance(spans,list) or not 2<=len(spans)<=4096:
                raise ValueError("invalid work intervals")
            a,b,d,w,p=map(_n,(r["start_min"],r["end_min"],r["duration_min"],r["work_duration_min"],r["pause_duration_min"]))
            if not (_clock_close(b-a,d) and _clock_close(r["calendar_duration_min"],d) and _clock_close(w+p,d) and w>0 and p>0):
                raise ValueError("invalid duration accounting")
            previous=None
            work=0.0
            for interval in spans:
                s,e=_n(interval["start_min"]),_n(interval["end_min"])
                if e<=s or (previous is not None and s<=previous+EPS):
                    raise ValueError("overlapping or unordered work")
                if isinstance(ctx,dict):
                    for rid in r["employee_ids"]:
                        if not any(s>=u-CLOCK_EPS and e<=v+CLOCK_EPS for u,v in ctx.get("emp_windows",{}).get(rid,[])):
                            raise ValueError("employee outside working hours")
                    for rid in r["equipment_ids"]:
                        if rid in ctx.get("eq_windows",{}) and not any(s>=u-CLOCK_EPS and e<=v+CLOCK_EPS for u,v in ctx["eq_windows"][rid]):
                            raise ValueError("equipment outside working hours")
                work+=e-s
                previous=e
            if not (_clock_close(spans[0]["start_min"],a) and _clock_close(spans[-1]["end_min"],b) and _clock_close(work,w)):
                raise ValueError("work interval duration mismatch")
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError) as error:
        reasons={"invalid paused operation identity","operation cannot pause","invalid work intervals","invalid duration accounting","overlapping or unordered work","employee outside working hours","equipment outside working hours","work interval duration mismatch"}
        detail=str(error) if isinstance(error,ValueError) and str(error) in reasons else type(error).__name__
        errors.append("invalid_operation_work_intervals: "+detail)
    return errors


def _native_nodes(source_path,names):
    seen=set()
    def scan(source,depth=0):
        if depth>5 or len(source)>12000000 or source in seen or not any("def "+name in source for name in names):
            return
        seen.add(source)
        try:tree=ast.parse(source)
        except (SyntaxError,ValueError):return
        for node in ast.walk(tree):
            if isinstance(node,ast.FunctionDef) and node.name in names:
                yield node,tree
            elif isinstance(node,ast.Constant) and isinstance(node.value,str) and any("def "+name in node.value for name in names):
                yield from scan(node.value,depth+1)
    if source_path is not None and Path(source_path).is_file():
        # Extract top-level declarations without parsing the surrounding
        # generated application. Original compiler context is checked below.
        import re
        text = Path(source_path).read_text()
        pattern = r"^def (?:" + "|".join(map(re.escape,names)) + r")\s*\("
        for match in re.finditer(pattern, text, re.MULTILINE):
            tail = text[match.start():]
            boundary = re.search(r"\n(?=[^\s#])", tail)
            yield from scan(tail[:boundary.start()+1] if boundary else tail)
    raw=os.environ.get("PP_GENERIC_CORE_B64","")
    if raw:
        yield from scan(raw)
        try:
            data=base64.b64decode(raw)
            if data.startswith(bytes([31,139])):
                data=gzip.decompress(data)
            yield from scan(data.decode())
        except (ValueError,UnicodeError,OSError):pass


def _code_signature(code):
    """Compare native instructions, ignoring only line-layout NOPs/caches.

    Branch destinations and exception regions are normalized to instruction
    indices. Names, constants, locals and all meaningful opcodes must match.
    """
    instructions=[i for i in dis.get_instructions(code) if i.opname not in {"NOP","CACHE","EXTENDED_ARG"}]
    offsets=[i.offset for i in instructions]
    jump_ops=set(dis.hasjabs)|set(dis.hasjrel)
    def index(offset):
        return bisect.bisect_left(offsets,offset)
    def operand(i):
        if i.opcode in jump_ops and isinstance(i.argval,int):
            return index(i.argval)
        return i.arg
    operations=tuple((i.opname,operand(i)) for i in instructions)
    exceptions=tuple((index(x.start),index(x.end),index(x.target),x.depth,x.lasti)
                     for x in dis.Bytecode(code).exception_entries)
    return ((operations,exceptions),code.co_names,code.co_varnames,code.co_freevars,code.co_cellvars,
            code.co_flags,code.co_argcount,code.co_posonlyargcount,code.co_kwonlyargcount,
            tuple(_code_signature(c) if isinstance(c,types.CodeType) else c for c in code.co_consts))

def _exact_node(fn,nodes):
    if not isinstance(fn,types.FunctionType) or fn.__closure__:
        raise RuntimeError("native segment function contract changed")
    for node,tree in nodes:
        if node.name!=fn.__name__ or node.decorator_list:
            continue
        # The compiler's call layout can depend on module context. Compile
        # the whole exact source module without executing its statements.
        # Also support the isolated declaration-only QA module.
        declarations=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))]
        variants=[tree,ast.Module(body=declarations,type_ignores=[]),ast.Module(body=[node],type_ignores=[])]
        for variant in variants:
            try:
                compiled=compile(variant,"<operation-segment-contract>","exec",dont_inherit=True)
            except (SyntaxError,ValueError,TypeError):
                continue
            pending=list(compiled.co_consts)
            while pending:
                code=pending.pop()
                if not isinstance(code,types.CodeType):
                    continue
                if code.co_name==node.name and _code_signature(code)==_code_signature(fn.__code__):
                    return deepcopy(node)
                pending.extend(code.co_consts)
    raise RuntimeError("exact native segment function unavailable")


def _compile_function(node,ga):
    ns=dict(ga)
    exec(compile(ast.fix_missing_locations(ast.Module(body=[node],type_ignores=[])),"<native-operation-segments>","exec",dont_inherit=True),ns)
    f=ns[node.name]
    # Keep the original shared namespace for all other native hooks.
    return types.FunctionType(f.__code__,ga,node.name,f.__defaults__,f.__closure__)


def _rewrite_sequence(node):
    sites=[]
    for parent in ast.walk(node):
        for field,statements in ast.iter_fields(parent):
            if not isinstance(statements,list):
                continue
            for i,statement in enumerate(statements):
                if isinstance(statement,ast.Assign) and isinstance(statement.value,ast.Call) and isinstance(statement.value.func,ast.Name) and statement.value.func.id=="_pp_schedule_operation":
                    sites.append((parent,field,statements,i))
    if len(sites)!=1:
        raise RuntimeError("native allocation call is ambiguous")
    parent,field,body,i=sites[0]
    call=body[i]
    if not isinstance(parent,ast.For) or field!="body" or len(call.value.args)!=4 or [a.id if isinstance(a,ast.Name) else None for a in call.value.args]!=["ctx","order","op","earliest"]:
        raise RuntimeError("native allocation loop changed")
    if len(call.targets)!=1 or not isinstance(call.targets[0],ast.Tuple) or [a.id for a in call.targets[0].elts]!=["s","e","eids","qids","muses"]:
        raise RuntimeError("native operation tuple changed")
    tail=body[i+1:]
    if len(tail)!=4 or not isinstance(tail[-1],ast.Expr) or not isinstance(tail[-1].value,ast.Call):
        raise RuntimeError("native operation row contract changed")
    append=tail[-1].value
    if not isinstance(append.func,ast.Attribute) or not isinstance(append.func.value,ast.Name) or append.func.value.id!="rows" or append.func.attr!="append" or len(append.args)!=1 or not isinstance(append.args[0],ast.Dict):
        raise RuntimeError("native row append contract changed")
    # Execute the original row append once, with its extended calendar
    # end. Precedence, quantities and native counters remain untouched.
    pre=ast.parse("s, e, eids, qids, muses, _pp_pause = _pp_allocate_operation_with_pauses(ctx, order, op, earliest, rows)").body
    update=ast.parse("if _pp_pause is not None:\n    rows[-1].update(_pp_pause)").body
    body[i:]=pre+tail+update
    node.name="_pp_native_operation_pauses_sequence"
    return node


def _rewrite_validator(node):
    # Retain ALL original validation including the exact operation count.
    # Add an independent check of the actual work calendar.
    if [a.arg for a in node.args.args]!=["model","res"]:
        raise RuntimeError("native validation arguments changed")
    target=ast.dump(ast.parse("len(rows) != expected",mode="eval").body,include_attributes=False)
    indices=[i for i,s in enumerate(node.body) if isinstance(s,ast.If) and ast.dump(s.test,include_attributes=False)==target]
    if len(indices)!=1:
        raise RuntimeError("native operation count contract changed")
    i=indices[0]
    node.body[i:i]=ast.parse("errs.extend(_pp_validate_operation_work_intervals(rows, model, res.get('ctx')))").body
    node.name="_pp_native_operation_pauses_validator"
    return node


def _fingerprint(function):
    from hashlib import sha256
    def stable(value):
        if isinstance(value, tuple):
            return tuple(stable(item) for item in value)
        if isinstance(value, frozenset):
            return ("frozenset", tuple(sorted(repr(stable(item)) for item in value)))
        return value
    return sha256(repr(stable(_code_signature(function.__code__))).encode()).hexdigest()


def prepare_contract(ga, source_path):
    """Build private function templates during release preparation on the server."""
    seq_key = "_pp_schedule_sequence_unbatched" if callable(ga.get("_pp_schedule_sequence_unbatched")) else "_pp_schedule_sequence"
    nodes = list(_native_nodes(source_path, {"_pp_schedule_sequence", "_pp_validate_generic"}))
    prepared = {}
    for key, rewrite in ((seq_key, _rewrite_sequence), ("_pp_validate_generic", _rewrite_validator)):
        function = ga[key]
        original = _exact_node(function, nodes)
        prepared[key] = (_fingerprint(function), ast.unparse(original),
                         ast.unparse(ast.fix_missing_locations(rewrite(deepcopy(original)))))
    return prepared


def _prepared_node(function, template):
    fingerprint, original, patched = template
    if _fingerprint(function) != fingerprint:
        # Independently verify original instructions if the worker interpreter
        # differs from the release host. Never install against an unknown body.
        tree = ast.parse(original)
        _exact_node(function, [(tree.body[0], tree)])
    return ast.parse(patched).body[0]


def install_native_operation_pauses(ga,source_path,pins=None,strict=False,prepared=None,packaging_only=False):
    """Install atomically, leaving the legacy allocator/validator untouched on mismatch."""
    if pins:
        return False
    allocator=ga.get("_pp_schedule_operation")
    sequence_key="_pp_schedule_sequence_unbatched" if callable(ga.get("_pp_schedule_sequence_unbatched")) else "_pp_schedule_sequence"
    sequence=ga.get(sequence_key)
    validator=ga.get("_pp_validate_generic")
    if not all(callable(f) for f in (allocator,sequence,validator)):
        return False
    try:
        if prepared is None:
            nodes=list(_native_nodes(source_path,{"_pp_schedule_sequence","_pp_validate_generic"}))
            seq_node=_rewrite_sequence(_exact_node(sequence,nodes))
            val_node=_rewrite_validator(_exact_node(validator,nodes))
        else:
            seq_node=_prepared_node(sequence,prepared[sequence_key])
            val_node=_prepared_node(validator,prepared["_pp_validate_generic"])
        seq_fn=_compile_function(seq_node,ga)
        val_fn=_compile_function(val_node,ga)
    except (RuntimeError,OSError,SyntaxError,TypeError,AttributeError,ValueError,KeyError):
        if strict:
            raise
        return False
    # The worker imports the joint search before installing its native allocators.
    # Standalone schedulers have no joint calendar gate.
    import sys
    joint = sys.modules.get("ga_workers.joint_minibatch")
    if joint is not None:
        calendar = getattr(joint, "_shift_native_calendar_violation", None)
        if not callable(calendar):
            if strict:
                raise RuntimeError("joint calendar predicate missing")
            return False
        if not getattr(calendar, "operation_pause_calendar", False):
            joint._shift_native_calendar_violation = joint_calendar_check(calendar)
    ga["_pp_allocate_operation_with_pauses"]=lambda ctx,order,op,earliest,rows=None:allocate_operation_with_pauses(ga["_pp_schedule_operation"],ctx,order,op,earliest,history=rows)
    ga["_pp_validate_operation_work_intervals"]=lambda rows,model,ctx:_validate_work_intervals(rows,model,ctx if isinstance(ctx,dict) else ga["_pp_ctx"](model))
    ga[sequence_key]=seq_fn
    ga["_pp_validate_generic"]=val_fn
    return True

