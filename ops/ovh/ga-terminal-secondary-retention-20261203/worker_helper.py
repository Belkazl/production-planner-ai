# PP_GA_REFERENCE_TIEBREAK_V3
_PP_METRIC_KEYS = {"duration":"duration_minutes", "wait":"operator_wait_minutes",
                   "idle":"machine_idle_minutes", "cycles":"batch_count"}


def _pp_joint_deadline_prefix(model, plan):
    # The legacy deadline_score ends in duration. That last value must not
    # masquerade as a deadline difference when comparing secondary metrics.
    if not deadline_offsets(model):
        return (0, 0.0)
    return deadline_score(model, plan, (0.0,))[:2]


def _pp_deadline_order(a, b):
    if a[0] != b[0]:
        return -1 if a[0] < b[0] else 1
    if abs(a[1]-b[1]) > 1e-7:
        return -1 if a[1] < b[1] else 1
    return 0


def _pp_joint_reference_prefers(objective, score, candidate, prior_score, prior,
                                model, reference=None):
    """Deadlines, selected objective, then Pareto-safe secondary metrics.
    The accepted continuation reference is used even for dated orders."""
    key = _PP_METRIC_KEYS.get(objective)
    if key is None:
        return score < prior_score
    a = _pp_joint_secondary_metric(candidate,key)
    b = _pp_joint_secondary_metric(prior,key)
    if a is None:
        return False
    if b is None:
        return True
    try:
        cd = _pp_joint_deadline_prefix(model,candidate)
    except (ValueError,TypeError,KeyError,OverflowError):
        return False
    try:
        pd = _pp_joint_deadline_prefix(model,prior)
    except (ValueError,TypeError,KeyError,OverflowError):
        return True
    d = _pp_deadline_order(cd,pd)
    if d:
        return d < 0
    if a < b-0.01:
        return True
    if a > b+0.01:
        return False
    # Do not let an incomparable search incumbent hide an improvement against
    # the original complete accepted plan. A worse deadline is never allowed.
    if isinstance(reference,dict) and all(_pp_joint_secondary_metric(reference,k) is not None
                                          for k in _PP_METRIC_KEYS.values()):
        try:
            rd = _pp_joint_deadline_prefix(model,reference)
        except (ValueError,TypeError,KeyError,OverflowError):
            rd = None
        if rd is not None:
            def admissible(plan,rank):
                deadline_cmp = _pp_deadline_order(rank,rd)
                if deadline_cmp:
                    return deadline_cmp < 0
                x = _pp_joint_secondary_metric(plan,key)
                r = _pp_joint_secondary_metric(reference,key)
                if x < r-0.01:
                    return True
                if x > r+0.01:
                    return False
                return all(_pp_joint_secondary_metric(plan,k) is not None and
                           _pp_joint_secondary_metric(plan,k) <= _pp_joint_secondary_metric(reference,k)+0.01
                           for k in _PP_METRIC_KEYS.values() if k != key)
            ca,pa = admissible(candidate,cd),admissible(prior,pd)
            if ca != pa:
                return ca
    improved = False
    for k in _PP_METRIC_KEYS.values():
        if k == key:
            continue
        x,y = _pp_joint_secondary_metric(candidate,k),_pp_joint_secondary_metric(prior,k)
        if x is None or y is None or x > y+0.01:
            return False
        improved = improved or x < y-0.01
    return improved


def _pp_joint_verified_prefers(candidate, prior, objective, model, reference=None):
    if not isinstance(candidate,dict) or candidate.get("valid") is not True or candidate.get("partial") is True:
        return False
    if not isinstance(prior,dict) or prior.get("valid") is not True or prior.get("partial") is True:
        return True
    key = _PP_METRIC_KEYS.get(objective)
    if key is None:
        return False
    a,b = _pp_joint_secondary_metric(candidate,key),_pp_joint_secondary_metric(prior,key)
    if a is None or b is None:
        return False
    return _pp_joint_reference_prefers(objective,(a,),candidate,(b,),prior,model,reference)


def _pp_verified_metric_payload(raw, checkpoint, model):
    """A progress KPI represents a retained, fully verified schedule, never
    a disposable candidate that the optimizer has rejected."""
    if not isinstance(raw,dict) or type(raw.get("sequence")) is not int or raw["sequence"] < 1:
        return None
    if not isinstance(checkpoint,dict) or checkpoint.get("_pp_verified_checkpoint_v1") is not True:
        return None
    if checkpoint.get("valid") is not True or checkpoint.get("partial") is True or not checkpoint.get("operations"):
        return None
    metrics = {k:_pp_joint_secondary_metric(checkpoint,k) for k in _PP_METRIC_KEYS.values()}
    if any(v is None for v in metrics.values()) or not metrics["batch_count"].is_integer():
        return None
    metrics["batch_count"] = int(metrics["batch_count"])
    try:
        rows = deadline_report(model,checkpoint)
    except (ValueError,TypeError,KeyError,OverflowError):
        return None
    summary = {"total":len(rows),
               "on_time":sum(r["status"]=="on_time" for r in rows),
               "late":sum(r["status"]=="late" for r in rows),
               "not_planned":sum(r["status"]=="not_planned" for r in rows)}
    if summary["not_planned"]:
        return None
    return {"sequence":raw["sequence"], **metrics, "ship_by":summary, "verified_best":True}
