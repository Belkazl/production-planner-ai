
# PP_BATCH_QUANTITY_LATTICE_V2
# New partitions are born on an integer lattice. Never generate a fractional
# chromosome in physical units and repair it after decoding.
_bqp_previous_default_sizes = _bqp_default_sizes
_bqp_native_diversity_seed = _diversity_seed
_bqp_native_mutate = mutate
_bqp_native_shift_partition = _shift_partition

def _bqp_lattice_scale(spec):
    return 1 if spec.discrete else 100

def _bqp_lattice_exact(value, scale):
    try:
        return _bqp_exact_ticks(value,scale,"batch_precision_off_lattice")
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex

def _bqp_lattice_floor(value, scale):
    try:
        return int((_bqp_decimal(value)*scale).to_integral_value(rounding=_BQP_FLOOR))
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex

def _bqp_lattice_checked(spec, sizes):
    scale=_bqp_lattice_scale(spec)
    total=_bqp_lattice_exact(spec.quantity,scale)
    maximum=_bqp_lattice_floor(spec.maximum,scale)
    ticks=tuple(_bqp_lattice_exact(v,scale) for v in sizes)
    _require(bool(ticks) and all(0<t<=maximum for t in ticks),
             "joint_genome_partition_capacity")
    _require(sum(ticks)==total,"joint_genome_conservation")
    return ticks

def _bqp_genome_sizes(spec, sizes, oid):
    # The genome validator is now strict: it cannot silently repair proposals.
    scale=_bqp_lattice_scale(spec)
    return tuple(t/scale for t in _bqp_lattice_checked(spec,sizes))

def _greedy(quantity, capacities, discrete):
    scale=1 if discrete else 100
    remaining=_bqp_lattice_exact(quantity,scale)
    caps=tuple(_bqp_lattice_floor(c,scale) for c in capacities)
    _require(remaining>0 and bool(caps) and min(caps)>0,"joint_initial_partition_empty")
    sizes=[]
    while remaining:
        _require(len(sizes)<MAX_PARTS,"joint_initial_partition_too_large")
        take=min(remaining,caps[len(sizes)%len(caps)])
        sizes.append(take)
        remaining-=take
    return tuple(v/scale for v in sizes)

def _bqp_default_sizes(ga, model, order, defaults, pins=()):
    # Fresh starts construct a seed directly from integer capacity and order
    # ticks. Only the legacy manually pinned baseline retains its old shape.
    oid=str(order.get("id"))
    if any(str(p.get("order"))==oid for p in (pins or ()) if isinstance(p,dict)):
        return _bqp_previous_default_sizes(ga,model,order,defaults)
    src=_bqp_order_with_unit(ga,model,order)
    discrete=_bqp_scale(src,model)==1
    scale=1 if discrete else 100
    qty=_bqp_spec_quantity(_quantity(order),discrete)
    cap=ga["_pp_order_batch_capacity"](model,order)
    try:
        total=_bqp_lattice_exact(qty,scale)
        maximum=_bqp_capacity_ticks(cap,scale,total)
    except ValueError as ex:
        raise JointContractError(str(ex)) from ex
    _require(maximum>0,"batch_precision_capacity_below_minimum")
    return list(_greedy(qty,(maximum/scale,),discrete))

def _bqp_tick_specs(specs):
    # Native discrete split/transfer/rebalance operations already use integer
    # arithmetic. Feed those operations integer ticks for ALL quantity units.
    result={}
    for oid,spec in specs.items():
        scale=_bqp_lattice_scale(spec)
        q=_bqp_lattice_exact(spec.quantity,scale)
        maximum=_bqp_lattice_floor(spec.maximum,scale)
        caps=tuple(_bqp_lattice_floor(c,scale) for c in spec.capacities)
        _require(q>0 and maximum>0 and bool(caps) and min(caps)>0,"batch_precision_capacity_below_minimum")
        result[oid]=OrderSpec(spec.order_id,q,maximum,True,caps)
    return result

def _bqp_tick_genome(genome, specs):
    parts=genome.mapping()
    return Genome(tuple(genome.sequence),tuple(
        (oid,_bqp_lattice_checked(specs[oid],parts[oid])) for oid in genome.sequence))

def _bqp_tick_frozen(frozen, specs):
    return {oid:_bqp_lattice_checked(specs[oid],parts) for oid,parts in (frozen or {}).items()}

def _bqp_physical_genome(genome, specs):
    if genome is None:
        return None
    parts=genome.mapping()
    return Genome(tuple(genome.sequence),tuple(
        (oid,tuple(_bqp_lattice_exact(v,1)/_bqp_lattice_scale(specs[oid])
                   for v in parts[oid])) for oid in genome.sequence))

def _diversity_seed(base, specs, frozen, mode, offset):
    scaled=_bqp_tick_specs(specs)
    candidate=_bqp_native_diversity_seed(_bqp_tick_genome(base,specs),scaled,
                                       _bqp_tick_frozen(frozen,specs),mode,offset)
    return _bqp_physical_genome(candidate,specs)

def mutate(genome, specs, rng, frozen=None, *args, **kwargs):
    scaled=_bqp_tick_specs(specs)
    candidate=_bqp_native_mutate(_bqp_tick_genome(genome,specs),scaled,rng,
                                _bqp_tick_frozen(frozen,specs),*args,**kwargs)
    return _bqp_physical_genome(candidate,specs)

def _shift_partition(genome, specs, frozen, oid, batch, quantity):
    # A shift-window cut is a continuous time-derived upper bound. Floor
    # that bound BEFORE proposing a new partition; never round it upward.
    scale=_bqp_lattice_scale(specs[oid])
    cut=_bqp_lattice_floor(quantity,scale)
    if cut<=0:
        return None
    candidate=_bqp_native_shift_partition(_bqp_tick_genome(genome,specs),
        _bqp_tick_specs(specs),_bqp_tick_frozen(frozen,specs),oid,batch,cut)
    return _bqp_physical_genome(candidate,specs)

def _bqp_import_legacy_genome(value, specs, pins):
    # Explicit migration boundary for unlocked historical saved candidates.
    # A fixed partition must never be silently changed. The saved plan itself
    # is not edited; only the proposed continuation seed can be migrated.
    raw=value.json() if isinstance(value,Genome) else value
    if not isinstance(raw,dict) or not isinstance(raw.get("partitions"),list):
        return value
    result=copy.deepcopy(raw)
    pinned={str(p.get("order")) for p in (pins or ()) if isinstance(p,dict)}
    for row in result["partitions"]:
        if not isinstance(row,dict) or row.get("order_id") not in specs or not isinstance(row.get("sizes"),list):
            return value
        oid=row["order_id"]
        spec=specs[oid]
        sizes=row["sizes"]
        try:
            _bqp_lattice_checked(spec,sizes)
            continue
        except JointContractError:
            pass
        if oid in pinned:
            raise JointContractError("batch_precision_legacy_pinned_partition_requires_review")
        scale=_bqp_lattice_scale(spec)
        try:
            upper=_bqp_decimal(spec.maximum)+_BQPDecimal(1)/scale
            if not sizes or any(_bqp_decimal(v)<=0 or _bqp_decimal(v)>upper for v in sizes):
                raise ValueError("joint_genome_partition_capacity")
            unit="pcs" if spec.discrete else "m2"
            new=_pp_batch_precision_sizes_v1(spec.quantity,spec.maximum,sizes,{"id":oid,"unit":unit},{})
            _require(1<=len(new)<=MAX_PARTS,"joint_genome_partition_size")
            _bqp_lattice_checked(spec,new)
            row["sizes"]=new
        except ValueError as ex:
            raise JointContractError(str(ex)) from ex
    return result
