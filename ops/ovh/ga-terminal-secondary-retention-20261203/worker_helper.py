# PP_GA_REFERENCE_TIEBREAK_V2
def _pp_joint_reference_prefers(objective, score, candidate, prior_score, prior,
                                model, reference=None):
    """Keep an improvement against the trusted continuation reference even
    when the current search incumbent is an incomparable trade-off."""
    keys = {"duration":"duration_minutes", "wait":"operator_wait_minutes",
            "idle":"machine_idle_minutes", "cycles":"batch_count"}
    key = keys.get(objective)
    native = _pp_joint_secondary_prefers(objective, score, candidate, prior_score, prior,
                                         lambda plan: deadline_score(model, plan, (0.0,)))
    if key is None or not isinstance(reference, dict) or deadline_offsets(model):
        return native
    a = _pp_joint_secondary_metric(candidate,key)
    b = _pp_joint_secondary_metric(prior,key)
    if a is None or b is None or abs(a-b)>0.01:
        return native
    if any(_pp_joint_secondary_metric(reference,k) is None for k in keys.values()):
        return native
    def admissible(plan):
        p = _pp_joint_secondary_metric(plan,key)
        r = _pp_joint_secondary_metric(reference,key)
        if p is None or p>r+0.01:
            return False
        if p<r-0.01:
            return True
        for other in keys.values():
            if other==key:
                continue
            x = _pp_joint_secondary_metric(plan,other)
            y = _pp_joint_secondary_metric(reference,other)
            if x is None or x>y+0.01:
                return False
        return True
    ca,pa=admissible(candidate),admissible(prior)
    return ca if ca!=pa else native

def _pp_joint_verified_prefers(candidate, prior, objective, model, reference=None):
    if not isinstance(candidate,dict) or candidate.get("valid") is not True:
        return False
    if not isinstance(prior,dict) or prior.get("valid") is not True:
        return True
    key={"duration":"duration_minutes","wait":"operator_wait_minutes",
         "idle":"machine_idle_minutes","cycles":"batch_count"}.get(objective)
    if key is None:
        return False
    a=_pp_joint_secondary_metric(candidate,key)
    b=_pp_joint_secondary_metric(prior,key)
    if a is None or b is None:
        return False
    return _pp_joint_reference_prefers(objective,
        deadline_score(model,candidate,(a,)),candidate,
        deadline_score(model,prior,(b,)),prior,model,reference)
