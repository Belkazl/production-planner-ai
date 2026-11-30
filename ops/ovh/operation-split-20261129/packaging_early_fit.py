"""Conservative whole-operation early fitting before the native GA scores a plan.

This is independent of operation segmentation. The native validator is never
replaced. All quantities, batch identities, and resource assignments are kept.
"""
from copy import deepcopy
from datetime import datetime, timedelta
from math import isfinite


def _packing_resource_keys(row):
    return {("equipment", rid) for rid in row.get("equipment_ids", [])} | {
        ("employee", rid) for rid in row.get("employee_ids", [])
    }


def _packing_is_setup(row):
    return row.get("is_setup") is True or str(row.get("phase","")).lower()=="setup" or str(row.get("type","")).lower()=="setup"


def _packing_earliest_slot(ready, latest, duration, calendars, occupied):
    """Return the earliest contiguous jointly free interval; exact fits count."""
    eps = 1e-8
    starts = {ready}
    for windows in calendars:
        starts.update(float(a) for a, b in windows if b > ready and a <= latest)
    starts.update(float(b) for a, b in occupied if ready <= b <= latest)
    for start in sorted(x for x in starts if ready <= x <= latest):
        end = start + duration
        if end > latest + eps:
            continue
        if any(not any(start >= a - eps and end <= b + eps for a, b in windows)
               for windows in calendars):
            continue
        if any(start < b - eps and end > a + eps for a, b in occupied):
            continue
        return start, end
    return None


def install_packaging_early_fit(ga, model, pins):
    """Move eligible terminal packing operations earlier without splitting."""
    original = ga.get("_pp_schedule_sequence")
    validate = ga.get("_pp_validate_generic")
    if pins or not callable(original) or not callable(validate):
        return
    equipment = {str(e["id"]): e for e in model.get("equipment", [])}
    if not any(e.get("kind") == "packaging" for e in equipment.values()):
        return

    def improve(base, active):
        if not isinstance(base, dict) or not isinstance(base.get("ctx"), dict):
            return base
        before = base.get("operations") or []
        if not before or (base.get("generic_operations") is not None and
                          base["generic_operations"] != before):
            return base
        if "fitness" in base and base["fitness"] != base.get("duration_minutes"):
            return base
        calendars = base["ctx"].get("emp_windows", {})
        if not isinstance(calendars, dict):
            return base
        candidate = deepcopy(base)
        rows = candidate["operations"]
        setups = candidate.get("setup_operations") or []
        if not isinstance(setups, list):
            return base
        # A later setup is not a reservation of the entire machine timeline.
        # Include actual setup intervals in the calendars, preserving the
        # ordering of production and setup on every affected machine.
        production = [r for r in rows if not _packing_is_setup(r)]
        all_rows = rows + setups
        setup_resources = set()
        for setup in setups + [r for r in rows if _packing_is_setup(r)]:
            keys = _packing_resource_keys(setup)
            if not keys:
                return base
            setup_resources.update(keys)
        indexed = {}
        chains = {}
        for row in all_rows:
            for resource in _packing_resource_keys(row):
                indexed.setdefault(resource, []).append(row)
        for row in production:
            chains.setdefault((row.get("order"), row.get("batch_id")), []).append(row)
        moved = []
        for row in sorted(production, key=lambda r: r["start_min"]):
            machines = row.get("equipment_ids") or []
            employees = row.get("employee_ids") or []
            if len(machines) != 1 or not employees or row.get("materials") or row.get("material_ids"):
                continue
            machine = equipment.get(str(machines[0]), {})
            if machine.get("kind") != "packaging" or row.get("segment_count"):
                continue
            resources = _packing_resource_keys(row)
            if any(e not in calendars for e in employees):
                continue
            # Only change a terminal operation of an identified batch.
            batch_key = (row.get("order"), row.get("batch_id"))
            if not all(x is not None for x in batch_key):
                continue
            chain = chains[batch_key]
            if any(other is not row and other["sequence"] >= row["sequence"] for other in chain):
                continue
            ready = max((other["end_min"] for other in chain if other is not row), default=0)
            duration = float(row["duration_min"])
            old_start, old_end = float(row["start_min"]), float(row["end_min"])
            if not all(isfinite(x) for x in (ready, duration, old_start, old_end)) or duration <= 0:
                continue
            # Keep machine state order, including a required setup's end.
            # A setup on another date, or on another order later today, must
            # never prevent packing an already ready first batch.
            machine_key=("equipment",machines[0])
            if machine_key in setup_resources or model.get("setup_rules") or active.get("setup_rules"):
                preceding=[float(other["end_min"]) for other in indexed.get(machine_key,[])
                           if other is not row and float(other["end_min"])<=old_start+1e-8]
                ready=max([ready]+preceding)
            if abs(old_end-old_start-duration) > 1e-7 or ready >= old_start-1e-8:
                continue
            windows = [calendars[e] for e in employees]
            # Respect an explicit native equipment calendar when available.
            eq_cal = base["ctx"].get("eq_windows")
            if isinstance(eq_cal, dict) and machines[0] in eq_cal:
                windows.append(eq_cal[machines[0]])
            elif any(machine.get(k) for k in ("calendar", "work_schedule", "schedule", "shift")):
                continue
            reservations = [(other["start_min"],other["end_min"])
                            for key in resources for other in indexed.get(key, [])
                            if other is not row]
            slot = _packing_earliest_slot(float(ready), old_end, duration, windows, reservations)
            if slot is None or slot[0] >= old_start-1e-8:
                continue
            row["start_min"], row["end_min"] = slot
            moved.append((batch_key,old_end,slot[1]))
        if not moved:
            return base
        if "generic_operations" in candidate:
            candidate["generic_operations"] = deepcopy(rows)
        end = max(r["end_min"] for r in rows + setups)
        candidate["duration_minutes"] = end
        if "fitness" in candidate:
            candidate["fitness"] = end
        origin = datetime.fromisoformat(model["start"])
        if "finish" in candidate:
            candidate["finish"] = (origin + timedelta(minutes=end)).isoformat()
        for batch_key, old_end, new_end in moved:
            for batch in candidate.get("batches", []):
                if (batch.get("order"),batch.get("batch_id")) != batch_key:
                    continue
                if "end_min" in batch and abs(float(batch["end_min"])-old_end) <= 1e-7:
                    batch["end_min"] = new_end
                    if "end" in batch:
                        batch["end"] = (origin + timedelta(minutes=new_end)).isoformat()
        return candidate if validate(active,candidate) in (None,[],()) else base

    def schedule(active, order_ids):
        base = original(active, order_ids)
        try:
            return improve(base,active)
        except (KeyError, TypeError, ValueError, OverflowError, AttributeError):
            # An unexpected native shape must not break normal optimization.
            return base

    ga["_pp_schedule_sequence"] = schedule
