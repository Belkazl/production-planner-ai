"""Candidate repair for an ordinary logical operation crossing a work break.

Run only inside the existing shift checkpoint retimer, after the caller
has computed predecessor/resource readiness. The complete native validators
remain authoritative. This module never changes a batch or a quantity.
"""
from copy import deepcopy
from operation_pause_native import (
    EPS, _n, _clock_close, _machine_map, _pause_policy,
    _calendar_end, _available_windows, verified_staff_work_intervals,
)


def retime_plain_checkpoint_row(row, ctx, earliest):
    """Return True on a proven pause-aware retime; None means use native path.

    Existing paused rows still use the existing checkpoint function.
    Unsupported and explicitly uninterrupted operations retain native timing.
    """
    if any(k in row for k in ("work_intervals", "work_duration_min",
                              "pause_duration_min", "calendar_duration_min")):
        return None
    if (row.get("is_setup") or row.get("phase") == "setup"
            or row.get("type") == "setup" or row.get("manual_locked")
            or "segment_index" in row or "segment_count" in row):
        return None
    if any(row.get(k) is not None for k in (
            "setup_start_min", "setup_end_min", "load_start_min", "load_end_min")):
        return None
    # Material retiming requires the native material ledger, not this helper.
    if row.get("materials") or row.get("material_ids"):
        return None
    try:
        model = ctx.get("model")
        if not isinstance(model, dict):
            return None
        eids = row.get("employee_ids") or []
        qids = row.get("equipment_ids") or []
        if not eids or not qids:
            return None
        process_id = str(row["technical_process_id"])
        operation_id = str(row["operation_id"])
        matches = [op for process in model.get("technical_processes", [])
                   if str(process.get("id")) == process_id
                   for op in process.get("operations", [])
                   if str(op.get("id")) == operation_id]
        if len(matches) != 1:
            return None
        equipment = _machine_map(ctx)
        if not _pause_policy(matches[0], equipment, qids):
            return None
        for rid in qids:
            if (any(equipment[str(rid)].get(k) for k in
                    ("calendar", "work_schedule", "schedule", "shift"))
                    and rid not in (ctx.get("eq_windows") or {})):
                return None
        start, end, work = map(_n, (row["start_min"], row["end_min"], row["duration_min"]))
        if work <= EPS or not _clock_close(end - start, work):
            return None
        ready = max(start, _n(earliest))
        # The existing retimer maintains a chronological resource ledger.
        # Its readiness floor already includes previous resource reservations.
        view = dict(ctx, emp_busy={}, eq_busy={})
        limit = _calendar_end(view, eids, qids)
        free = _available_windows(view, eids, qids, ready, limit)
        spans = []
        remaining = work
        for a, b in free:
            used = min(remaining, b - a)
            if used > EPS:
                spans.append((a, a + used))
                remaining -= used
            if remaining <= EPS:
                break
        if remaining > EPS or len(spans) < 2:
            return None
        a, b = spans[0][0], spans[-1][1]
        if a > end + 120 * 1440:
            return None
        candidate = deepcopy(row)
        for key, old, new in (("process_start_min", start, a),
                              ("process_end_min", end, b), ("finish_min", end, b)):
            if candidate.get(key) is not None:
                if not _clock_close(candidate[key], old):
                    return None
                candidate[key] = new
        candidate.update(start_min=a, end_min=b, duration_min=b-a,
                         work_intervals=[{"start_min": x, "end_min": y} for x,y in spans],
                         work_duration_min=work, pause_duration_min=b-a-work,
                         calendar_duration_min=b-a)
        verified_staff_work_intervals(candidate)
        row.update(candidate)
        return True
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
        return None


def patch_checkpoint_source(source):
    """Only add a narrow repair branch before the existing calendar handling."""
    before = """            if row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
"""
    after = """            plain_moved=_packing_helper['retime_plain_checkpoint_row'](row,retimed['ctx'],at)
            if plain_moved is not None:
                if plain_moved:
                    changed+=1
            elif row.get('work_intervals') is not None:
                moved=_packing_helper['retime_paused_checkpoint_row'](row,retimed['ctx'],at)
"""
    if source.count(before) != 1:
        raise ValueError("pause_checkpoint_contract_mismatch")
    updated = source.replace(before, after, 1)
    compile(updated, "<pause-checkpoint-candidate>", "exec")
    return updated
