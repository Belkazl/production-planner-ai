"""Schedule rate-based packaging in common free intervals of assigned resources."""
from fractions import Fraction


def packaging_segments(quantity, units_per_hour, ready, windows, *, whole_units=False):
    """Return (start_min, end_min, quantity) tuples, or None if capacity is insufficient."""
    remaining = Fraction(str(quantity))
    rate = Fraction(str(units_per_hour)) / 60
    if remaining <= 0 or rate <= 0:
        raise ValueError("Packaging volume and rate must be positive")
    if whole_units and remaining.denominator != 1:
        raise ValueError("Discrete packaging requires a whole quantity")
    cursor = Fraction(str(ready))
    segments = []
    for start, end in windows:
        start = max(cursor, Fraction(str(start)))
        end = Fraction(str(end))
        if end <= start:
            continue
        amount = min(remaining, (end - start) * rate)
        if whole_units:
            amount = amount.numerator // amount.denominator
        if amount:
            segments.append((start, start + amount / rate, amount))
            remaining -= amount
        if not remaining:
            return segments
        cursor = end
    return None


def schedule_packaging(row, equipment, ready, resource_windows, occupied, *, whole_units=False):
    """Split a native packaging row using the joint equipment and staff calendar."""
    if equipment.get("kind") != "packaging" or row.get("materials"):
        return None
    profile = equipment.get("timing_profile") or {}
    if profile.get("timing_mode") != "rate":
        return None
    rate = profile.get("rate_value")
    if not rate or profile.get("rate_unit") != str(row.get("batch_unit")) + "/h":
        return None
    resource_keys = [(kind, rid) for kind in ("equipment", "employee")
                     for rid in row.get(kind + "_ids", [])]
    if not resource_keys or any(key not in resource_windows for key in resource_keys):
        return None
    # Sweep all calendar and reservation boundaries. An interval is usable
    # only when every required resource is present and unoccupied.
    events = {}
    for key in set(resource_keys):
        for group, spans in enumerate((resource_windows[key], occupied.get(key, []))):
            for start, end in spans:
                if end <= start:
                    continue
                for minute, delta in ((start, 1), (end, -1)):
                    events.setdefault(minute, []).append((group, key, delta))
    counts = [{}, {}]
    windows = []
    previous = None
    for minute in sorted(events):
        if previous is not None and all(counts[0].get(k, 0) and not counts[1].get(k, 0)
                                        for k in resource_keys):
            if windows and windows[-1][1] == previous:
                windows[-1] = (windows[-1][0], minute)
            else:
                windows.append((previous, minute))
        for group, key, change in events[minute]:
            counts[group][key] = counts[group].get(key, 0) + change
        previous = minute
    return packaging_segments(row["batch_quantity"], rate, ready, windows, whole_units=whole_units)


def install_packaging_split(ga, model, pins):
    """Evaluate split candidates in the native scheduler before scoring."""
    from copy import deepcopy
    from datetime import datetime, timedelta
    original = ga.get("_pp_schedule_sequence")
    validate = ga.get("_pp_validate_generic")
    if pins or not callable(original) or not callable(validate):
        return
    equipment = {str(e["id"]): e for e in model.get("equipment", [])}

    def schedule(active, order_ids):
        base = original(active, order_ids)
        if base.get("setup_operations") or not isinstance(base.get("ctx"), dict):
            return base
        rows = base.get("operations") or []
        calendars = base["ctx"].get("emp_windows", {})
        for index, row in enumerate(rows):
            machines = row.get("equipment_ids") or []
            if len(machines) != 1 or not row.get("employee_ids"):
                continue
            machine = equipment.get(str(machines[0]), {})
            if machine.get("kind") != "packaging":
                continue
            chain = [r for r in rows if r.get("order")==row.get("order") and r.get("batch_id")==row.get("batch_id")]
            if any(r is not row and r["sequence"] >= row["sequence"] for r in chain):
                continue
            ready = max((r["end_min"] for r in chain if r is not row), default=0)
            windows = {("equipment",machines[0]):[(ready,row["end_min"])]}
            occupied = {}
            for employee in row["employee_ids"]:
                windows["employee",employee] = calendars.get(employee, [])
            for other in rows:
                if other is row:
                    continue
                for kind in ("equipment","employee"):
                    for rid in other.get(kind+"_ids", []):
                        occupied.setdefault((kind,rid), []).append((other["start_min"],other["end_min"]))
            parts = schedule_packaging(row,machine,ready,windows,occupied,
                                       whole_units=row.get("batch_unit") in ("pcs","pc","шт"))
            if not parts or len(parts)<2 or parts[-1][1]>=row["end_min"]:
                continue
            if abs(sum(float(b-a) for a,b,q in parts)-row["duration_min"])>1e-6:
                continue
            result=deepcopy(base)
            replacements=[]
            for ordinal,(a,b,q) in enumerate(parts,1):
                fragment=dict(row,start_min=float(a),end_min=float(b),duration_min=float(b-a),quantity=float(q),operation_quantity=float(q),segment_index=ordinal,segment_count=len(parts))
                replacements.append(fragment)
            result["operations"][index:index+1]=replacements
            if "generic_operations" in result:
                if base["generic_operations"] != rows:
                    continue
                result["generic_operations"]=deepcopy(result["operations"])
            end=max(r["end_min"] for r in result["operations"])
            result["duration_minutes"]=end
            if "fitness" in result:
                if base["fitness"]!=base["duration_minutes"]:
                    continue
                result["fitness"]=end
            origin=datetime.fromisoformat(model["start"])
            if "finish" in result:
                result["finish"]=(origin+timedelta(minutes=end)).isoformat()
            for batch in result.get("batches",[]):
                if batch.get("batch_id")==row.get("batch_id") and batch.get("order")==row.get("order"):
                    batch["end_min"]=float(parts[-1][1])
                    if "end" in batch:
                        batch["end"]=(origin+timedelta(minutes=batch["end_min"])).isoformat()
            if validate(active,result) in (None,[],()):
                return result
        return base
    ga["_pp_schedule_sequence"]=schedule
