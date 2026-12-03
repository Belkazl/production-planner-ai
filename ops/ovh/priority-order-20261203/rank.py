# PP_LEXICOGRAPHIC_RANK_V1. Installed into joint_minibatch.py.
_PP_PRIORITY_KEYS = ('deadlines','duration','cycles','wait','idle')
_PP_PRIORITY_METRICS = {'duration':'duration_minutes','cycles':'batch_count',
                        'wait':'operator_wait_minutes','idle':'machine_idle_minutes'}

def _pp_priority_normalize(order):
    if not isinstance(order,(list,tuple)) or len(order)!=5 or any(not isinstance(k,str) for k in order) or set(order)!=set(_PP_PRIORITY_KEYS):
        return None
    return tuple(order)

def _pp_priority_rank(plan, model, order):
    order = _pp_priority_normalize(order)
    if order is None or not isinstance(plan,dict) or plan.get('valid') is False or plan.get('partial') is True:
        return None
    try:
        report = deadline_report(model,plan)
        if any(row['status']=='not_planned' for row in report):
            return None
        late = sum(row['status']=='late' for row in report)
        rank = []
        for criterion in order:
            if criterion=='deadlines':
                rank.append(late)
                continue
            value=_pp_joint_secondary_metric(plan,_PP_PRIORITY_METRICS[criterion])
            if value is None:
                return None
            if criterion=='cycles':
                if not value.is_integer() or value>9007199254740991:
                    return None
                rank.append(int(value))
            else:
                number=math.floor(value*100+0.5)
                if number>9007199254740991:
                    return None
                rank.append(number)
        return tuple(rank)
    except (ValueError,TypeError,KeyError,OverflowError):
        return None

def _pp_priority_prefers(candidate,prior,model,order):
    a,b=_pp_priority_rank(candidate,model,order),_pp_priority_rank(prior,model,order)
    return a is not None and (b is None or a<b)
