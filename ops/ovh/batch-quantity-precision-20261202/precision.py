"""Integer allocation of production quantities, before scheduling.
Preserves exact parent totals, capacity limits and pinned batch identity.
Only the quantity allocation is quantized; the scheduler still uses its
normal full-precision time, resource, material and fitness calculations.
"""
import ast as _bqp_ast
from decimal import Decimal as _BQPDecimal, InvalidOperation as _BQPInvalid, ROUND_FLOOR as _BQP_FLOOR, ROUND_HALF_UP as _BQP_NEAREST

_BQP_MARKER = "PP_BATCH_QUANTITY_PRECISION_V1"
_BQP_NOISE = _BQPDecimal("0.00000001")
_BQP_COUNT_UNITS = {"pcs","pc","piece","pieces","count","ea","item","items","unit","units",
                    "\u0448\u0442","\u0448\u0442\u0443\u043a\u0430","\u0448\u0442\u0443\u043a\u0438","\u0448\u0442\u0443\u043a","\u0435\u0434","\u0435\u0434\u0438\u043d\u0438\u0446\u0430","\u0435\u0434\u0438\u043d\u0438\u0446\u044b"}

def _bqp_decimal(value):
    try:
        n = _BQPDecimal(str(value))
    except (_BQPInvalid, ValueError, TypeError):
        raise ValueError("batch_precision_invalid_quantity") from None
    if not n.is_finite() or n < 0:
        raise ValueError("batch_precision_invalid_quantity")
    return n

def _bqp_scale(order, model, fallback_unit=""):
    unit = order.get("unit") or order.get("quantity_unit") or model.get("quantity_unit") or fallback_unit or ""
    unit = "".join(str(unit).casefold().split()).replace(".", "")
    return 1 if unit in _BQP_COUNT_UNITS else 100

def _bqp_exact_ticks(value, scale, error):
    scaled = _bqp_decimal(value) * scale
    nearest = scaled.to_integral_value(rounding=_BQP_NEAREST)
    if abs(scaled - nearest) > _BQP_NOISE:
        raise ValueError(error)
    return int(nearest)

def _bqp_capacity_ticks(cap, scale, total):
    if cap is None:
        return total
    c = _bqp_decimal(cap)
    if c == 0:
        return total
    scaled = c * scale
    return min(total, int(scaled.to_integral_value(rounding=_BQP_FLOOR)))

def _bqp_pin_data(order, model, locks, oid):
    scale = _bqp_scale(order, model)
    fixed = {}
    pinned_indices = set()
    for lock in locks or ():
        if not isinstance(lock, dict):
            continue
        parent = lock.get("order", lock.get("order_id", lock.get("parent_order_id")))
        if parent is None or str(parent).strip() != str(oid).strip():
            continue
        bi = lock.get("batch", lock.get("batch_index", 1))
        try:
            index = int(bi) - 1
        except (ValueError, TypeError, OverflowError):
            raise ValueError("batch_precision_invalid_locked_batch") from None
        if index < 0:
            raise ValueError("batch_precision_invalid_locked_batch")
        pinned_indices.add(index)
        value = lock.get("batch_quantity")
        if value is None:
            continue
        ticks = _bqp_exact_ticks(value, scale, "batch_precision_locked_quantity_not_representable")
        if ticks < 1 or (index in fixed and fixed[index] != ticks):
            raise ValueError("batch_precision_conflicting_locked_quantity")
        fixed[index] = ticks
    return fixed, pinned_indices

def _pp_batch_precision_validate_inputs(model, locks):
    for order in model.get("orders") or []:
        qty = order.get("quantity")
        if qty is None:
            qty = order.get("area", 0)
        _bqp_exact_ticks(qty, _bqp_scale(order, model), "batch_precision_order_quantity_not_representable")
        _bqp_pin_data(order, model, locks, order.get("id"))

def _pp_batch_precision_sizes_v1(qty, cap, sizes, order, model, locked_operations=None, oid=None, extra_locks=()):
    scale = _bqp_scale(order, model)
    total = _bqp_exact_ticks(qty, scale, "batch_precision_order_quantity_not_representable")
    if total == 0:
        return [0.0]
    max_ticks = _bqp_capacity_ticks(cap, scale, total)
    if max_ticks < 1:
        raise ValueError("batch_precision_capacity_below_minimum")
    if not isinstance(sizes, (list, tuple)) or not sizes:
        raise ValueError("batch_precision_empty_proposal")
    raw = [_bqp_decimal(x) * scale for x in sizes]
    if abs(sum(raw, _BQPDecimal(0)) - total) > max(_BQPDecimal("0.0001"), _BQPDecimal(total) * _BQPDecimal("0.000000000001")):
        raise ValueError("batch_precision_proposal_volume_mismatch")
    locks = list(extra_locks or ()) + list(locked_operations or ())
    fixed, pinned = _bqp_pin_data(order, model, locks, oid if oid is not None else order.get("id"))
    count = len(raw)
    if pinned and max(pinned) >= count:
        raise ValueError("batch_precision_missing_locked_batch")
    if any(v > max_ticks for v in fixed.values()) or sum(fixed.values()) > total:
        raise ValueError("batch_precision_locked_capacity_conflict")

    # Keep the proposed number and order of batches whenever representable.
    # A non-integral capacity can require one additional batch after flooring.
    # Never renumber or silently resize a manually fixed batch.
    min_count = (total + max_ticks - 1) // max_ticks
    target_count = min(total, max(min_count, count))
    if pinned and target_count != count:
        raise ValueError("batch_precision_locked_batch_count_conflict")
    if target_count < count:
        raw = raw[:target_count-1] + [sum(raw[target_count-1:], _BQPDecimal(0))]
    elif target_count > count:
        raw += [_BQPDecimal(0)] * (target_count-count)
    count = target_count
    open_indices = [i for i in range(count) if i not in fixed]
    remainder = total - sum(fixed.values())
    if not len(open_indices) <= remainder <= len(open_indices)*max_ticks:
        raise ValueError("batch_precision_locked_volume_conflict")

    ticks = [fixed[i] if i in fixed else min(max_ticks,max(1,int(x.to_integral_value(rounding=_BQP_FLOOR))))
             for i,x in enumerate(raw)]
    delta = total - sum(ticks)
    # First distribute one tick by largest fractional remainder (or largest
    # excess when reducing). Any further redistribution is bounded by capacity.
    if delta > 0:
        priority = sorted(open_indices,key=lambda i:(raw[i]-ticks[i],-i),reverse=True)
        for i in priority:
            if delta == 0: break
            if ticks[i] < max_ticks:
                ticks[i] += 1
                delta -= 1
        for i in priority:
            if delta == 0: break
            add = min(delta,max_ticks-ticks[i])
            ticks[i] += add
            delta -= add
    elif delta < 0:
        priority = sorted(open_indices,key=lambda i:(ticks[i]-raw[i],-i),reverse=True)
        for i in priority:
            if delta == 0: break
            if ticks[i] > 1:
                ticks[i] -= 1
                delta += 1
        for i in priority:
            if delta == 0: break
            take = min(-delta,ticks[i]-1)
            ticks[i] -= take
            delta += take
    if delta or sum(ticks)!=total or any(x<1 or x>max_ticks for x in ticks):
        raise ValueError("batch_precision_allocation_infeasible")
    if any(ticks[i]!=v for i,v in fixed.items()):
        raise ValueError("batch_precision_locked_quantity_changed")
    # JSON-compatible numbers at the scheduler boundary. Every calculation
    # uses these values; integer ticks, not floating sums, enforce conservation.
    return [v/scale for v in ticks]

def _pp_batch_precision_install_ast(tree):
    """Patch the effective native batch-expansion function at its size boundary.
    No private engine source is exported, no source hash check is bypassed.
    Refuse to start a changed/incompatible engine instead of guessing.
    """
    ast = _bqp_ast
    defs = [n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="_pp_expand_capacity_batches"]
    if not defs:
        raise RuntimeError("batch_precision_native_expansion_missing")
    function = defs[-1]
    names = {n.id for n in ast.walk(function) if isinstance(n,ast.Name)}
    strings = {n.value for n in ast.walk(function) if isinstance(n,ast.Constant) and isinstance(n.value,str)}
    if not {"qty","cap","sizes","src","model","oid"}.issubset(names) or not {"_batch_quantity","_parent_order_id"}.issubset(strings):
        raise RuntimeError("batch_precision_native_expansion_contract_changed")
    args = {a.arg for a in function.args.args+function.args.kwonlyargs}
    if "locked_operations" not in args:
        raise RuntimeError("batch_precision_native_locks_contract_changed")
    locations = []
    for node in ast.walk(function):
        for _, statements in ast.iter_fields(node):
            if not isinstance(statements,list):
                continue
            for i, stmt in enumerate(statements):
                if not isinstance(stmt,ast.Assign) or len(stmt.targets)!=1:
                    continue
                target,value = stmt.targets[0],stmt.value
                if isinstance(target,ast.Name) and target.id=="cnt" and isinstance(value,ast.Call) and isinstance(value.func,ast.Name) and value.func.id=="len" and len(value.args)==1 and isinstance(value.args[0],ast.Name) and value.args[0].id=="sizes":
                    # The count must feed the subsequent synthetic-order loop.
                    following=statements[i+1:i+3]
                    if any(isinstance(n,ast.For) and isinstance(n.iter,ast.Call) and isinstance(n.iter.func,ast.Name) and n.iter.func.id=="enumerate" and n.iter.args and isinstance(n.iter.args[0],ast.Name) and n.iter.args[0].id=="sizes" for n in following):
                        locations.append((statements,i,stmt))
    if len(locations)!=1:
        raise RuntimeError("batch_precision_native_size_boundary_changed")
    body,i,anchor=locations[0]
    new=ast.parse("sizes = _pp_batch_precision_sizes_v1(qty, cap, sizes, src, model, locked_operations, oid)").body[0]
    body.insert(i,ast.copy_location(new,anchor))
    return ast.fix_missing_locations(tree)


# The joint genome is authoritative. Both its seed and every accepted
# chromosome are quantized BEFORE any equipment or timing calculations.
def _bqp_floor_value(value, discrete):
    scale = 1 if discrete else 100
    return int((_bqp_decimal(value)*scale).to_integral_value(rounding=_BQP_FLOOR))/scale

def _bqp_order_with_unit(ga, model, order):
    if order.get("unit") or order.get("quantity_unit") or model.get("quantity_unit"):
        return order
    fallback = ga.get("_pp_batch_order_unit")
    return dict(order, unit=fallback(order) if callable(fallback) else "")

def _bqp_spec_quantity(quantity, discrete):
    scale = 1 if discrete else 100
    try:
        return _bqp_exact_ticks(quantity,scale,"batch_precision_order_quantity_not_representable")/scale
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex

def _bqp_validate_model_precision(ga, model, pins):
    for order in model.get("orders") or []:
        src = _bqp_order_with_unit(ga,model,order)
        try:
            _bqp_exact_ticks(_quantity(order),_bqp_scale(src,model),"batch_precision_order_quantity_not_representable")
            _bqp_pin_data(src,model,pins,order.get("id"))
        except ValueError as ex:
            raise JointContractError(str(ex)) from ex

def _bqp_default_sizes(ga, model, order, defaults):
    src = _bqp_order_with_unit(ga,model,order)
    qty = _quantity(order)
    cap = ga["_pp_order_batch_capacity"](model,order)
    scale = _bqp_scale(src,model)
    try:
        total = _bqp_exact_ticks(qty,scale,"batch_precision_order_quantity_not_representable")
        maximum = _bqp_capacity_ticks(cap,scale,total)
        if maximum < 1:
            raise ValueError("batch_precision_capacity_below_minimum")
        if (total+maximum-1)//maximum > MAX_PARTS:
            raise ValueError("joint_initial_partition_too_large")
        sizes = _pp_batch_precision_sizes_v1(qty,cap,list(defaults),src,model)
        if len(sizes)>MAX_PARTS:
            raise ValueError("joint_initial_partition_too_large")
        return sizes
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex

def _bqp_genome_sizes(spec, sizes, oid):
    scale=1 if spec.discrete else 100
    try:
        total=_bqp_exact_ticks(spec.quantity,scale,"batch_precision_order_quantity_not_representable")
        maximum=_bqp_capacity_ticks(spec.maximum,scale,total)
        # Already quantized candidates take the inexpensive path.
        ticks=[int(round(v*scale)) for v in sizes]
        if (sum(ticks)==total and all(0<t<=maximum for t in ticks)
            and all(abs(v*scale-t)<=1e-8 for v,t in zip(sizes,ticks))):
            return tuple(t/scale for t in ticks)
        order={"id":oid,"unit":"pcs" if spec.discrete else "m2"}
        result=_pp_batch_precision_sizes_v1(spec.quantity,spec.maximum,list(sizes),order,{})
        return tuple(result)
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex

def _bqp_install_selected_sizes_before_count(node, order_name, helper_name):
    # The original joint hook replaced enumerate(sizes) AFTER cnt=len(sizes).
    # If capacity flooring adds a batch, that leaves stale batch_count.
    # Run the existing choose_sizes hook once BEFORE cnt is computed.
    ast=_bqp_ast
    locations=[]
    for parent in ast.walk(node):
        for _, statements in ast.iter_fields(parent):
            if not isinstance(statements,list):
                continue
            for i,stmt in enumerate(statements):
                if not isinstance(stmt,ast.Assign) or len(stmt.targets)!=1:
                    continue
                target,value=stmt.targets[0],stmt.value
                if not (isinstance(target,ast.Name) and target.id=="cnt"
                        and isinstance(value,ast.Call) and isinstance(value.func,ast.Name)
                        and value.func.id=="len" and len(value.args)==1
                        and isinstance(value.args[0],ast.Name) and value.args[0].id=="sizes"):
                    continue
                following=statements[i+1:i+3]
                if any(isinstance(n,ast.For) and isinstance(n.iter,ast.Call)
                       and isinstance(n.iter.func,ast.Name) and n.iter.func.id=="enumerate"
                       and n.iter.args and isinstance(n.iter.args[0],ast.Name)
                       and n.iter.args[0].id=="sizes" for n in following):
                    locations.append((statements,i,stmt))
    if len(locations)!=1:
        raise JointContractError("batch_precision_native_size_boundary_changed")
    statements,i,anchor=locations[0]
    call=ast.Call(func=ast.Name(id=helper_name,ctx=ast.Load()),
                  args=[ast.Name(id=order_name,ctx=ast.Load()),ast.Name(id="sizes",ctx=ast.Load())],keywords=[])
    assign=ast.Assign(targets=[ast.Name(id="sizes",ctx=ast.Store())],value=call)
    statements.insert(i,ast.copy_location(assign,anchor))
    ast.fix_missing_locations(node)
