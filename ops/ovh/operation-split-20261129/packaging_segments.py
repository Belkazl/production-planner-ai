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
