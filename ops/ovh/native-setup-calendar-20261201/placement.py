"""Place a selected setup or production operation directly in the native decode.

This code runs before candidate validation/scoring. Native setup rules select
the transitions and resources; this module determines only calendar timing.
Load into the same namespace as operation_pause_native and unified_calendar.
"""
from datetime import datetime, timedelta


def _setup_calendar_error():
    from ga_workers.constraints import PinConstraintError
    return PinConstraintError("schedule_staff_shift_invalid")


def setup_calendar_context(sim, model):
    ctx=sim.get("ctx")
    if not isinstance(ctx,dict) or not isinstance(ctx.get("emp_windows"),dict):
        raise _setup_calendar_error()
    # The native setup pass rebuilds the resource sequence from its own
    # machine/staff readiness. The pre-setup busy ledgers refer to the old
    # layout, not this new one. Calendar windows themselves are authoritative.
    return dict(ctx,emp_busy={},eq_busy={})


def setup_calendar_slot(ctx,model,ready,work,eids,qids,interruptible=False):
    """Return one logical operation's work intervals, including exact fits.

    Setup durations are contiguous. An allowed production operation may span
    actual closures, but its original workload and resource assignments stay
    unchanged.
    """
    try:
        ready,work=map(_n,(ready,work))
        if ready < -CLOCK_EPS or work<=EPS:
            raise ValueError("invalid native operation timing")
        equipment=_machine_map(ctx)
        if not equipment:
            equipment={str(e["id"]):e for e in model.get("equipment",model.get("autoclaves",[]))}
        for rid in qids:
            machine=equipment[str(rid)]
            if any(machine.get(k) for k in ("calendar","work_schedule","schedule","shift")) and rid not in (ctx.get("eq_windows") or {}):
                raise ValueError("missing equipment working calendar")
        if not eids and not any(rid in (ctx.get("eq_windows") or {}) for rid in qids):
            reserved=[_n(b) for rid in qids for a,b in ctx["eq_busy"].get(rid,[])]
            limit=max([ready]+reserved)+work
        else:
            limit=_calendar_end(ctx,eids,qids)
        intervals=next(operation_envelopes(ctx,eids,qids,ready,limit,work,limit,interruptible),None)
        if not intervals or abs(sum(b-a for a,b in intervals)-work)>CLOCK_EPS:
            raise ValueError("no available native calendar slot")
        return intervals
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        raise _setup_calendar_error() from None


def setup_production_work(row):
    """The native pre-setup row supplies nominal work, not elapsed time."""
    try:
        if any(k in row for k in ("work_intervals","work_duration_min",
                                  "pause_duration_min","calendar_duration_min")):
            verified_staff_work_intervals(row)
            return _n(row["work_duration_min"])
        work=_n(row["duration_min"])
        if work<=EPS or not _clock_close(work,_n(row["end_min"])-_n(row["start_min"])):
            raise ValueError("invalid native work")
        return work
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        raise _setup_calendar_error() from None


def setup_production_slot(ctx,model,row,ready,work,eids,qids):
    op=_operation_from_model(row,model)
    if op is None:
        raise _setup_calendar_error()
    try:
        equipment=_machine_map(ctx)
        if not equipment:
            equipment={str(e["id"]):e for e in model.get("equipment",model.get("autoclaves",[]))}
        allowed=_pause_policy(op,equipment,qids)
        # A material transaction must never be moved before its existing
        # material-feasible native start. Delaying its consumption is safe;
        # the full independent stock validation still runs on the candidate.
        if row.get("materials") or row.get("material_ids"):
            ready=max(_n(ready),_n(row["start_min"]))
        return setup_calendar_slot(ctx,model,ready,work,eids,qids,allowed)
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        raise _setup_calendar_error() from None


def setup_apply_work_intervals(row,intervals,work):
    a,b=intervals[0][0],intervals[-1][1]
    row.update(start_min=a,end_min=b,duration_min=b-a)
    for key in ("work_intervals","work_duration_min","pause_duration_min","calendar_duration_min"):
        row.pop(key,None)
    if len(intervals)>1:
        row.update(work_intervals=[{"start_min":s,"end_min":e} for s,e in intervals],
                   work_duration_min=work,pause_duration_min=b-a-work,
                   calendar_duration_min=b-a)
        verified_staff_work_intervals(row)
    return row
