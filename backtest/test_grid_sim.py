import unittest
from grid_sim import Grid

class GridTests(unittest.TestCase):
    def test_initial_hedge_and_buy_trigger(self):
        g=Grid(); g.tick("0",100.10,99.90)
        self.assertEqual([p["side"] for p in g.positions],["BUY","SELL"])
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)
        g.tick("1",101.20,101.00)
        self.assertTrue(all(p["side"]=="BUY" for p in g.positions))
        self.assertEqual(len(g.positions),2)
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)

    def test_sell_trigger_closes_all_buys(self):
        g=Grid(); g.tick("0",100.10,99.90)
        g.tick("1",101.20,101.00); g.tick("2",102.30,102.10)
        g.tick("3",101.00,100.80)
        self.assertEqual([p["side"] for p in g.positions],["SELL"])
        self.assertEqual(len(g.buy),5); self.assertEqual(len(g.sell),5)

if __name__=="__main__": unittest.main()
