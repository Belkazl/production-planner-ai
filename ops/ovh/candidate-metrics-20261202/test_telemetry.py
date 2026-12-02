import unittest
from telemetry import CandidateMetrics, candidate_values, install_candidate_metrics

class Telemetry(unittest.TestCase):
    def setUp(self):
        self.now=0
        self.slot=CandidateMetrics(lambda: self.now)
        self.plan={"valid":True,"duration_minutes":100,"batch_count":4,
                   "operator_wait_minutes":80,"machine_idle_minutes":30,
                   "operations":[{"order":"A","operation_id":"OP"}]}
    def test_worse_candidate_is_not_discarded(self):
        self.slot.observe(self.plan)
        self.assertEqual(self.slot.take()["duration_minutes"],100)
        self.now=1.99
        self.slot.observe(dict(self.plan,duration_minutes=120))
        self.assertIsNone(self.slot.take())
        self.now=2
        worse=self.slot.take()
        self.assertEqual(worse["duration_minutes"],120)
        self.assertEqual(worse["sequence"],2)
        self.assertNotIn("operations",worse)
        self.now=4
        self.assertIsNone(self.slot.take())
    def test_latest_new_candidate_sampled(self):
        self.slot.observe(self.plan)
        self.slot.take()
        self.now=1
        self.slot.observe(dict(self.plan,duration_minutes=75))
        self.slot.observe(dict(self.plan,duration_minutes=111))
        self.now=2
        self.assertEqual(self.slot.take()["duration_minutes"],111)
    def test_bad_values_and_missing_values_not_published(self):
        for p in (dict(self.plan,valid=False),dict(self.plan,partial=True),
                  dict(self.plan,duration_minutes=float("nan")),dict(self.plan,batch_count=1.5),
                  dict(self.plan,machine_idle_minutes=-1),dict(self.plan,duration_minutes=None)):
            self.assertIsNone(candidate_values(p))
        self.assertIsNone(candidate_values({"operations":[]}))
    def test_batch_count_native_fallback(self):
        p=dict(self.plan,batches=[{},{}]);p.pop("batch_count")
        self.assertEqual(candidate_values(p)["batch_count"],2)
    def test_native_callback_and_data_unchanged(self):
        calls=[]
        ga={"_pp_progress_candidate":lambda m,s,o:calls.append((m,s,o)) or "unchanged"}
        install_candidate_metrics(ga,self.slot)
        self.assertEqual(ga["_pp_progress_candidate"]({},self.plan,"duration"),"unchanged")
        self.assertEqual(len(calls),1)
        self.assertEqual(self.plan["operations"],[{"order":"A","operation_id":"OP"}])
        self.assertEqual(set(self.slot.take()),{"sequence","duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"})

if __name__=="__main__":unittest.main()
