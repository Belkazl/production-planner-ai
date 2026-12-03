"""Guarded update of the actual worker, account bridge, and UI."""
from pathlib import Path
import ast,sys
root=Path(sys.argv[1])
out=Path(sys.argv[2])
out.mkdir(parents=True,exist_ok=True)
def replace(s,a,b):
    if s.count(a)!=1:
        raise RuntimeError("source anchor drift: "+a[:100]+" count="+str(s.count(a)))
    return s.replace(a,b,1)

name="joint_minibatch.py"
s=(root/name).read_text(encoding="utf-8")
assert "PP_GA_WORKER_SECONDARY_TIEBREAK_V1" in s
if "PP_GA_REFERENCE_TIEBREAK_V2" not in s:
    old="if best is None or _pp_joint_secondary_prefers(objective, score, sim, best[0], best[2], lambda plan: deadline_score(normalized, plan, (0.0,))):"
    new="if best is None or _pp_joint_reference_prefers(objective, score, sim, best[0], best[2], normalized, ga.get('_PP_SERVER_CONTINUATION_FLOOR')):"
    s=replace(s,old,new)
    s+="\n"+Path(__file__).with_name("worker_helper.py").read_text(encoding="utf-8")+"\n"
ast.parse(s)
(out/name).write_text(s,encoding="utf-8")

name="full_runtime_adapter.py"
s=(root/name).read_text(encoding="utf-8")
if "PP_GA_TERMINAL_CHECKPOINT_V2" not in s:
    anchor="    install_joint_minibatch_search(ga, normalized, objective=objective, pins=pins,"
    s=replace(s,anchor,
        "    # PP_GA_TERMINAL_CHECKPOINT_V2\n"
        "    from .joint_minibatch import _pp_joint_verified_prefers\n"
        "    ga['_PP_SERVER_CONTINUATION_FLOOR']=opts.get('_pp_server_continuation_floor')\n"+anchor)
    old="""                if (now_check-state['best_checked_at']>=1.5 or not state.get('verified_checkpoint') or
                    _pp_joint_checkpoint_needs_genome(ga,state.get('verified_checkpoint'),sim_arg,objective_arg)):"""
    new="""                joint=ga.get('_PP_JOINT_BATCH_STATE')
                joint_best=(isinstance(joint,dict) and joint.get('version')=='joint-minibatch-v1-20261124'
                    and joint.get('evaluating') is not True and int(joint.get('feasible') or 0)>0)
                if (joint_best or now_check-state['best_checked_at']>=1.5 or not state.get('verified_checkpoint') or
                    _pp_joint_checkpoint_needs_genome(ga,state.get('verified_checkpoint'),sim_arg,objective_arg)):"""
    s=replace(s,old,new)
    old="""                        if (old is None or objective_arg!='duration' or
                            float(live['duration_minutes'])<=float(old['duration_minutes'])+1e-8):"""
    new="""                        if ((joint_best and live.get('_pp_verified_checkpoint_v1')) or
                            old is None or (not joint_best and (objective_arg!='duration' or
                            float(live['duration_minutes'])<=float(old['duration_minutes'])+1e-8))):"""
    s=replace(s,old,new)
    old="""    if (objective=='duration' and best_checkpoint and
        float(best_checkpoint['duration_minutes'])+1e-6<float(result.get('duration_minutes',float('inf')))):
        result=copy.deepcopy(best_checkpoint)
        result['optimization_prior_best_restored']=True"""
    new="""    if (best_checkpoint and _pp_joint_verified_prefers(best_checkpoint,result,objective,normalized,
            ga.get('_PP_SERVER_CONTINUATION_FLOOR'))):
        terminal_counters={k:copy.deepcopy(result[k]) for k in ('optimization_run','total_generations',
            'generations','population','runtime_ms','history_best','joint_minibatch') if k in result}
        result=copy.deepcopy(best_checkpoint)
        result.update(terminal_counters)
        result['optimization_prior_best_restored']=True"""
    s=replace(s,old,new)
    old="""        try: result['resume_state']=export_resume_state(result,normalized,objective,pins,ga=ga)
        except ContinuationError as ex:raise FullGAError(str(ex)) from ex"""
    new="""        if not (result.get('optimization_prior_best_restored') is True and
                result.get('_pp_verified_checkpoint_v1') is True and isinstance(result.get('resume_state'),dict)):
            try: result['resume_state']=export_resume_state(result,normalized,objective,pins,ga=ga)
            except ContinuationError as ex:raise FullGAError(str(ex)) from ex"""
    s=replace(s,old,new)
ast.parse(s)
(out/name).write_text(s,encoding="utf-8")

name="python-ga-upstream.mjs"
s=(root/name).read_text(encoding="utf-8")
if "PP_GA_SERVER_REFERENCE_V2" not in s:
    old="""      const r=await call(principal,'/internal/jobs','POST',{model,options:args});
      if(r.status!==202||!/^[0-9a-f]{32}$/.test(r.body.job_id||''))
        return response({ok:false,error:r.status===409?'optimization_running_stop_first':'ga_worker_unavailable'},r.status===409?409:503);
      const previousResult=continuing&&current?.state==='completed'&&current.modelKey===modelKey?current.result:null;
      const requestedGenome=normalizeBatchGenome(args.resume_plan?.batch_genome||args.resume_state?.batch_genome,model);
      const previousGenome=normalizeBatchGenome(previousResult?.batch_genome||previousResult?.resume_state?.batch_genome,model);
      const continuationFloor=previousResult&&requestedGenome&&previousGenome&&JSON.stringify(requestedGenome)===JSON.stringify(previousGenome)?previousResult:null;"""
    new="""      const previousResult=continuing&&current?.state==='completed'&&current.modelKey===modelKey?current.result:null;
      const requestedGenome=normalizeBatchGenome(args.resume_plan?.batch_genome||args.resume_state?.batch_genome,model);
      const previousGenome=normalizeBatchGenome(previousResult?.batch_genome||previousResult?.resume_state?.batch_genome,model);
      const continuationFloor=previousResult&&requestedGenome&&previousGenome&&JSON.stringify(requestedGenome)===JSON.stringify(previousGenome)?previousResult:null;
      // PP_GA_SERVER_REFERENCE_V2: derive only from this account's verified completed result.
      delete args._pp_server_continuation_floor;
      const metricKeys=['duration_minutes','batch_count','operator_wait_minutes','machine_idle_minutes'];
      if(continuationFloor?.valid===true&&continuationFloor.partial!==true&&
         Array.isArray(continuationFloor.operations)&&continuationFloor.operations.length&&
         metricKeys.every(k=>typeof continuationFloor[k]==='number'&&Number.isFinite(continuationFloor[k])&&continuationFloor[k]>=0)){
        args._pp_server_continuation_floor=Object.fromEntries(metricKeys.map(k=>[k,continuationFloor[k]]));
      }
      const r=await call(principal,'/internal/jobs','POST',{model,options:args});
      if(r.status!==202||!/^[0-9a-f]{32}$/.test(r.body.job_id||''))
        return response({ok:false,error:r.status===409?'optimization_running_stop_first':'ga_worker_unavailable'},r.status===409?409:503);"""
    s=replace(s,old,new)
    old="          state.result=publicPlan(selected,fresh);state.best=state.result;state.progress=100;"
    new="""          const finalPlan=publicPlan(selected,fresh);
          const objective=finalPlan?._pp_native_schedule_v1?.context?.objective||'duration';
          state.result=keepNativeIncumbent(keepNativeIncumbent(finalPlan,state.continuationFloor,objective,state.modelKey,p=>owned(p,fresh)),state.best,objective,state.modelKey,p=>owned(p,fresh));state.best=state.result;state.progress=100;"""
    s=replace(s,old,new)
(out/name).write_text(s,encoding="utf-8")

name="restart-optimizer-ui.js"
s=(root/name).read_text(encoding="utf-8")
if "PP_GA_UI_DEADLINE_TIE_V2" not in s:
    old=' const deadline=window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,existing);if(deadline!=null)return deadline<0;'
    new=' // PP_GA_UI_DEADLINE_TIE_V2: equal deadlines must not bypass secondary metrics.\n const deadline=window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,existing);if(typeof deadline==="number"&&Number.isFinite(deadline)&&deadline!==0)return deadline<0;'
    s=replace(s,old,new)
(out/name).write_text(s,encoding="utf-8")
print("GA_TERMINAL_SECONDARY_ALL_LAYERS_PATCH_PASS",flush=True)
