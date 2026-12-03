"""Upgrade the actual worker's incumbent selection, after full feasibility checks."""
from pathlib import Path
import ast, sys

if len(sys.argv) != 3:
    raise SystemExit("usage: patch.py current_joint_minibatch.py output.py")
source = Path(sys.argv[1]).read_text(encoding="utf-8")
marker = "PP_GA_WORKER_SECONDARY_TIEBREAK_V1"
old = "if best is None or score < best[0]:"
new = ("if best is None or _pp_joint_secondary_prefers(objective, score, sim, best[0], best[2], "
       "lambda plan: deadline_score(normalized, plan, (0.0,))):")
if marker not in source:
    tree = ast.parse(source)
    installers = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "install_joint_minibatch_search"]
    assert len(installers) == 1, "joint installer anchor drift"
    opts = [n for n in installers[0].body if isinstance(n, ast.FunctionDef) and n.name == "optimize"]
    assert len(opts) == 1, "native optimize anchor drift"
    block = ast.get_source_segment(source, opts[0])
    assert block.count(old) == 1 and source.count(old) == 1, "native incumbent anchor drift"
    for anchor in ("evaluate_feasibility(", "score = _score(", "ga['_pp_progress_candidate']",
                   "best = (score, genome, copy.deepcopy(sim))", "runtime['best_genome'] = genome",
                   "ga['_pp_progress_best']", "score, genome, sim = best",
                   "format_result(copy.deepcopy(sim))", "joint_final_partition_changed"):
        assert anchor in block, "native validation or finalization contract drift: " + anchor
    source = source.replace(old, new, 1)
    source += "\n\n" + Path(__file__).with_name("selection.py").read_text(encoding="utf-8") + "\n"
assert source.count(new) == 1 and old not in source, "secondary selector missing or duplicated"
assert source.count(marker) == 1, "secondary helper marker duplicated"
ast.parse(source)
Path(sys.argv[2]).write_text(source, encoding="utf-8")
print("GA_WORKER_SECONDARY_TIEBREAK_PATCH_PASS", flush=True)
