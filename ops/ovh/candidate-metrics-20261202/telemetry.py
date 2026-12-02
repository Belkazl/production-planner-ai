"""Read-only, bounded telemetry of the current evaluated GA candidate.

The optimizer's objective, feasibility checks, checkpoint and final result
are deliberately independent of this disposable four-number snapshot.
"""
import math
import time

KEYS = ("duration_minutes", "batch_count", "operator_wait_minutes", "machine_idle_minutes")


def candidate_values(sim):
    if not isinstance(sim, dict) or sim.get("valid") is False or sim.get("partial") is True:
        return None
    values = {}
    for key in KEYS:
        value = sim.get(key)
        if key == "batch_count" and value is None and isinstance(sim.get("batches"), list):
            value = len(sim["batches"])
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        if not math.isfinite(value) or value < 0:
            return None
        if key == "batch_count" and int(value) != value:
            return None
        values[key] = value
    return values


class CandidateMetrics:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.latest = None
        self.sequence = 0
        self.last_sent = float("-inf")
        self.sent_sequence = 0

    def observe(self, sim):
        metrics = candidate_values(sim)
        if metrics is not None:
            self.sequence += 1
            self.latest = {"sequence": self.sequence, **metrics}

    def take(self):
        snapshot = self.latest
        if snapshot is None or snapshot["sequence"] == self.sent_sequence:
            return None
        now = self.clock()
        if now - self.last_sent < 2:
            return None
        self.last_sent = now
        self.sent_sequence = snapshot["sequence"]
        return dict(snapshot)


def install_candidate_metrics(ga, slot):
    original = ga.get("_pp_progress_candidate")
    if not callable(original):
        raise RuntimeError("candidate_metrics_native_callback_missing")
    # Keep the existing callback, including any independently verified
    # checkpoint/progress bookkeeping. Only the transport will change.
    def observed(model, sim, objective):
        out = original(model, sim, objective)
        slot.observe(sim)
        return out
    ga["_pp_progress_candidate"] = observed
