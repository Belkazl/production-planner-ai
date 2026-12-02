"""Stage metrics telemetry in the actual worker. No production writes."""
import ast
from pathlib import Path
import sys


def unique(nodes, label):
    if len(nodes) != 1:
        raise ValueError(f"candidate_metrics_{label}_contract_{len(nodes)}")
    return nodes[0]


def replace_once(s, a, b, label):
    if s.count(a) != 1:
        raise ValueError(f"candidate_metrics_{label}_contract_{s.count(a)}")
    return s.replace(a, b, 1)


def stage_adapter(source, telemetry):
    if "<candidate-metrics-v1>" in source:
        raise ValueError("candidate_metrics_already_installed")
    tree = ast.parse(source)
    run = unique([n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "run"], "run")
    compute = unique([n for n in ast.walk(run) if isinstance(n, ast.FunctionDef) and n.name == "compute"], "compute")
    start = unique([n for n in ast.walk(run) if isinstance(n, ast.Expr)
                    and isinstance(n.value, ast.Call) and isinstance(n.value.func, ast.Attribute)
                    and isinstance(n.value.func.value, ast.Name) and n.value.func.value.id == "task"
                    and n.value.func.attr == "start"], "task_start")
    loop = unique([n for n in ast.walk(run) if isinstance(n, ast.While)
                   and isinstance(n.test, ast.Call) and isinstance(n.test.func, ast.Attribute)
                   and isinstance(n.test.func.value, ast.Name) and n.test.func.value.id == "task"
                   and n.test.func.attr == "is_alive"], "worker_loop")
    join = unique([n for n in loop.body if isinstance(n, ast.Expr) and isinstance(n.value, ast.Call)
                   and isinstance(n.value.func, ast.Attribute) and isinstance(n.value.func.value, ast.Name)
                   and n.value.func.value.id == "task" and n.value.func.attr == "join"], "join")
    # The current adapter has a single computation thread and sends progress
    # from the owner thread. Preserve that ownership; no concurrent pipe writes.
    lines = source.splitlines(keepends=True)
    def before(node, code):
        i = node.lineno - 1
        line = lines[i]
        indent = line[:len(line) - len(line.lstrip())]
        lines[i:i] = [indent + s + "\n" for s in code.splitlines()]
    before(join, "_pp_live_metrics = _pp_metric_slot.take()\nif _pp_live_metrics is not None:\n    _pp_metric_publish_original({**_pp_metric_status, 'candidate_metrics': _pp_live_metrics})")
    before(start, "_pp_metric_tools['install_candidate_metrics'](ga, _pp_metric_slot)")
    before(compute, """_pp_metric_slot = _pp_metric_tools['CandidateMetrics']()
_pp_metric_publish_original = progress
_pp_metric_status = {'percent': 1, 'phase': 'optimizing', 'running': True}
def progress(snapshot):
    if isinstance(snapshot, dict):
        snapshot = dict(snapshot)
        snapshot.pop('candidate_preview', None)
        for key in ('percent', 'phase', 'running', 'stage'):
            if key in snapshot:
                _pp_metric_status[key] = snapshot[key]
    return _pp_metric_publish_original(snapshot)""")
    # Keep the best checkpoint unchanged for Stop and Continue.
    staged = "".join(lines)
    staged += "\n_pp_metric_tools = {'__name__': 'candidate_metrics_v1'}\nexec(compile(" + repr(telemetry) + ", '<candidate-metrics-v1>', 'exec'), _pp_metric_tools)\n"
    compile(staged, "full_runtime_adapter.py", "exec")
    return staged


def stage_manager(source):
    if "candidate_metrics: Optional[dict]" in source:
        raise ValueError("candidate_metrics_manager_already_installed")
    s = replace_once(source,
        "    candidate_preview: Optional[dict] = field(default=None, repr=False)",
        "    candidate_preview: Optional[dict] = field(default=None, repr=False)\n"
        "    candidate_metrics: Optional[dict] = field(default=None, repr=False)", "manager_field")
    s = replace_once(s,
        '                                job.candidate_preview = data["candidate_preview"]',
        '                                job.candidate_preview = data["candidate_preview"]\n'
        '                            if isinstance(data.get("candidate_metrics"), dict):\n'
        '                                job.candidate_metrics = dict(data["candidate_metrics"])', "manager_receive")
    s = replace_once(s, '"candidate_preview": job.candidate_preview,',
        '"candidate_preview": job.candidate_preview,\n                  "candidate_metrics": job.candidate_metrics,', "manager_snapshot")
    s = replace_once(s,
        '"stage": job.stage, "running": job.state in ("queued", "running"),',
        '"stage": job.stage, "running": job.state in ("queued", "running"),\n'
        '                "candidate_metrics": job.candidate_metrics,', "manager_stream")
    compile(s, "manager.py", "exec")
    return s


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("stage_worker.py ADAPTER MANAGER OUTPUT_DIR")
    a, m, out = map(Path, sys.argv[1:])
    telemetry = Path(__file__).with_name("telemetry.py").read_text()
    out.mkdir(parents=True, exist_ok=True)
    (out/"full_runtime_adapter.py").write_text(stage_adapter(a.read_text(), telemetry))
    (out/"manager.py").write_text(stage_manager(m.read_text()))
    print("CANDIDATE_METRICS_WORKER_STAGE_PASS")
