"""Atomic integration of one ranking contract through native search, bridge and UI."""
from pathlib import Path
import ast,base64,json,re,sys,textwrap
root=Path(sys.argv[1])
out=Path(sys.argv[2])
here=Path(__file__).parent
out.mkdir(parents=True,exist_ok=True)
def load(name):return (root/name).read_text(encoding="utf-8")
def write(name,s):
    if name.endswith(".py"):ast.parse(s)
    (out/name).write_text(s,encoding="utf-8")
def once(s,a,b):
    if s.count(a)!=1:raise RuntimeError("priority anchor drift: "+a[:150]+" count="+str(s.count(a)))
    return s.replace(a,b,1)
def function_body_start(s,name):
    tree=ast.parse(s)
    funcs=[n for n in ast.walk(tree) if isinstance(n,ast.FunctionDef) and n.name==name]
    assert len(funcs)==1,name
    return funcs[0],s.splitlines(keepends=True)
def insert_before_statement(s,name,code):
    n,lines=function_body_start(s,name)
    first=n.body[0]
    idx=(n.body[1] if isinstance(first,ast.Expr) and isinstance(first.value,ast.Constant) and isinstance(first.value.value,str) else first).lineno-1
    indent=" "*(n.col_offset+4)
    lines.insert(idx,textwrap.indent(code.rstrip()+"\n",indent))
    return "".join(lines)

# Worker: exact same tuple determines parent ranks, the best genome and the
# independently verified checkpoint. The legacy API keeps its former rule.
s=load("joint_minibatch.py")
assert "PP_GA_REFERENCE_TIEBREAK_V3" in s
if "PP_LEXICOGRAPHIC_RANK_V1" not in s:
    s+="\n"+(here/"rank.py").read_text()+"\n"
    s=insert_before_statement(s,"_score","""priority=ga.get('_PP_PRIORITY_ORDER')
if priority is not None:
    rank=_pp_priority_rank(sim,model,priority)
    _require(rank is not None,'priority_candidate_metrics_invalid')
    return rank""")
    s=once(s,"model, reference=None):\n    \"\"\"Deadlines, selected objective, then Pareto-safe secondary metrics.",
        "model, reference=None, priorities=None):\n    \"\"\"Deadlines, selected objective, then Pareto-safe secondary metrics.")
    s=insert_before_statement(s,"_pp_joint_reference_prefers","""if priorities is not None:
    return _pp_priority_prefers(candidate,prior,model,priorities)""")
    s=once(s,"def _pp_joint_verified_prefers(candidate, prior, objective, model, reference=None):",
        "def _pp_joint_verified_prefers(candidate, prior, objective, model, reference=None, priorities=None):")
    s=insert_before_statement(s,"_pp_joint_verified_prefers","""if priorities is not None:
    if not isinstance(candidate,dict) or candidate.get('valid') is not True or candidate.get('partial') is True:
        return False
    return _pp_priority_prefers(candidate,prior,model,priorities)""")
    s=once(s,"_pp_joint_reference_prefers(objective, score, sim, best[0], best[2], normalized, ga.get('_PP_SERVER_CONTINUATION_FLOOR'))",
        "_pp_joint_reference_prefers(objective, score, sim, best[0], best[2], normalized, ga.get('_PP_SERVER_CONTINUATION_FLOOR'),ga.get('_PP_PRIORITY_ORDER'))")
    # Mark the actual joint search installation, not merely an imported helper.
    n,lines=function_body_start(s,"install_joint_minibatch_search")
    assignments=[x for x in ast.walk(n) if isinstance(x,ast.Assign) and isinstance(x.value,ast.Name) and x.value.id=="optimize" and any(isinstance(t,ast.Subscript) and isinstance(t.value,ast.Name) and t.value.id=="ga" for t in x.targets)]
    assert assignments,"joint optimizer installation contract"
    a=max(assignments,key=lambda x:x.end_lineno)
    lines.insert(a.end_lineno," "*a.col_offset+"ga['_PP_PRIORITY_ENGINE_INSTALLED']=True\n")
    s="".join(lines)
    # Tag the retained verified plan; this is also persisted by the bridge.
    s=once(s,'return {"sequence":raw["sequence"], **metrics, "ship_by":summary, "verified_best":True}',
        '''payload={"sequence":raw["sequence"], **metrics, "ship_by":summary, "verified_best":True}
    order=_pp_priority_normalize(checkpoint.get('optimization_priorities'))
    if order is not None:
        payload["optimization_priorities"]=list(order)
    return payload''')
write("joint_minibatch.py",s)

s=load("full_runtime_adapter.py")
assert "PP_GA_VERIFIED_LIVE_METRICS_V3" in s
if "PP_PRIORITY_RUN_OPTIONS_V1" not in s:
    s=once(s,"    ga['_PP_SERVER_CONTINUATION_FLOOR']=opts.get('_pp_server_continuation_floor')",
        """    # PP_PRIORITY_RUN_OPTIONS_V1: explicit, immutable per-worker preference.
    from .joint_minibatch import _pp_priority_normalize
    priority=_pp_priority_normalize(opts.get('priority_order'))
    if 'priority_order' in opts and priority is None:
        raise FullGAError('ga_priority_order_invalid')
    ga['_PP_PRIORITY_ORDER']=priority
    ga['_PP_SERVER_CONTINUATION_FLOOR']=opts.get('_pp_server_continuation_floor')""")
    s=once(s,"        repair_candidate=lambda sim: _pp_shift_safe_checkpoint(sim, normalized, ga))",
        """        repair_candidate=lambda sim: _pp_shift_safe_checkpoint(sim, normalized, ga))
    if priority is not None and not ga.get('_PP_PRIORITY_ENGINE_INSTALLED'):
        raise FullGAError('ga_priority_engine_requires_generic_model')""")
    s=once(s,"                state['best_preview']=checked\n                state['verified_checkpoint']=checked",
        """                if priority is not None:checked['optimization_priorities']=list(priority)
                state['best_preview']=checked
                state['verified_checkpoint']=checked""")
    s=once(s,"                state['best_seq']=1\n","                state['best_seq']=1\n                state['priority_checkpoint_packet']=(1,checked)\n")
    s=once(s,"normalized,ga.get('_PP_SERVER_CONTINUATION_FLOOR'))))):",
        "normalized,ga.get('_PP_SERVER_CONTINUATION_FLOOR'),priority)))):")
    s=once(s,"                        state['best_preview']=live\n",
        "                        if priority is not None:live['optimization_priorities']=list(priority)\n                        state['best_preview']=live\n")
    s=once(s,"                            state['verified_checkpoint']=live\n",
        "                            state['verified_checkpoint']=live\n                            state['priority_checkpoint_packet']=(state['best_seq'],live)\n")
    s=once(s,"        checkpoint=state.get('verified_checkpoint')\n        checkpoint_seq=int(state.get('best_seq') or 0)",
        "        checkpoint_seq,checkpoint=state.get('priority_checkpoint_packet',(0,None))")
    s=once(s,"_pp_metric_publish_original({**_pp_metric_status, 'candidate_metrics': _pp_live_metrics})",
        "_pp_metric_publish_original({**_pp_metric_status, 'best_preview':checkpoint, 'candidate_metrics': _pp_live_metrics})")
    s=once(s,"ga.get('_PP_SERVER_CONTINUATION_FLOOR'))):\n        terminal_counters=",
        "ga.get('_PP_SERVER_CONTINUATION_FLOOR'),priority)):\n        terminal_counters=")
    s=once(s,"    result.pop('_pp_verified_checkpoint_v1',None)",
        "    if priority is not None:result['optimization_priorities']=list(priority)\n    result.pop('_pp_verified_checkpoint_v1',None)")
write("full_runtime_adapter.py",s)

# Bridge: validate the new options before creating a job, carry the immutable
# order per job, and compare under that same order even after continuation.
s=load("python-ga-upstream.mjs")
assert "PP_GA_SERVER_DEADLINE_BEST_V3" in s
if "PP_LEXICOGRAPHIC_RANK_V1" not in s:
    rank=(here/"rank.js").read_text()
    s=rank+"\n"+s
    s=once(s,"const compareNative=function compareNative(candidate,prior,objective,model,reference){",
        """const compareNative=function compareNative(candidate,prior,objective,model,reference,priorities){
 const priority=ppPriorityNormalize(priorities);
 if(priority)return ppPriorityCompare(candidate,prior,model,priority)>=0;""")
    s=once(s,"function keepNativeIncumbent(candidate,prior,objective,modelKey,owns,model,reference){",
        "function keepNativeIncumbent(candidate,prior,objective,modelKey,owns,model,reference,priorities){")
    s=once(s,"!sameConstraints(a.context,b.context)||!compareNative(candidate,prior,objective,model,reference))return candidate;",
        """!(priorities?a.context?.pin_key===b.context?.pin_key:sameConstraints(a.context,b.context))||
    !compareNative(candidate,prior,objective,model,reference,priorities))return candidate;""")
    s=once(s,"    const asyncStart=args.__pp_async_start===true;",
        """    const priorityOrder=Object.hasOwn(args,'priority_order')?ppPriorityNormalize(args.priority_order):null;
    if(Object.hasOwn(args,'priority_order')&&!priorityOrder)return response({ok:false,error:'invalid_ga_priority_order'},422);
    if(priorityOrder){
      args.priority_order=priorityOrder;
      // Preserve the native continuation schema; the actual score is the
      // five-dimensional tuple, not this legacy compatibility objective.
      args.objective='duration';
    }
    const asyncStart=args.__pp_async_start===true;""")
    s=once(s,"if(asyncStart&&current.modelKey===modelKey)",
        "if(asyncStart&&current.modelKey===modelKey&&(!priorityOrder||JSON.stringify(priorityOrder)===JSON.stringify(current.priorityOrder)))")
    s=once(s,"const selectedGenome=hasSelectedGenome?normalizeBatchGenome(clientPlan.batch_genome,model):null;",
        """const selectedGenome=hasSelectedGenome?normalizeBatchGenome(clientPlan.batch_genome,model):
        (priorityOrder&&sameModel&&!clientPlan?.order_sequence?.length&&current?.state==='completed'&&current.result?.valid===true?
          normalizeBatchGenome(current.result.batch_genome||current.result.resume_state?.batch_genome,model):null);""")
    s=once(s,"if(selectedGenome&&Array.isArray(clientPlan.order_sequence)", "if(selectedGenome&&Array.isArray(clientPlan?.order_sequence)")
    s=once(s,"const nativeCandidate=selectNativeResumeState(current,modelKey,args.objective||'duration');",
        """const previousPriority=ppPriorityNormalize(current?.result?.optimization_priorities||current?.best?.optimization_priorities);
      const nativeCandidate=priorityOrder&&JSON.stringify(priorityOrder)!==JSON.stringify(previousPriority)?null:
        selectNativeResumeState(current,modelKey,args.objective||'duration');""")
    s=once(s,"      state.continuationFloor=continuationFloor;",
        "      state.continuationFloor=continuationFloor;\n      state.priorityOrder=priorityOrder;")
    s=once(s,"    jobs.set(principal,restored);\n    return restored;",
        "    restored.priorityOrder=ppPriorityNormalize(restored.result?.optimization_priorities||restored.best?.optimization_priorities);\n    jobs.set(principal,restored);\n    return restored;")
    s=once(s,"    const checked=verifiedWorkerCheckpoint(raw,model);\n    if(checked){",
        """    const checked=verifiedWorkerCheckpoint(raw,model);
    if(checked){
      if(!state.priorityOrder)state.priorityOrder=ppPriorityNormalize(raw?.optimization_priorities);
      if(state.priorityOrder)checked.optimization_priorities=state.priorityOrder.slice();""")
    old="compareNative(checked,state.best,objective,model,state.continuationFloor)"
    s=once(s,old,old[:-1]+",state.priorityOrder)")
    old="compareNative(checkedCandidate,state.best,objective,model,state.continuationFloor)"
    assert s.count(old)==2
    s=s.replace(old,old[:-1]+",state.priorityOrder)")
    old="compareNative(remoteBest,localBest,stopObjective,stoppedModel,job.continuationFloor)"
    s=once(s,old,old[:-1]+",job.priorityOrder||ppPriorityNormalize(remoteBest?.optimization_priorities))")
    old="compareNative(checked,stoppedBest,stopObjective,stoppedModel,job.continuationFloor)"
    s=once(s,old,old[:-1]+",job.priorityOrder||ppPriorityNormalize(checked?.optimization_priorities))")
    for scope,assignment,retained in (("fresh","state.result","state.result"),("model","const retained","retained")):
        old=f"{assignment}=keepNativeIncumbent(keepNativeIncumbent(finalPlan,state.continuationFloor,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor),state.best,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor);"
        new=f"""if(!state.priorityOrder)state.priorityOrder=ppPriorityNormalize(finalPlan?.optimization_priorities||selected?.optimization_priorities);
          {assignment}=keepNativeIncumbent(keepNativeIncumbent(finalPlan,state.continuationFloor,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor,state.priorityOrder),state.best,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor,state.priorityOrder);
          if(state.priorityOrder&&{retained}){retained}.optimization_priorities=state.priorityOrder.slice();"""
        s=once(s,old,new)
    # Carry the priority through both the progress and SSE reader. Preserve
    # the exact old wire format for old clients and test fixtures.
    s=once(s,"return {sequence:raw.sequence,metrics:Object.fromEntries(keys.map(k=>[k,raw[k]])),\n    ship_by:{total:ship.total,on_time:ship.on_time,late:ship.late,not_planned:ship.not_planned},verified_best:true};",
        """const priority=ppPriorityNormalize(raw.optimization_priorities);
 return {sequence:raw.sequence,metrics:Object.fromEntries(keys.map(k=>[k,raw[k]])),
    ship_by:{total:ship.total,on_time:ship.on_time,late:ship.late,not_planned:ship.not_planned},verified_best:true,
    ...(priority?{optimization_priorities:priority}:{})};""")
write("python-ga-upstream.mjs",s)

s=load("restart-optimizer-ui.js")
assert "PP_GA_UI_VERIFIED_METRICS_V3" in s
if "PP_PRIORITY_UI_TRANSPORT_V1" not in s:
    s=once(s,"const updated={...body,generations:config.generations,population:config.population};",
        """// PP_PRIORITY_UI_TRANSPORT_V1: only actual user-initiated optimization.
     const priority=window.__PP_PRIORITY_ORDER_V1__?.begin?.();
     const updated={...body,generations:config.generations,population:config.population,
      ...(priority?{priority_order:priority,objective:"duration"}:{})};""")
    s=once(s,'const prefersNew=(candidate,existing,key)=>{\n if(!candidate||candidate.valid===false||candidate.partial===true)return false;',
        '''const prefersNew=(candidate,existing,key)=>{
 if(!candidate||candidate.valid===false||candidate.partial===true)return false;
 const priority=window.__PP_PRIORITY_ORDER_V1__?.compare?.(candidate,existing);
 if(priority!=null)return priority<0;''')
    s=once(s,'window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,prior)??(Number(candidate[metric])>Number(prior[metric])+0.01?1:0)',
        'window.__PP_PRIORITY_ORDER_V1__?.compare?.(candidate,prior)??window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,prior)??(Number(candidate[metric])>Number(prior[metric])+0.01?1:0)')
write("restart-optimizer-ui.js",s)

s=load("stop-ui.js")
if "PP_PRIORITY_STOP_RANK_V1" not in s:
    s=once(s,"function record(p){\n if(!running || !valid(p))return;\n const score=Number(p[key()]);\n if(items.some(x=>Math.abs(x.score-score)<.0001))return;",
        """// PP_PRIORITY_STOP_RANK_V1
function priorityStopCompare(a,b){
 return window.__PP_PRIORITY_ORDER_V1__?.compare?.(a,b)??(Number(a[key()])-Number(b[key()]));
}
function record(p){
 if(!running || !valid(p))return;
 const score=Number(p[key()]);
 if(items.some(x=>priorityStopCompare(x.plan,p)===0))return;""")
    assert s.count("sort((a,b)=>a.score-b.score)")>=2
    s=s.replace("sort((a,b)=>a.score-b.score)","sort((a,b)=>priorityStopCompare(a.plan,b.plan))")
    for a,b in (("accepted","fallback"),("plan","prevPlan")):
        old=f"window.__PP_ORDER_SHIP_BY_V1__?.compare?.({a},{b})??"
        s=once(s,old,f"window.__PP_PRIORITY_ORDER_V1__?.compare?.({a},{b})??"+old)
write("stop-ui.js",s)

s=load("auth-runtime.js")
if "/* PP_PRIORITY_ORDER_V1 */" not in s:
    assert "PP_PLAN_OVERVIEW_DETAILS_V1" in s
    def encoded(text):return json.dumps(base64.b64encode(text.encode()).decode())
    js=(here/"rank.js").read_text()+"\n"+(here/"priority-ui.js").read_text()
    css=(here/"priority.css").read_text()
    s=once(s,"async function ppAuthenticatedHandler(req){","async function ppPriorityOrderOriginalHandler(req){")
    s+="\n/* PP_PRIORITY_ORDER_V1 */\n"
    s+="const ppPriorityOrderJs=Buffer.from("+encoded(js)+",\"base64\").toString(\"utf8\");\n"
    s+="const ppPriorityOrderCss=Buffer.from("+encoded(css)+",\"base64\").toString(\"utf8\");\n"
    s+="""
async function ppAuthenticatedHandler(req){
 const response=await ppPriorityOrderOriginalHandler(req);
 if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;
 const html=await response.text();
 let output=html;
 if(html.includes('id="ppPlanOverviewDetailsJs"')&&!html.includes('id="ppMetricPrioritiesJs"')){
  output=html.replace(/<\\/head\\s*>/i,()=>'<style id="ppMetricPrioritiesCss">'+ppPriorityOrderCss+'</style></head>')
   .replace(/<\\/body\\s*>/i,()=>'<script id="ppMetricPrioritiesJs">'+ppPriorityOrderJs+'</script></body>');
 }
 const headers=new Headers(response.headers);
 headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
 return new Response(output,{status:response.status,statusText:response.statusText,headers});
}
"""
write("auth-runtime.js",s)
print("PP_PRIORITY_INTEGRATION_PATCH_PASS",flush=True)


# Apply the integrity repair to the already patched current native source.
# The existing release pipeline remains unchanged; every anchor is fail-closed.
s=(out/"joint_minibatch.py").read_text(encoding="utf-8")
if "PP_PLAN_INTEGRITY_V1" not in s:
    s=once(s,"        verify_constraints(model, copy.deepcopy(sim), pins or [], ga)\n",
        "        verify_constraints(model, copy.deepcopy(sim), pins or [], ga)\n        pi_audit(model,sim)\n")
    s=once(s,"        for candidate in seeds:\n            _pins_accept(candidate, pins)\n        individuals = _diverse_population(seeds, seeds, specs, rng, frozen,\n            population, evaluated_keys, required=seeds[:1])",
        """        required=seeds[:1]
        if not pins and deadline_offsets(normalized):
            sequence=deadline_sequence(normalized,default.sequence)
            parts=default.mapping()
            parts.update(frozen)
            deadline_default=validate_genome(Genome(sequence,tuple((oid,parts[oid]) for oid in sequence)),specs,frozen)
            if deadline_default not in seeds:seeds.insert(0,deadline_default)
            required=list(dict.fromkeys([deadline_default]+required))[:population]
        for candidate in seeds:
            _pins_accept(candidate, pins)
        individuals = _diverse_population(seeds, seeds, specs, rng, frozen,
            population, evaluated_keys, required=required)""")
    s+="\n# PP_PLAN_INTEGRITY_V1\n"+(here/"integrity.py").read_text(encoding="utf-8")+"\n"
if "PP_INTEGRITY_REJECTION_DIAGNOSTICS_V4" not in s:
    s=once(s,"                        except InfeasibleCandidate:\n                            evaluated = None; state['rejected'] += 1",
        """                        except InfeasibleCandidate as error:
                            # PP_INTEGRITY_REJECTION_DIAGNOSTICS_V4
                            pi_record_rejection(state,error)
                            evaluated = None; state['rejected'] += 1""")
    s=once(s,"                            if type(error).__name__ != 'PinConstraintError':\n                                raise\n                            evaluated = None; state['rejected'] += 1",
        """                            if type(error).__name__ != 'PinConstraintError':
                                raise
                            pi_record_rejection(state,error)
                            evaluated = None; state['rejected'] += 1""")
    s=once(s,"            _require(best is not None, 'joint_no_feasible_solution')",
        "            if best is None:pi_no_feasible(state)")
write("joint_minibatch.py",s)

s=(out/"full_runtime_adapter.py").read_text(encoding="utf-8")
if "PP_PLAN_INTEGRITY_V1" not in s:
    s=once(s,"    original = _wc_prepare_model(original)",
        """    from .joint_minibatch import pi_normalize, pi_install_materials, deadline_sequence
    original = pi_normalize(original)
    original = _wc_prepare_model(original)""")
    s=once(s,"    normalized = _wc_restore_model(normalized, original)","    normalized = pi_normalize(_wc_restore_model(normalized, original))")
    s=once(s,"    ga['install_model'](normalized)\n    gens=","    ga['install_model'](normalized)\n    pi_install_materials(ga,normalized)\n    gens=")
    s=once(s,"                hint=order_ids\n            initial=ga['_pp_schedule_sequence'](normalized,hint)",
        "                hint=order_ids\n            if not continuing and priority and priority[0]=='deadlines':\n                hint=list(deadline_sequence(normalized,hint))\n            initial=ga['_pp_schedule_sequence'](normalized,hint)")
    s=once(s,"        stated=float(sim['duration_minutes'])",
        "        from .joint_minibatch import pi_audit\n        pi_audit(model,sim)\n        stated=float(sim['duration_minutes'])")
    s=once(s,"    if sim.get('_pp_staff_retimed_rows'):",
        "    if sim.get('integrity_version'):plan['integrity_version']=sim['integrity_version']\n    if sim.get('_pp_staff_retimed_rows'):")
    s=once(s,"    result.pop('_pp_verified_checkpoint_v1',None)",
        """    if normalized.get('technical_processes'):
        if result.get('integrity_version')!='resource-integrity-v1':raise FullGAError('integrity_unverified_result')
        result['input_model']=copy.deepcopy(normalized)
    result.pop('_pp_verified_checkpoint_v1',None)
    # PP_PLAN_INTEGRITY_V1""")
# Preserve evidence on the verified incumbent as well as the terminal result.
# A verified incumbent can be retained by the application after the worker exits.
if "PP_INTEGRITY_EVIDENCE_V2" not in s:
    s=once(s,"            plan['_pp_verified_checkpoint_v1']=True",
        """            from .joint_minibatch import pi_attach_evidence, deadline_report
            pi_attach_evidence(plan,model,deadline_report)
            plan['_pp_verified_checkpoint_v1']=True
            # PP_INTEGRITY_EVIDENCE_V2""")
    s=once(s,"        result['input_model']=copy.deepcopy(normalized)",
        """        from .joint_minibatch import pi_attach_evidence, deadline_report
        pi_attach_evidence(result,normalized,deadline_report)""")
if "PP_INTEGRITY_EXACT_RESUME_V3" not in s:
    s=once(s,"            initial=ga['_pp_setup_generic_apply'](normalized,initial)\n            checked=_live_scheduler_preview",
        "            initial=ga['_pp_setup_generic_apply'](normalized,initial)\n            if isinstance(initial,dict):initial.setdefault('order_sequence',list(map(str,hint)))\n            checked=_live_scheduler_preview")
    s=once(s,"        stored=cache.get('best_order')",
        "        stored=sim.get('order_sequence') or cache.get('best_order')")
    s=once(s,"            plan['resume_state']=export_resume_state(plan,model,objective,pins,ga=ga)",
        """            from .joint_minibatch import pi_exact_resume
            plan['resume_state']=pi_exact_resume(plan,model,objective,pins,ga,export_resume_state)
            # PP_INTEGRITY_EXACT_RESUME_V3""")
    # Keep the existing native export block for other modes. In resource mode
    # refresh the selected plan's exact resume envelope after final counters.
    s=once(s,"        pi_attach_evidence(result,normalized,deadline_report)\n    result.pop('_pp_verified_checkpoint_v1',None)",
        """        pi_attach_evidence(result,normalized,deadline_report)
        from .joint_minibatch import pi_exact_resume
        try:result['resume_state']=pi_exact_resume(result,normalized,objective,pins,ga,export_resume_state)
        except (ContinuationError,ValueError,TypeError,KeyError,OverflowError) as ex:raise FullGAError('integrity_exact_resume_failed') from ex
    result.pop('_pp_verified_checkpoint_v1',None)""")
if "PP_INTEGRITY_REJECTION_DIAGNOSTICS_V4" not in s:
    s=once(s,"        raise FullGAError('ga_optimizer_failed') from state['exception']",
        """        # PP_INTEGRITY_REJECTION_DIAGNOSTICS_V4
        from .joint_minibatch import pi_failure_code
        raise FullGAError(pi_failure_code(state['exception'])) from state['exception']""")
write("full_runtime_adapter.py",s)

s=(out/"python-ga-upstream.mjs").read_text(encoding="utf-8")
if "PP_PLAN_INTEGRITY_V1" not in s:
    s=once(s,"const compareNative=function compareNative(candidate,prior,objective,model,reference,priorities){",
        """// PP_PLAN_INTEGRITY_V1
const compareNative=function compareNative(candidate,prior,objective,model,reference,priorities){
 const verified=p=>p?.integrity_version==='resource-integrity-v1';
 if(verified(candidate)!==verified(prior))return verified(prior);""")
    s=once(s,"const continuationFloor=previousResult&&requestedGenome&&previousGenome",
        "const continuationFloor=previousResult?.integrity_version==='resource-integrity-v1'&&requestedGenome&&previousGenome")
if "PP_INTEGRITY_EVIDENCE_V2" not in s:
    s=once(s," const a=candidate._pp_native_schedule_v1,b=prior._pp_native_schedule_v1;",
        """ // PP_INTEGRITY_EVIDENCE_V2: a historical result without its input evidence
 // cannot displace a newly verified complete result.
 if(candidate.integrity_version==='resource-integrity-v1'&&
    (!prior.input_model||typeof prior.input_model!=='object'||Array.isArray(prior.input_model)))return candidate;
 const a=candidate._pp_native_schedule_v1,b=prior._pp_native_schedule_v1;""")
    s=once(s,"'setup_duration_total_minutes','_pp_native_schedule_v1'];",
        "'setup_duration_total_minutes','_pp_native_schedule_v1','integrity_version','input_model','order_deadlines'];")
if "PP_INTEGRITY_EXACT_RESUME_V3" not in s:
    s=once(s,"    (!prior.input_model||typeof prior.input_model!=='object'||Array.isArray(prior.input_model)))return candidate;",
        """    (!prior.input_model||typeof prior.input_model!=='object'||Array.isArray(prior.input_model)||
     prior.resume_state?.version!==2||!prior.resume_state.batch_genome))return candidate;
 // PP_INTEGRITY_EXACT_RESUME_V3""")
    s=once(s,"    const plan=publicPlan(raw,model);\n    if(!plan||plan.valid!==true||plan.partial===true||",
        """    const plan=publicPlan(raw,model);
    if(plan?.integrity_version==='resource-integrity-v1'&&
       (plan.resume_state?.version!==2||!plan.resume_state.batch_genome||!plan.input_model))return null;
    if(!plan||plan.valid!==true||plan.partial===true||""")
write("python-ga-upstream.mjs",s)

s=(out/"restart-optimizer-ui.js").read_text(encoding="utf-8")
if "PP_PLAN_INTEGRITY_V1" not in s:
    s=once(s,"const prefersNew=(candidate,existing,key)=>{\n if(!candidate||candidate.valid===false||candidate.partial===true)return false;",
        """// PP_PLAN_INTEGRITY_V1
const prefersNew=(candidate,existing,key)=>{
 if(!candidate||candidate.valid===false||candidate.partial===true)return false;
 const verified=p=>p?.integrity_version==='resource-integrity-v1';
 if(verified(candidate)!==verified(existing))return verified(candidate);""")
write("restart-optimizer-ui.js",s)
print("PP_PLAN_INTEGRITY_PATCH_PASS",flush=True)
