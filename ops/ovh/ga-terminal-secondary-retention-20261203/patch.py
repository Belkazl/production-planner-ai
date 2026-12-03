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
if "PP_GA_REFERENCE_TIEBREAK_V3" not in s:
    # V2 is already installed on OVH. Remove only its two function
    # definitions, preserving all other worker source and later patches.
    tree=ast.parse(s)
    old=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in
         ("_pp_joint_reference_prefers","_pp_joint_verified_prefers")]
    assert len(old)==2, "installed V2 reference helpers not found"
    lines=s.splitlines(keepends=True)
    for n in sorted(old,key=lambda n:n.lineno,reverse=True):
        del lines[n.lineno-1:n.end_lineno]
    s="".join(lines)+"\n"+Path(__file__).with_name("worker_helper.py").read_text(encoding="utf-8")+"\n"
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
if "PP_GA_VERIFIED_LIVE_METRICS_V3" not in s:
    s=replace(s,"    from .joint_minibatch import _pp_joint_verified_prefers\n",
        "    from .joint_minibatch import _pp_joint_verified_prefers, _pp_verified_metric_payload\n")
    old="""                        if ((joint_best and live.get('_pp_verified_checkpoint_v1')) or
                            old is None or (not joint_best and (objective_arg!='duration' or
                            float(live['duration_minutes'])<=float(old['duration_minutes'])+1e-8))):"""
    new="""                        # PP_GA_VERIFIED_LIVE_METRICS_V3: compare actual verified
                        # schedules, not raw pre-verification simulator metrics.
                        recognized=objective_arg in ('duration','wait','idle','cycles')
                        if (old is None or (live.get('_pp_verified_checkpoint_v1') is True and
                            (not recognized or _pp_joint_verified_prefers(live,old,objective_arg,
                                normalized,ga.get('_PP_SERVER_CONTINUATION_FLOOR'))))):"""
    s=replace(s,old,new)
    old="            _pp_metric_publish_original({**_pp_metric_status, 'candidate_metrics': _pp_live_metrics})"
    new="""            pass  # Drain the obsolete raw-candidate slot; never publish it.
        checkpoint=state.get('verified_checkpoint')
        checkpoint_seq=int(state.get('best_seq') or 0)
        if checkpoint is not None and checkpoint_seq>last_verified_metric_seq:
            _pp_live_metrics=_pp_verified_metric_payload({'sequence':checkpoint_seq},checkpoint,normalized)
            if _pp_live_metrics is not None:
                last_verified_metric_seq=checkpoint_seq
                _pp_metric_publish_original({**_pp_metric_status, 'candidate_metrics': _pp_live_metrics})"""
    s=replace(s,old,new)
    s=replace(s,"    last_candidate_seq=0\n    while task.is_alive():",
        "    last_candidate_seq=0\n    last_verified_metric_seq=0\n    while task.is_alive():")
if "PP_GA_IMMEDIATE_BEST_CHECKPOINT_V4" not in s:
    old="""                if (joint_best or now_check-state['best_checked_at']>=1.5 or not state.get('verified_checkpoint') or
                    _pp_joint_checkpoint_needs_genome(ga,state.get('verified_checkpoint'),sim_arg,objective_arg)):
"""
    # This callback is invoked only for search leaders, not all evaluated
    # candidates. Verify each leader immediately; never delay a new best
    # because another best was verified less than 1.5 seconds ago.
    start=s.index(old)
    end=s.index("\n            except Exception:pass\n            return out",start)
    body=s[start+len(old):end]
    assert body and all(not line.strip() or line.startswith("                    ") for line in body.splitlines())
    body="\n".join(line[4:] if line.strip() else line for line in body.splitlines())
    s=s[:start]+"                # PP_GA_IMMEDIATE_BEST_CHECKPOINT_V4\n"+body+s[end:]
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
if "PP_GA_SERVER_DEADLINE_BEST_V3" not in s:
    a=s.index("const compareNative=function compareNative(candidate,prior,objective){")
    b=s.index("\n    function keepNativeIncumbent",a)
    s=s[:a]+"/* PP_GA_SERVER_DEADLINE_BEST_V3 */\nfunction ppDeadlineRank(plan,model){\n const orders=(model?.orders||[]).filter(o=>typeof o.ship_by==='string'&&o.ship_by.trim());\n if(!orders.length)return [0,0];\n const parse=value=>{\n  if(typeof value!=='string'||!value.trim())return NaN;\n  const s=value.trim().replace(' ','T');\n  return Date.parse(/(?:Z|[+-]\\d\\d:\\d\\d)$/i.test(s)?s:s+(s.length===10?'T00:00:00Z':'Z'));\n };\n const start=parse(model.start||plan?.start);\n if(!Number.isFinite(start)||!Array.isArray(plan?.operations))return null;\n const due=new Set(orders.map(o=>String(o.id))),ends=new Map();\n for(const op of plan.operations){\n  if(op.is_setup||String(op.phase||op.type||'').toLowerCase()==='setup')continue;\n  const id=String(op.order??op.order_id),end=Number(op.end_min);\n  if(due.has(id)&&Number.isFinite(end)&&end>=0)ends.set(id,Math.max(ends.get(id)??0,end));\n }\n let late=0,sum=0;\n for(const o of orders){\n  const limit=parse(o.ship_by),end=ends.get(String(o.id));\n  if(!Number.isFinite(limit)||end===undefined)return null;\n  const delay=Math.max(0,end-(limit-start)/60000);\n  if(delay>1e-7){late++;sum+=delay}\n }\n return [late,sum];\n}\nfunction ppDeadlineCompare(a,b){\n if(a[0]!==b[0])return a[0]<b[0]?-1:1;\n return Math.abs(a[1]-b[1])>1e-7?(a[1]<b[1]?-1:1):0;\n}\nconst compareNative=function compareNative(candidate,prior,objective,model,reference){\n const keys={duration:\"duration_minutes\",wait:\"operator_wait_minutes\",idle:\"machine_idle_minutes\",cycles:\"batch_count\"};\n const key=keys[objective];if(!key)return false;\n const a=Number(candidate?.[key]),b=Number(prior?.[key]);\n if(candidate?.[key]==null||!Number.isFinite(a))return true;\n if(prior?.[key]==null||!Number.isFinite(b))return false;\n const cd=ppDeadlineRank(candidate,model),pd=ppDeadlineRank(prior,model);\n if(!cd)return true;\n if(!pd)return false;\n const order=ppDeadlineCompare(cd,pd);\n if(order)return order>0;\n const EPS=0.01;\n if(a>b+EPS)return true;\n if(a<b-EPS)return false;\n const metricKeys=Object.values(keys);\n const rd=reference&&ppDeadlineRank(reference,model);\n if(rd&&metricKeys.every(k=>typeof reference[k]==='number'&&Number.isFinite(reference[k]))){\n  const admissible=(plan,rank)=>{\n   const d=ppDeadlineCompare(rank,rd);if(d)return d<0;\n   const x=Number(plan[key]),r=reference[key];\n   if(x<r-EPS)return true;if(x>r+EPS)return false;\n   return metricKeys.every(k=>k===key||(typeof plan[k]==='number'&&Number.isFinite(plan[k])&&plan[k]<=reference[k]+EPS));\n  };\n  const ca=admissible(candidate,cd),pa=admissible(prior,pd);\n  if(ca!==pa)return !ca;\n }\n let improved=false;\n for(const metric of metricKeys){\n  if(metric===key)continue;\n  const x=Number(candidate?.[metric]),y=Number(prior?.[metric]);\n  if(candidate?.[metric]==null||prior?.[metric]==null||!Number.isFinite(x)||!Number.isFinite(y))return true;\n  if(x>y+EPS)return true;\n  if(x<y-EPS)improved=true;\n }\n return !improved;\n};"+s[b:]
    s=replace(s,"function keepNativeIncumbent(candidate,prior,objective,modelKey,owns){",
        "function keepNativeIncumbent(candidate,prior,objective,modelKey,owns,model,reference){")
    s=replace(s,"!compareNative(candidate,prior,objective))return candidate;",
        "!compareNative(candidate,prior,objective,model,reference))return candidate;")
    s=replace(s,"if(!state.best||!compareNative(checked,state.best,objective))state.best=checked;",
        "if(!state.best||state.best._pp_verified_checkpoint_v1!==true||!compareNative(checked,state.best,objective,model,state.continuationFloor))state.best=checked;")
    old="if(!state.best||!compareNative(checkedCandidate,state.best,objective)){"
    assert s.count(old)==2, "candidate comparison anchor drift"
    s=s.replace(old,"if(!state.best||state.best._pp_verified_checkpoint_v1!==true||!compareNative(checkedCandidate,state.best,objective,model,state.continuationFloor)){")
    s=replace(s,"compareNative(remoteBest,localBest,stopObjective)?localBest:remoteBest",
        "compareNative(remoteBest,localBest,stopObjective,stoppedModel,job.continuationFloor)?localBest:remoteBest")
    s=replace(s,"compareNative(checked,stoppedBest,stopObjective))stoppedBest=checked;",
        "compareNative(checked,stoppedBest,stopObjective,stoppedModel,job.continuationFloor))stoppedBest=checked;")
    for scope in ("fresh","model"):
        old=f"keepNativeIncumbent(keepNativeIncumbent(finalPlan,state.continuationFloor,objective,state.modelKey,p=>owned(p,{scope})),state.best,objective,state.modelKey,p=>owned(p,{scope}))"
        new=f"keepNativeIncumbent(keepNativeIncumbent(finalPlan,state.continuationFloor,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor),state.best,objective,state.modelKey,p=>owned(p,{scope}),{scope},state.continuationFloor)"
        s=replace(s,old,new)
    old="        args._pp_server_continuation_floor=Object.fromEntries(metricKeys.map(k=>[k,continuationFloor[k]]));"
    new="""        const floor=Object.fromEntries(metricKeys.map(k=>[k,continuationFloor[k]]));
        // A compact per-order completion witness lets the worker compare the
        // trusted reference's deadlines without copying the complete schedule.
        const due=new Set((model.orders||[]).filter(o=>typeof o.ship_by==='string'&&o.ship_by.trim()).map(o=>String(o.id)));
        if(due.size){
          const ends=new Map();
          for(const op of continuationFloor.operations){
            if(op.is_setup||String(op.phase||op.type||'').toLowerCase()==='setup')continue;
            const id=String(op.order??op.order_id),end=Number(op.end_min);
            if(due.has(id)&&Number.isFinite(end)&&end>=0)ends.set(id,Math.max(ends.get(id)??0,end));
          }
          if(ends.size===due.size)floor.operations=[...ends].map(([order,end_min])=>({order,end_min,phase:'process'}));
        }
        args._pp_server_continuation_floor=floor;"""
    s=replace(s,old,new)
    old="return {sequence:raw.sequence,metrics:Object.fromEntries(keys.map(k=>[k,raw[k]]))};"
    new="""// Maintain the legacy read-only API shape without promoting it to a verified plan.
 const metrics=Object.fromEntries(keys.map(k=>[k,raw[k]]));
 if(raw.verified_best===undefined&&raw.ship_by===undefined)return {sequence:raw.sequence,metrics};
 const ship=raw.ship_by;
 if(raw.verified_best!==true||!ship||!['total','on_time','late','not_planned'].every(k=>Number.isSafeInteger(ship[k])&&ship[k]>=0)||
    ship.on_time+ship.late+ship.not_planned!==ship.total||ship.not_planned!==0)return null;
 return {sequence:raw.sequence,metrics:Object.fromEntries(keys.map(k=>[k,raw[k]])),
    ship_by:{total:ship.total,on_time:ship.on_time,late:ship.late,not_planned:ship.not_planned},verified_best:true};"""
    s=replace(s,old,new)
(out/name).write_text(s,encoding="utf-8")

name="restart-optimizer-ui.js"
s=(root/name).read_text(encoding="utf-8")
if "PP_GA_UI_DEADLINE_TIE_V2" not in s:
    old=' const deadline=window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,existing);if(deadline!=null)return deadline<0;'
    new=' // PP_GA_UI_DEADLINE_TIE_V2: equal deadlines must not bypass secondary metrics.\n const deadline=window.__PP_ORDER_SHIP_BY_V1__?.compare?.(candidate,existing);if(typeof deadline==="number"&&Number.isFinite(deadline)&&deadline!==0)return deadline<0;'
    s=replace(s,old,new)
if "PP_GA_UI_VERIFIED_METRICS_V3" not in s:
    old=' if(!msg||msg.job_id===closedJob||!/^[a-f0-9]{32}$/.test(String(msg.job_id||""))||'
    new=""" // PP_GA_UI_VERIFIED_METRICS_V3: old metric-only payloads are API-compatible
 // but never become live KPI values. All five values describe one verified plan.
 if(!msg||msg.verified_best!==true||!msg.ship_by||
   !["total","on_time","late","not_planned"].every(k=>Number.isSafeInteger(msg.ship_by[k])&&msg.ship_by[k]>=0)||
   msg.ship_by.on_time+msg.ship_by.late+msg.ship_by.not_planned!==msg.ship_by.total||
   msg.ship_by.not_planned!==0||
   msg.job_id===closedJob||!/^[a-f0-9]{32}$/.test(String(msg.job_id||""))||"""
    s=replace(s,old,new)
(out/name).write_text(s,encoding="utf-8")
print("GA_TERMINAL_SECONDARY_ALL_LAYERS_PATCH_PASS",flush=True)
