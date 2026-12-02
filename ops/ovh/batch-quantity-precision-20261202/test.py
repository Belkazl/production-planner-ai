import ast,copy,random,unittest
from decimal import Decimal
from precision import _pp_batch_precision_sizes_v1 as allocate, _pp_batch_precision_install_ast as inject, _pp_batch_precision_validate_inputs as validate

D=Decimal
def ticks(values,scale):
    result=[D(str(v))*scale for v in values]
    assert all(v==v.to_integral_value() for v in result),result
    return [int(v) for v in result]

class Allocation(unittest.TestCase):
    def allocation(self,qty,cap,raw,unit="m2",locks=()):
        order={"id":"A","quantity":qty,"unit":unit}
        return allocate(qty,cap,raw,order,{},locks,"A")
    def test_fractional_capacity(self):
        c=191.80102925370937
        v=self.allocation(600,c,[c,c,c,600-3*c])
        self.assertEqual(ticks(v,100),[19180,19180,19180,2460])
        self.assertEqual(sum(ticks(v,100)),60000)
    def test_remainder(self):
        v=self.allocation(100,50,[33.3333333333,33.3333333333,33.3333333334])
        self.assertEqual(sum(ticks(v,100)),10000)
        self.assertEqual(sorted(ticks(v,100)),[3333,3333,3334])
    def test_extra_batch_when_capacity_floor_requires(self):
        v=self.allocation(1.01,0.505,[0.505,0.505])
        self.assertEqual(sum(ticks(v,100)),101)
        self.assertEqual(len(v),3)
        self.assertTrue(all(0<x<=0.50 for x in v))
    def test_pieces(self):
        v=self.allocation(401,191.801,[191.801,191.801,17.398],"pcs")
        self.assertEqual(ticks(v,1),[191,191,19])
    def test_locked(self):
        locks=[{"order":"A","batch":2,"batch_quantity":30.19},{"order":"B","batch":1,"batch_quantity":100}]
        v=self.allocation(100,50,[35.001,30.188,34.811],locks=locks)
        self.assertEqual(v[1],30.19)
        self.assertEqual(sum(ticks(v,100)),10000)
        with self.assertRaisesRegex(ValueError,"locked_quantity_not_representable"):
            self.allocation(100,50,[35,30.188,34.812],locks=[{"order":"A","batch":2,"batch_quantity":30.188}])
    def test_unsupported_precision_is_not_silently_discarded(self):
        with self.assertRaisesRegex(ValueError,"order_quantity_not_representable"):
            self.allocation(1.001,2,[1.001])
        with self.assertRaisesRegex(ValueError,"order_quantity_not_representable"):
            self.allocation(1.2,3,[1.2],"pcs")
        with self.assertRaisesRegex(ValueError,"capacity_below_minimum"):
            self.allocation(1,.005,[.005]*200)
        with self.assertRaisesRegex(ValueError,"proposal_volume_mismatch"):
            self.allocation(10,10,[9])
    def test_zero_and_no_capacity(self):
        self.assertEqual(self.allocation(0,10,[0]),[0.0])
        self.assertEqual(self.allocation(12.34,None,[12.34]),[12.34])
    def test_random_integer_invariants(self):
        rng=random.Random(9217)
        for scale,unit in [(1,"pcs"),(100,"m2")]:
            for _ in range(500):
                total=rng.randint(1,100000)
                cap=(rng.randint(2,max(2,total))+rng.random())/scale
                qty=total/scale
                raw=[];rem=qty
                while rem>1e-9:
                    q=min(rem,cap);raw.append(q);rem-=q
                v=self.allocation(qty,cap,raw,unit)
                t=ticks(v,scale)
                self.assertEqual(sum(t),total)
                self.assertTrue(all(x>0 and D(x)/scale<=D(str(cap)) for x in t))
    def test_native_boundary(self):
        # Minimal structural fixture of the recovered expansion contract:
        # quantities are passed to the scheduler via synthetic orders and meta.
        src='''def _pp_expand_capacity_batches(model, order_ids, locked_operations=None):
    synthetic=[];meta={}
    for oid in order_ids:
        src=model["orders"][0]
        qty=src["quantity"]
        cap=model["cap"]
        sizes=model["raw"]
        cnt=len(sizes)
        for bi,bq in enumerate(sizes,1):
            synthetic.append({"_parent_order_id":oid,"_batch_quantity":bq,"quantity":bq,"batch_count":cnt})
            meta[bi]={"batch_quantity":bq}
    return synthetic,meta
'''
        tree=inject(ast.parse(src))
        ns={"_pp_batch_precision_sizes_v1":allocate}
        exec(compile(tree,"<native-boundary-test>","exec"),ns)
        model={"orders":[{"id":"A","quantity":600,"unit":"m2"}],"cap":191.80102925370937,"raw":[191.80102925370937]*3+[24.59691223887189]}
        before=copy.deepcopy(model)
        rows,meta=ns["_pp_expand_capacity_batches"](model,["A"])
        self.assertEqual(model,before)
        self.assertEqual([r["quantity"] for r in rows],[191.8,191.8,191.8,24.6])
        self.assertEqual([r["_batch_quantity"] for r in rows],[v["batch_quantity"] for v in meta.values()])
        # A proportional operation receives the quantized value BEFORE timing.
        self.assertAlmostEqual(rows[0]["quantity"]/600*60,19.18)
        with self.assertRaises(RuntimeError): inject(ast.parse(src.replace("cnt=len(sizes)","cnt=99")))
        with self.assertRaisesRegex(ValueError,"order_quantity_not_representable"):
            validate({"orders":[{"id":"A","quantity":.123,"unit":"m2"}]},[])

if __name__=="__main__":
    unittest.main(verbosity=2)
