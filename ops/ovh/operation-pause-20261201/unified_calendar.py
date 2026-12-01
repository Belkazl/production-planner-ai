"""Unified operation calendar, loaded into operation_pause_native's namespace.

The original native allocator still determines resource assignment, quantity,
nominal duration, setup transitions and material requirements. Both its pause
search and checkpoint retiming use this same work-envelope kernel.
"""
from datetime import datetime
from functools import wraps


def operation_envelopes(ctx, eids, qids, earliest, limit, work,
                        latest_start, interruptible):
    """Yield complete logical operations on real jointly available calendars.

    A gap occupied by a different reservation is never treated as a break.
    Neither the calendar nor a ledger is mutated by this function.
    """
    earliest, limit, work, latest_start = map(
        _n, (earliest, limit, work, latest_start))
    if work <= EPS or limit <= earliest:
        return
    windows = _available_windows(ctx, eids, qids, earliest, limit)
    for i, (start, first_end) in enumerate(windows):
        if start > latest_start + CLOCK_EPS:
            break
        if not interruptible:
            if first_end - start >= work - CLOCK_EPS:
                yield [(start, start + work)]
            continue
        remaining = work
        spans = []
        for a,b in windows[i:]:
            if _reserved(ctx, eids, qids, start, a):
                break
            used = min(remaining, b-a)
            if used <= EPS:
                continue
            spans.append((a,a+used))
            remaining -= used
            if remaining <= EPS:
                yield spans
                break


def _work_span_candidates(ctx,eids,qids,earliest,limit,duration,latest_start):
    # This is the existing native pause allocator's hook.
    for spans in operation_envelopes(ctx,eids,qids,earliest,limit,
                                      duration,latest_start,True):
        if spans[0][0] < latest_start - EPS:
            yield spans


def normalize_context_calendar(ctx, model, weekly_calendar=None):
    """Initialize the native origin exactly once, before copying any ledger.

    Mirrors the joint worker's existing shift alignment, including its weekly
    calendar converter. The latter remains the authoritative calendar parser.
    """
    if ctx.get('_pp_joint_windows_origin_aligned'):
        return ctx
    if not model.get('employees') or not model.get('shifts'):
        return ctx
    if not isinstance(model.get('start'),str):
        return ctx
    try:
        origin = datetime.fromisoformat(model['start'])
    except ValueError:
        return ctx
    offset = origin.hour*60 + origin.minute + origin.second/60 + origin.microsecond/60000000
    if offset == 0 and not model.get('shift_calendars'):
        return ctx
    windows = ctx.get('emp_windows')
    if not isinstance(windows,dict):
        raise ValueError('unified_calendar_missing_employee_windows')
    corrected = {}
    for rid,intervals in windows.items():
        converted = []
        if not isinstance(intervals,(list,tuple)):
            raise ValueError('unified_calendar_invalid_employee_windows')
        for pair in intervals:
            if not isinstance(pair,(list,tuple)) or len(pair)!=2:
                raise ValueError('unified_calendar_invalid_window')
            low,high=map(_n,pair)
            if high<=low:
                raise ValueError('unified_calendar_invalid_window')
            converted.append((low-offset,high-offset))
        corrected[rid]=converted
    if model.get('shift_calendars'):
        if not callable(weekly_calendar):
            raise ValueError('unified_calendar_missing_weekly_converter')
        corrected=weekly_calendar(model,origin,windows,corrected)
    ctx['emp_windows']=corrected
    ctx['_pp_joint_windows_origin_aligned']=True
    return ctx


def install_primary_calendar(ga,pins):
    """Align the native context at construction, not inside a scratch call."""
    if pins:
        return
    original=ga.get('_pp_ctx')
    if not callable(original):
        raise RuntimeError('unified_calendar_native_context_missing')
    if getattr(original,'_unified_operation_calendar',False):
        return
    from ga_workers import joint_minibatch as joint
    weekly=getattr(joint,'_wc_native_windows',None)
    @wraps(original)
    def create_context(*args,**kwargs):
        ctx=original(*args,**kwargs)
        active=args[0] if args else kwargs.get('model')
        if not isinstance(active,dict) or not isinstance(ctx,dict):
            return ctx
        return normalize_context_calendar(ctx,active,weekly)
    create_context._unified_operation_calendar=True
    ga['_pp_ctx']=create_context


def _operation_from_model(row,model):
    pid=str(row.get('technical_process_id'))
    oid=str(row.get('operation_id'))
    matches=[op for p in model.get('technical_processes',[])
             if str(p.get('id'))==pid
             for op in p.get('operations',[]) if str(op.get('id'))==oid]
    if len(matches)==1:
        return matches[0]
    return None


def retime_operation_calendar(row,ctx,earliest,model):
    """Schedule an already assigned logical operation on the same calendar.

    Return 'native' for a row requiring the legacy specialized retimer,
    'impossible' when a supported operation cannot fit, or a bool indicating
    whether the row changed. The caller retains its precedence/resource
    readiness ledger and its full validation/metric/stock rebuild.
    """
    paused=any(k in row for k in ('work_intervals','work_duration_min',
                                   'pause_duration_min','calendar_duration_min'))
    if (row.get('is_setup') or row.get('phase')=='setup' or row.get('type')=='setup'
            or row.get('manual_locked') or 'segment_index' in row or 'segment_count' in row
            or any(row.get(k) is not None for k in
                ('setup_start_min','setup_end_min','load_start_min','load_end_min'))):
        return 'impossible' if paused else 'native'
    try:
        if not isinstance(model,dict) or not isinstance(ctx,dict):
            return 'impossible' if paused else 'native'
        op=_operation_from_model(row,model)
        eids=row.get('employee_ids') or []
        qids=row.get('equipment_ids') or []
        if op is None or not eids or not qids:
            return 'impossible' if paused else 'native'
        machines=_machine_map(ctx)
        if not machines:
            machines={str(x['id']):x for x in model.get('equipment',model.get('autoclaves',[]))}
        allowed=_pause_policy(op,machines,qids)
        if paused:
            verified_staff_work_intervals(row)
            if not allowed:
                return 'impossible'
        for rid in qids:
            if any(machines[str(rid)].get(k) for k in
                   ('calendar','work_schedule','schedule','shift')) and rid not in (ctx.get('eq_windows') or {}):
                return 'impossible' if paused else 'native'
        start,end=map(_n,(row['start_min'],row['end_min']))
        work=_n(row['work_duration_min'] if paused else row['duration_min'])
        if work<=EPS or (not paused and not _clock_close(end-start,work)):
            return 'impossible'
        # The checkpoint's chronological resource/precedence floor is already
        # authoritative. Its old busy ledgers contain the rows being replayed.
        # Never move earlier than the original start (including material use).
        ready=max(_n(earliest),start)
        view=dict(ctx,emp_busy={},eq_busy={})
        limit=_calendar_end(view,eids,qids)
        spans=next(operation_envelopes(view,eids,qids,ready,limit,work,limit,allowed),None)
        if not spans:
            return 'impossible'
        a,b=spans[0][0],spans[-1][1]
        if a>end+120*1440:
            return 'impossible'
        candidate=deepcopy(row)
        for key,old,new in (('process_start_min',start,a),('process_end_min',end,b),('finish_min',end,b)):
            if candidate.get(key) is not None:
                if not _clock_close(candidate[key],old):
                    return 'impossible' if paused else 'native'
                candidate[key]=new
        candidate.update(start_min=a,end_min=b,duration_min=b-a)
        if len(spans)>1:
            candidate.update(work_intervals=[{'start_min':x,'end_min':y} for x,y in spans],
                             work_duration_min=work,pause_duration_min=b-a-work,
                             calendar_duration_min=b-a)
            verified_staff_work_intervals(candidate)
        else:
            for field in ('work_intervals','work_duration_min','pause_duration_min','calendar_duration_min'):
                candidate.pop(field,None)
        changed=(candidate!=row)
        row.update(candidate)
        for field in ('work_intervals','work_duration_min','pause_duration_min','calendar_duration_min'):
            if field not in candidate:
                row.pop(field,None)
        return changed
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        return 'impossible' if paused else 'native'
