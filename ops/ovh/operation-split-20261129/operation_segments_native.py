"""Native operation allocation, independent from upstream batch partitioning.

The native timing/compatibility/material allocator remains authoritative.
A scratch reservation ledger is committed only after an entire logical
operation has been allocated and its quantities and consumption reconcile.
"""
import ast
import base64
import dis
import bisect
import gzip
import math
import os
import types
from copy import deepcopy
from pathlib import Path

EPS=1e-8
LEDGERS=("emp_busy","eq_busy","consumptions")
DISCRETE={"pcs","pc","piece","pieces","unit","units","шт"}


def _n(value):
    x=float(value)
    if not math.isfinite(x):
        raise ValueError("invalid operation quantity or time")
    return x


def _close(a,b):
    return math.isclose(_n(a),_n(b),rel_tol=1e-8,abs_tol=1e-7)


def _qty(order):
    return _n(order.get("quantity",order.get("area",order.get("batch_quantity"))))


def _scaled_order(order,quantity):
    result=dict(order)
    result["quantity"]=quantity
    result["area"]=quantity
    # Capacity expansion uses _batch_quantity for the native timing profile.
    # Only this temporary allocation view is scaled; the original batch metadata
    # and the final exported batch identity/quantity remain unchanged.
    for key in ("batch_quantity","_batch_quantity"):
        if key in result:
            result[key]=quantity
    return result


def _copy_context(ctx):
    clone=dict(ctx)
    for key in LEDGERS:
        if not isinstance(ctx.get(key),dict):
            raise ValueError("native reservation ledger changed")
        clone[key]={rid:list(intervals) for rid,intervals in ctx[key].items()}
    return clone


def _commit(ctx,trial):
    for key in LEDGERS:
        ctx[key].clear()
        ctx[key].update(trial[key])


def _machine_map(ctx):
    eq=ctx.get("equipment") or []
    return {str(e["id"]):e for e in (eq.values() if isinstance(eq,dict) else eq)}


def _policy(op):
    if "allow_interrupt" in op:
        return op["allow_interrupt"] is True
    if "allow_split" in op:
        return op["allow_split"] is True
    # Existing processes without a split flag keep a conservative migration
    # default for quantity-based packing and quality sorting only. All other
    # operations may opt in explicitly; physical cycles remain indivisible
    # unless their technology explicitly permits interruption.
    return str(op.get("id","")).upper() in {"OP_PACK","PACK_OP","OP_SORT","SORT_OP"} or str(op.get("name","")).strip().casefold() in {"packaging","packing","упаковка","qa packing","sorting","sorting and quality control","quality control","сортировка и контроль","сортировка","контроль качества","qa sorting"}


def _rate_machine(eq):
    p=eq.get("timing_profile") or {}
    mode=str(p.get("timing_mode",p.get("mode",""))).lower()
    return mode in {"rate","throughput","per_unit","unit_rate","units_per_hour","min_per_unit"}

    
def _fixed_work_machine(op,eq):
    """Fixed *work duration* is not necessarily an indivisible machine cycle."""
    p=eq.get("timing_profile") or {}
    mode=str(p.get("timing_mode",p.get("mode",""))).lower()
    if mode not in {"fixed","fixed_time","fixed_duration",""}:
        return False
    if op.get("allow_interrupt") is True:
        return True
    # The migration default applies only to actual sorting/packing stations,
    # never to a kiln, dryer, or unrelated fixed-cycle machine.
    return _policy(op) and str(eq.get("kind") or "").strip().casefold() in {"sorting","packaging"} and (
        str(op.get("id","")).upper() in {"OP_PACK","PACK_OP","OP_SORT","SORT_OP"}
        or str(op.get("name","")).strip().casefold() in {"packaging","packing","упаковка","qa packing","sorting","sorting and quality control","quality control","сортировка и контроль","сортировка","контроль качества","qa sorting"})


def _part_equipment_view(ctx,op,qids,duration):
    """Override fixed work duration in the disposable allocation view only.

    The native allocator still chooses compatible equipment, employee windows,
    resource availability and materials. The original model and its full
    duration are never changed. Any alternative allocation or non-proportional
    native timing is rejected by the caller.
    """
    targets={str(rid) for rid in qids if _fixed_work_machine(op,_machine_map(ctx)[str(rid)])}
    if not targets:
        return {}
    def adjust(eq):
        if not isinstance(eq,dict) or str(eq.get("id")) not in targets:
            return eq
        clone=dict(eq)
        profile=dict(clone.get("timing_profile") or {})
        if profile:
            profile["duration_min"]=duration
            for key in ("fixed_duration_min","fixed_min","cycle_min","cycle_duration_min"):
                if key in profile:
                    profile[key]=duration
            clone["timing_profile"]=profile
        if "duration_min" in clone:
            clone["duration_min"]=duration
        return clone
    def adjusted(container):
        if isinstance(container,list):
            return [adjust(eq) for eq in container]
        if isinstance(container,dict):
            return {key:adjust(eq) for key,eq in container.items()}
        return container
    saved={}
    for key in ("equipment","autoclaves"):
        if key in ctx:
            saved[key]=ctx[key]
            ctx[key]=adjusted(ctx[key])
    if isinstance(ctx.get("model"),dict):
        saved["model"]=ctx["model"]
        ctx["model"]=dict(ctx["model"])
        for key in ("equipment","autoclaves"):
            if key in ctx["model"]:
                ctx["model"][key]=adjusted(ctx["model"][key])
    return saved


def _setup_parameter(order,key):
    for field in ("parameters","production_parameters"):
        values=order.get(field) or {}
        if isinstance(values,dict) and values.get(key) is not None:
            return str(values[key]).strip()
    value=order.get(key)
    return None if value is None else str(value).strip()


def _machine_setup_rules(ctx,op,eids,qid):
    """Recognize the setup engine's equipment selector and state contract.

    Unknown rule schemas affecting the operation are not guessed at.
    """
    rules=(ctx.get("model") or {}).get("setup_rules") or []
    eq=_machine_map(ctx).get(str(qid),{})
    kind=str(eq.get("kind") or "").strip().casefold()
    names={"*",str(qid).casefold(),str(eq.get("name") or "").strip().casefold(),kind,"kind:"+kind}
    names.discard("")
    relevant=[]
    for rule in rules:
        if not isinstance(rule,dict):
            return None
        ref=rule.get("equipment_ref")
        aliases=rule.get("equipment_ids",rule.get("equipment_id"))
        if ref is None and aliases is not None:
            refs=aliases if isinstance(aliases,(list,tuple)) else [aliases]
            if not any(str(r).strip().casefold() in names for r in refs):
                continue
            # The established transition engine uses equipment_ref, not aliases.
            return None
        if ref is None or ref=="":
            ref="*"
        if not isinstance(ref,(str,int)):
            return None
        if str(ref).strip().casefold() not in names:
            # Explicitly unrelated equipment never blocks this interval.
            continue
        if any(rule.get(key) for key in ("operation_id","operation_ids","employee_id","resource_ref","resource_refs","initial_state","initial_setup")):
            return None
        if not isinstance(rule.get("setup_parameter"),str) or not rule["setup_parameter"].strip():
            return None
        try:
            if _n(rule.get("duration_min"))<0:
                return None
        except (ValueError,TypeError):
            return None
        relevant.append(rule)
    return relevant


def _transition_without_setup(rules,previous,next_order):
    if previous is None or next_order is None:
        # The existing transition engine has no changeover before first use.
        return True
    for key in dict.fromkeys(r["setup_parameter"] for r in rules):
        old,new=_setup_parameter(previous,key),_setup_parameter(next_order,key)
        if old is None or new is None or old=="" or new=="":
            return False
        if old==new:
            continue
        chosen=None
        rank=-1
        for rule in rules:
            if rule["setup_parameter"]!=key:
                continue
            source=str(rule.get("from_state") or "*")
            target=str(rule.get("to_state") or "*")
            if source not in ("*",old) or target not in ("*",new):
                continue
            specificity=int(source!="*")+int(target!="*")
            if specificity>rank:
                chosen,rank=rule,specificity
        if chosen is None or chosen.get("forbidden") or _n(chosen["duration_min"])>EPS:
            return False
    return True


def _setup_window_safe(ctx,op,order,eids,qids,start,end,history,parts):
    """Check only the actual neighboring machine states of this candidate.

    If inserting an operation needs a positive/forbidden/unknown transition,
    leave it to the existing setup-aware scheduler. Never delete or assume a
    required setup is free. Existing reservations remain authoritative.
    """
    model=ctx.get("model") or {}
    if not model.get("setup_rules"):
        return True
    orders={str(o.get("id")):o for o in model.get("orders",[]) if isinstance(o,dict)}
    orders[str(order.get("id"))]=order
    for qid in qids:
        rules=_machine_setup_rules(ctx,op,eids,qid)
        if rules is None:
            return False
        if not rules:
            continue
        previous=None
        following=None
        before=-math.inf
        after=math.inf
        # The native ledger may contain future reservations from an earlier
        # scheduled batch. Map the immediate neighbors to actual order state.
        events=[]
        for row in history or ():
            if str(qid) not in {str(x) for x in row.get("equipment_ids",[])}:
                continue
            if row.get("is_setup") or row.get("phase")=="setup" or row.get("type")=="setup":
                continue
            row_order=orders.get(str(row.get("order",row.get("order_id"))))
            events.append((_n(row["start_min"]),_n(row["end_min"]),row_order))
        for alloc in parts:
            if str(qid) in {str(x) for x in alloc[3]}:
                events.append((_n(alloc[0]),_n(alloc[1]),order))
        for a,b in ctx["eq_busy"].get(qid,[]):
            a,b=_n(a),_n(b)
            if a<end-EPS and b>start+EPS:
                return False
            if b<=start+EPS and b>before:
                before=b
                previous=(a,b)
            elif a>=end-EPS and a<after:
                after=a
                following=(a,b)
        def state(interval):
            if interval is None:
                return True,None
            matches=[o for a,b,o in events if _close(a,interval[0]) and _close(b,interval[1])]
            if len(matches)!=1 or matches[0] is None:
                return False,None
            return True,matches[0]
        ok1,old=state(previous)
        ok2,new=state(following)
        if not ok1 or not ok2:
            return False
        # Keep any existing positive-duration state change intact; only
        # insert a candidate when both new adjacencies require no changeover.
        if not (_transition_without_setup(rules,old,new)
                and _transition_without_setup(rules,old,order)
                and _transition_without_setup(rules,order,new)):
            return False
    return True


def _merge_intervals(spans,start,end):
    out=[]
    for a,b in sorted((max(start,_n(a)),min(end,_n(b))) for a,b in spans if b>start and a<end):
        if b<=a+EPS:
            continue
        if out and a<=out[-1][1]+EPS:
            out[-1]=(out[-1][0],max(b,out[-1][1]))
        else:
            out.append((a,b))
    return out


def _intersect_intervals(left,right):
    out=[]
    i=j=0
    while i<len(left) and j<len(right):
        a,b=left[i]
        c,d=right[j]
        s,e=max(a,c),min(b,d)
        if e>s+EPS:
            out.append((s,e))
        if b<=d:
            i+=1
        else:
            j+=1
    return out


def _available_windows(ctx,eids,qids,start,end):
    """Intersect all resource calendars and remove all existing reservations.

    No assumption about time of day, number of breaks, or their duration.
    """
    if end<=start+EPS:
        return []
    free=[(start,end)]
    for rid in eids:
        spans=(ctx.get("emp_windows") or {}).get(rid)
        if spans is None:
            return []
        free=_intersect_intervals(free,_merge_intervals(spans,start,end))
    eq_cal=ctx.get("eq_windows") or {}
    for rid in qids:
        if rid in eq_cal:
            free=_intersect_intervals(free,_merge_intervals(eq_cal[rid],start,end))
    busy=[]
    for key,rids in (("emp_busy",eids),("eq_busy",qids)):
        for rid in rids:
            busy.extend(ctx[key].get(rid,[]))
    blocked=_merge_intervals(busy,start,end)
    available=[]
    j=0
    for a,b in free:
        while j<len(blocked) and blocked[j][1]<=a+EPS:
            j+=1
        cursor=a
        k=j
        while k<len(blocked) and blocked[k][0]<b-EPS:
            s,e=blocked[k]
            if s>cursor+EPS:
                available.append((cursor,min(s,b)))
            cursor=max(cursor,e)
            if cursor>=b-EPS:
                break
            k+=1
        if cursor<b-EPS:
            available.append((cursor,b))
    return available


def _calendar_end(ctx,eids,qids):
    limits=[]
    for rid in eids:
        spans=(ctx.get("emp_windows") or {}).get(rid)
        if not spans:
            raise ValueError("unknown employee availability")
        limits.append(max(_n(b) for _,b in spans))
    for rid in qids:
        spans=(ctx.get("eq_windows") or {}).get(rid)
        if spans is not None:
            if not spans:
                raise ValueError("equipment unavailable")
            limits.append(max(_n(b) for _,b in spans))
    if not limits:
        raise ValueError("unknown operation horizon")
    return min(limits)


def _consumption(allocations):
    totals={}
    for alloc in allocations:
        for mid,amount,consumable in alloc[4]:
            if consumable:
                totals[str(mid)]=totals.get(str(mid),0.0)+_n(amount)
    return totals


def _same_consumption(left,right):
    return set(left)==set(right) and all(_close(left[k],right[k]) for k in left)


def _part_op(op,fraction):
    result=dict(op)
    if "duration_min" in result:
        result["duration_min"]=_n(result["duration_min"])*fraction
    return result


def allocate_operation_segments(native,ctx,order,op,earliest,packaging_only=False,history=None):
    """Allocate one logical operation in the earliest feasible working intervals.

    Each physical interval retains the original batch identity. The native
    allocator checks and reserves each interval. Breaks and other gaps never
    become employee work or material consumption. Commit only a complete,
    quantity-conserving candidate; otherwise retain the ordinary allocation.
    """
    def whole():
        return [(*native(ctx,order,op,earliest),None)]
    if not _policy(op):
        return whole()
    try:
        total=_qty(order)
        if total<=EPS:
            return whole()
        baseline_ctx=_copy_context(ctx)
    except (TypeError,ValueError,KeyError):
        return whole()
    baseline=None
    baseline_error=None
    try:
        baseline=native(baseline_ctx,order,op,earliest)
    except RuntimeError as error:
        baseline_error=error
    def fallback():
        if baseline is None:
            raise baseline_error
        _commit(ctx,baseline_ctx)
        return [(*baseline,None)]
    try:
        unit=str(order.get("unit",(ctx.get("model") or {}).get("quantity_unit",""))).casefold()
        discrete=unit in DISCRETE
        if discrete and not _close(total,round(total)):
            return fallback()
        equipment=_machine_map(ctx)
        if baseline is not None:
            s,e,eids,qids,muses=baseline
            duration=_n(e)-_n(s)
            if duration<=EPS or s<=earliest+EPS or not eids or not qids:
                return fallback()
            limit=float(e)
            expected_materials=_consumption([baseline])
        else:
            # A long interruptible operation can be feasible even if no one
            # contiguous slot exists. Prove proportional timing and consumption
            # with two isolated native reservations before considering it.
            probe=min(total/4, max(1.0,total/20)) if not discrete else float(max(1,math.floor(total/10)))
            if probe<=EPS or 2*probe>=total-EPS:
                return fallback()
            def preview(amount):
                copy=_copy_context(ctx)
                return native(copy,_scaled_order(order,amount),_part_op(op,amount/total),earliest)
            one=preview(probe)
            two=preview(2*probe)
            eids,qids=one[2],one[3]
            if not eids or not qids or set(eids)!=set(two[2]) or set(qids)!=set(two[3]):
                return fallback()
            if not _close(two[1]-two[0],2*(one[1]-one[0])):
                return fallback()
            expected_materials={k:v*total/probe for k,v in _consumption([one]).items()}
            if not _same_consumption(_consumption([two]),{k:v*2*probe/total for k,v in expected_materials.items()}):
                return fallback()
            duration=(one[1]-one[0])*total/probe
            if duration<=EPS:
                return fallback()
            limit=_calendar_end(ctx,eids,qids)
        if packaging_only and any(equipment[str(rid)].get("kind")!="packaging" for rid in qids):
            return fallback()
        for rid in qids:
            eq=equipment[str(rid)]
            if any(eq.get(k) for k in ("calendar","work_schedule","schedule","shift")) and rid not in (ctx.get("eq_windows") or {}):
                return fallback()
        # A full operation takes precedence over fragmentation if it can be
        # completed before or at the same time as the ordinary allocation.
        windows=_available_windows(ctx,eids,qids,float(earliest),limit)
        if not windows:
            return fallback()
        per_unit=duration/total
        trial=_copy_context(ctx)
        remaining=total
        parts=[]
        def attempt(amount,begin,end):
            tmp=_copy_context(trial)
            try:
                full=_close(amount,total)
                saved={} if full else _part_equipment_view(tmp,op,qids,per_unit*amount)
                try:
                    alloc=native(tmp,order if full else _scaled_order(order,amount),
                                 op if full else _part_op(op,amount/total),begin)
                finally:
                    tmp.update(saved)
                a,b,staff,machines,_=alloc
                if a<begin-EPS or b>end+EPS or b<=a or not _close(b-a,per_unit*amount):
                    return None
                if set(staff)!=set(eids) or set(machines)!=set(qids):
                    return None
                if not _setup_window_safe(trial,op,order,staff,machines,a,b,history,parts):
                    return None
                return alloc,tmp
            except RuntimeError:
                return None
        # Calculation mode describes duration, not whether the work can stop.
        # Fixed work durations are scaled only for an interruptible operation;
        # unapproved physical cycles are always left whole.
        can_interrupt=all(_rate_machine(equipment[str(rid)]) or
                          _fixed_work_machine(op,equipment[str(rid)]) for rid in qids)
        for a,b in windows:
            if b-a+EPS>=duration:
                candidate=attempt(total,a,b)
                if candidate is not None:
                    alloc,tmp=candidate
                    if (baseline is None or alloc[0]<baseline[0]-EPS) and _same_consumption(_consumption([alloc]),expected_materials):
                        _commit(ctx,tmp)
                        return [(*alloc,None)]
        if not can_interrupt:
            return fallback()
        # First use exact fractional minutes. Some native timing profiles
        # impose a one-minute minimum; if the residual seconds cannot be
        # allocated, retry leaving a full minute for the last segment.
        for minimum_minutes in (0.0,1.0):
            if minimum_minutes>0 and duration<2*minimum_minutes:
                break
            trial=_copy_context(ctx)
            remaining=total
            parts=[]
            minimum=minimum_minutes/per_unit
            if discrete:
                minimum=float(math.ceil(minimum-EPS))
            for a,b in windows:
                if remaining<=EPS:
                    break
                q=min(remaining,(b-a)/per_unit)
                if discrete:
                    q=float(math.floor(q+EPS))
                if minimum>0 and EPS<remaining-q<minimum-EPS:
                    q=remaining-minimum
                if q<=EPS or q+EPS<minimum:
                    continue
                accepted=attempt(q,a,b)
                if accepted is None:
                    continue
                alloc,trial=accepted
                parts.append((*alloc,q))
                remaining-=q
                if len(parts)>64:
                    return fallback()
            if remaining<=EPS and len(parts)>=2 and _close(sum(p[5] for p in parts),total):
                break
        if remaining>EPS or len(parts)<2 or not _close(sum(p[5] for p in parts),total):
            return fallback()
        if baseline is not None and (parts[0][0]>=baseline[0]-EPS or parts[-1][1]>baseline[1]+EPS):
            return fallback()
        if not _same_consumption(_consumption(parts),expected_materials):
            return fallback()
        _commit(ctx,trial)
        return parts
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        return fallback()


def _logical_count(rows,model):
    """Physical rows stay visible to native overlap and precedence checks."""
    if not any("segment_index" in r or "segment_count" in r for r in rows):
        return len(rows),[]
    groups={}
    singles=set()
    errors=[]
    orders={str(o.get("id")):o for o in model.get("orders",[])}
    operations={}
    for tp in model.get("technical_processes",[]):
        for op in tp.get("operations",[]):
            operations[str(tp.get("id")),str(op.get("id"))]=op
    def identity(r):
        return (str(r.get("order")),str(r.get("batch_id",r.get("batch",1))),str(r.get("operation_id")),r.get("sequence"))
    count=0
    try:
        for r in rows:
            key=identity(r)
            if "segment_index" in r or "segment_count" in r:
                groups.setdefault(key,[]).append(r)
            else:
                count+=1
                singles.add(key)
        for key,group in groups.items():
            count+=1
            first=group[0]
            n=len(group)
            order=orders.get(key[0])
            op=operations.get((str(first.get("technical_process_id")),key[2]))
            if op is None or not _policy(op) or key in singles or n<2:
                raise ValueError("invalid logical segment identity or policy")
            expected=first.get("batch_quantity")
            if expected is None:
                if order is None:
                    raise ValueError("unknown order quantity")
                expected=_qty(order)
            expected=_n(expected)
            full=0.0
            last=-math.inf
            unit=str(first.get("batch_unit",(order or {}).get("unit",model.get("quantity_unit","")))).casefold()
            for i,r in enumerate(sorted(group,key=lambda r:_n(r["start_min"])),1):
                if type(r.get("segment_index")) is not int or r["segment_index"]!=i or type(r.get("segment_count")) is not int or r["segment_count"]!=n:
                    raise ValueError("missing or duplicated segment")
                if str(r.get("technical_process_id"))!=str(first.get("technical_process_id")) or set(r.get("equipment_ids",[]))!=set(first.get("equipment_ids",[])) or set(r.get("employee_ids",[]))!=set(first.get("employee_ids",[])):
                    raise ValueError("inconsistent segment resources")
                a,b,d,q=map(_n,(r["start_min"],r["end_min"],r["duration_min"],r["operation_quantity"]))
                if q<=0 or b<=a or a<last-EPS or not _close(b-a,d) or not _close(q,r.get("quantity",q)):
                    raise ValueError("invalid physical segment")
                if unit in DISCRETE and not _close(q,round(q)):
                    raise ValueError("fractional discrete unit")
                if "batch_quantity" in r and not _close(r["batch_quantity"],expected):
                    raise ValueError("batch quantity changed")
                full+=q
                last=b
            if expected<=0 or not _close(full,expected):
                raise ValueError("logical operation lost quantity")
    except (ValueError,TypeError,KeyError,OverflowError):
        errors.append("invalid_independent_operation_segments")
    return count,errors


def _native_nodes(source_path,names):
    seen=set()
    def scan(source,depth=0):
        if depth>5 or len(source)>12000000 or source in seen or not any("def "+name in source for name in names):
            return
        seen.add(source)
        try:tree=ast.parse(source)
        except (SyntaxError,ValueError):return
        for node in ast.walk(tree):
            if isinstance(node,ast.FunctionDef) and node.name in names:
                yield node,tree
            elif isinstance(node,ast.Constant) and isinstance(node.value,str) and any("def "+name in node.value for name in names):
                yield from scan(node.value,depth+1)
    if source_path is not None and Path(source_path).is_file():
        # Extract top-level declarations without parsing the surrounding
        # generated application. Original compiler context is checked below.
        import re
        text = Path(source_path).read_text()
        pattern = r"^def (?:" + "|".join(map(re.escape,names)) + r")\s*\("
        for match in re.finditer(pattern, text, re.MULTILINE):
            tail = text[match.start():]
            boundary = re.search(r"\n(?=[^\s#])", tail)
            yield from scan(tail[:boundary.start()+1] if boundary else tail)
    raw=os.environ.get("PP_GENERIC_CORE_B64","")
    if raw:
        yield from scan(raw)
        try:
            data=base64.b64decode(raw)
            if data.startswith(bytes([31,139])):
                data=gzip.decompress(data)
            yield from scan(data.decode())
        except (ValueError,UnicodeError,OSError):pass


def _code_signature(code):
    """Compare native instructions, ignoring only line-layout NOPs/caches.

    Branch destinations and exception regions are normalized to instruction
    indices. Names, constants, locals and all meaningful opcodes must match.
    """
    instructions=[i for i in dis.get_instructions(code) if i.opname not in {"NOP","CACHE","EXTENDED_ARG"}]
    offsets=[i.offset for i in instructions]
    jump_ops=set(dis.hasjabs)|set(dis.hasjrel)
    def index(offset):
        return bisect.bisect_left(offsets,offset)
    def operand(i):
        if i.opcode in jump_ops and isinstance(i.argval,int):
            return index(i.argval)
        return i.arg
    operations=tuple((i.opname,operand(i)) for i in instructions)
    exceptions=tuple((index(x.start),index(x.end),index(x.target),x.depth,x.lasti)
                     for x in dis.Bytecode(code).exception_entries)
    return ((operations,exceptions),code.co_names,code.co_varnames,code.co_freevars,code.co_cellvars,
            code.co_flags,code.co_argcount,code.co_posonlyargcount,code.co_kwonlyargcount,
            tuple(_code_signature(c) if isinstance(c,types.CodeType) else c for c in code.co_consts))

def _exact_node(fn,nodes):
    if not isinstance(fn,types.FunctionType) or fn.__closure__:
        raise RuntimeError("native segment function contract changed")
    for node,tree in nodes:
        if node.name!=fn.__name__ or node.decorator_list:
            continue
        # The compiler's call layout can depend on module context. Compile
        # the whole exact source module without executing its statements.
        # Also support the isolated declaration-only QA module.
        declarations=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))]
        variants=[tree,ast.Module(body=declarations,type_ignores=[]),ast.Module(body=[node],type_ignores=[])]
        for variant in variants:
            try:
                compiled=compile(variant,"<operation-segment-contract>","exec",dont_inherit=True)
            except (SyntaxError,ValueError,TypeError):
                continue
            pending=list(compiled.co_consts)
            while pending:
                code=pending.pop()
                if not isinstance(code,types.CodeType):
                    continue
                if code.co_name==node.name and _code_signature(code)==_code_signature(fn.__code__):
                    return deepcopy(node)
                pending.extend(code.co_consts)
    raise RuntimeError("exact native segment function unavailable")


def _compile_function(node,ga):
    ns=dict(ga)
    exec(compile(ast.fix_missing_locations(ast.Module(body=[node],type_ignores=[])),"<native-operation-segments>","exec",dont_inherit=True),ns)
    f=ns[node.name]
    # Keep the original shared namespace for all other native hooks.
    return types.FunctionType(f.__code__,ga,node.name,f.__defaults__,f.__closure__)


def _rewrite_sequence(node):
    sites=[]
    for parent in ast.walk(node):
        for field,statements in ast.iter_fields(parent):
            if not isinstance(statements,list):
                continue
            for i,statement in enumerate(statements):
                if isinstance(statement,ast.Assign) and isinstance(statement.value,ast.Call) and isinstance(statement.value.func,ast.Name) and statement.value.func.id=="_pp_schedule_operation":
                    sites.append((parent,field,statements,i))
    if len(sites)!=1:
        raise RuntimeError("native allocation call is ambiguous")
    parent,field,body,i=sites[0]
    call=body[i]
    if not isinstance(parent,ast.For) or field!="body" or len(call.value.args)!=4 or [a.id if isinstance(a,ast.Name) else None for a in call.value.args]!=["ctx","order","op","earliest"]:
        raise RuntimeError("native allocation loop changed")
    if len(call.targets)!=1 or not isinstance(call.targets[0],ast.Tuple) or [a.id for a in call.targets[0].elts]!=["s","e","eids","qids","muses"]:
        raise RuntimeError("native operation tuple changed")
    tail=body[i+1:]
    if len(tail)!=4 or not isinstance(tail[-1],ast.Expr) or not isinstance(tail[-1].value,ast.Call):
        raise RuntimeError("native operation row contract changed")
    append=tail[-1].value
    if not isinstance(append.func,ast.Attribute) or not isinstance(append.func.value,ast.Name) or append.func.value.id!="rows" or append.func.attr!="append" or len(append.args)!=1 or not isinstance(append.args[0],ast.Dict):
        raise RuntimeError("native row append contract changed")
    # Preserve native row construction, counters, and stage precedence.
    # Only the original allocation site emits additional physical rows.
    pre=ast.parse("_pp_logical_earliest = earliest\n_pp_segment_ready = earliest\n_pp_allocated = _pp_allocate_operation_segments(ctx, order, op, earliest, rows)").body
    loop=ast.parse("for _pp_i, _pp_allocation in enumerate(_pp_allocated, 1):\n    s, e, eids, qids, muses, _pp_q = _pp_allocation\n    earliest = _pp_segment_ready").body[0]
    update=ast.parse("if _pp_q is not None:\n    rows[-1].update(quantity=_pp_q, operation_quantity=_pp_q, segment_index=_pp_i, segment_count=len(_pp_allocated))\n_pp_segment_ready = e").body
    loop.body.extend(tail+update)
    body[i:]=pre+[loop]+ast.parse("earliest = _pp_logical_earliest").body
    node.name="_pp_native_operation_segments_sequence"
    return node


def _rewrite_validator(node):
    target=ast.dump(ast.parse("len(rows) != expected",mode="eval").body,include_attributes=False)
    indices=[i for i,s in enumerate(node.body) if isinstance(s,ast.If) and ast.dump(s.test,include_attributes=False)==target]
    if len(indices)!=1 or [a.arg for a in node.args.args]!=["model","res"]:
        raise RuntimeError("native validation count contract changed")
    i=indices[0]
    node.body[i].test=ast.parse("_pp_count != expected",mode="eval").body
    node.body[i:i]=ast.parse("_pp_count, _pp_segment_errors = _pp_logical_operation_count(rows, model)\nerrs.extend(_pp_segment_errors)").body
    node.name="_pp_native_operation_segments_validator"
    return node


def _fingerprint(function):
    from hashlib import sha256
    def stable(value):
        if isinstance(value, tuple):
            return tuple(stable(item) for item in value)
        if isinstance(value, frozenset):
            return ("frozenset", tuple(sorted(repr(stable(item)) for item in value)))
        return value
    return sha256(repr(stable(_code_signature(function.__code__))).encode()).hexdigest()


def prepare_contract(ga, source_path):
    """Build private function templates during release preparation on the server."""
    seq_key = "_pp_schedule_sequence_unbatched" if callable(ga.get("_pp_schedule_sequence_unbatched")) else "_pp_schedule_sequence"
    nodes = list(_native_nodes(source_path, {"_pp_schedule_sequence", "_pp_validate_generic"}))
    prepared = {}
    for key, rewrite in ((seq_key, _rewrite_sequence), ("_pp_validate_generic", _rewrite_validator)):
        function = ga[key]
        original = _exact_node(function, nodes)
        prepared[key] = (_fingerprint(function), ast.unparse(original),
                         ast.unparse(ast.fix_missing_locations(rewrite(deepcopy(original)))))
    return prepared


def _prepared_node(function, template):
    fingerprint, original, patched = template
    if _fingerprint(function) != fingerprint:
        # Independently verify original instructions if the worker interpreter
        # differs from the release host. Never install against an unknown body.
        tree = ast.parse(original)
        _exact_node(function, [(tree.body[0], tree)])
    return ast.parse(patched).body[0]


def install_native_operation_segments(ga,source_path,pins=None,strict=False,prepared=None,packaging_only=False):
    """Install atomically, leaving the legacy allocator/validator untouched on mismatch."""
    if pins:
        return False
    allocator=ga.get("_pp_schedule_operation")
    sequence_key="_pp_schedule_sequence_unbatched" if callable(ga.get("_pp_schedule_sequence_unbatched")) else "_pp_schedule_sequence"
    sequence=ga.get(sequence_key)
    validator=ga.get("_pp_validate_generic")
    if not all(callable(f) for f in (allocator,sequence,validator)):
        return False
    try:
        if prepared is None:
            nodes=list(_native_nodes(source_path,{"_pp_schedule_sequence","_pp_validate_generic"}))
            seq_node=_rewrite_sequence(_exact_node(sequence,nodes))
            val_node=_rewrite_validator(_exact_node(validator,nodes))
        else:
            seq_node=_prepared_node(sequence,prepared[sequence_key])
            val_node=_prepared_node(validator,prepared["_pp_validate_generic"])
        seq_fn=_compile_function(seq_node,ga)
        val_fn=_compile_function(val_node,ga)
    except (RuntimeError,OSError,SyntaxError,TypeError,AttributeError,ValueError,KeyError):
        if strict:
            raise
        return False
    ga["_pp_allocate_operation_segments"]=lambda ctx,order,op,earliest,rows=None:allocate_operation_segments(ga["_pp_schedule_operation"],ctx,order,op,earliest,packaging_only,history=rows)
    ga["_pp_logical_operation_count"]=_logical_count
    ga[sequence_key]=seq_fn
    ga["_pp_validate_generic"]=val_fn
    return True

