import unittest
from grid_sim import Grid

class GridModelTests(unittest.TestCase):
    def test_initial_hedge_and_buy_trigger_closes_sell(self):
        g=Grid(); g.tick("t0",100.10,99.90)
        self.assertEqual([p["side"] for p in g.positions],["BUY","SELL"])
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)
        g.tick("t1",101.20,101.00)
        self.assertEqual([p["side"] for p in g.positions],["BUY","BUY"])
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)
        self.assertEqual(g.stop_fills,1); self.assertEqual(g.closed,1)

    def test_sell_trigger_closes_all_buys(self):
        g=Grid(); g.tick("t0",100.10,99.90); g.tick("t1",101.20,101.00)
        g.tick("t2",100.00,99.80)
        self.assertEqual([p["side"] for p in g.positions],["SELL"])
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)
        self.assertEqual(g.closed,3)

    def test_gap_through_multiple_stops_fills_each(self):
        g=Grid(); g.tick("t0",100.10,99.90); g.tick("t1",103.30,103.10)
        self.assertEqual(g.stop_fills,3)
        self.assertEqual(sum(p["side"]=="BUY" for p in g.positions),4)
        self.assertEqual(sum(p["side"]=="SELL" for p in g.positions),0)

    def test_ambiguous_bid_ask_tick_is_not_guessed(self):
        g=Grid(); g.tick("t0",100.10,99.90)
        g.buy=[100.0]; g.sell=[100.0]; g.tick("t1",100.5,99.5)
        self.assertEqual(g.ambiguous,1)
        self.assertEqual(len(g.positions),2)

if __name__=="__main__": unittest.main()
