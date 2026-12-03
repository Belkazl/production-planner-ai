# PP_GA_WORKER_SECONDARY_TIEBREAK_V1
# Only feasible, fully evaluated schedules reach this comparison.
# Preserve native objective/deadline ranking except on a primary-metric tie.
def _pp_joint_secondary_metric(plan, key):
    import math
    raw = plan.get(key)
    if raw is None and key == "batch_count" and isinstance(plan.get("batches"), list):
        raw = len(plan["batches"])
    if isinstance(raw, bool) or raw is None:
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError, OverflowError):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _pp_joint_secondary_prefers(objective, score, candidate, prior_score, prior, deadline_key):
    keys = {"duration": "duration_minutes", "wait": "operator_wait_minutes",
            "idle": "machine_idle_minutes", "cycles": "batch_count"}
    primary = keys.get(objective)
    native_wins = score < prior_score
    if primary is None:
        return native_wins
    a = _pp_joint_secondary_metric(candidate, primary)
    b = _pp_joint_secondary_metric(prior, primary)
    if a is None or b is None:
        return native_wins
    eps = 0.01
    if abs(a - b) > eps:
        return native_wins
    # The existing deadline_score supplies the ranking prefix; a constant
    # native-score suffix isolates that priority without changing its formula.
    # A true primary/deadline improvement retains its original precedence.
    if score != prior_score and deadline_key(candidate) != deadline_key(prior):
        return native_wins
    improved = False
    for other in keys.values():
        if other == primary:
            continue
        x = _pp_joint_secondary_metric(candidate, other)
        y = _pp_joint_secondary_metric(prior, other)
        if x is None or y is None:
            return native_wins
        if x > y + eps:
            return False
        if x < y - eps:
            improved = True
    return improved
