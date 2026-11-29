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
