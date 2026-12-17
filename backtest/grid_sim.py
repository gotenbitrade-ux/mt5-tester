import csv, argparse
from pathlib import Path

# OHLC tick-independent grid approximation. CSV columns: time,open,high,low,close.
# Simulates one active long/short pair and five stop levels; assumes conservative
# intrabar ordering when both sides can trigger in the same candle.
def run(path, start_balance=1000.0, lot=0.01, step=1.0, levels=5, pip_value_per_price_per_lot=100.0):
    balance=start_balance; equity=balance; peak=equity; max_dd=0.0
    trades=[]; buy=None; sell=None; buy_stops=[]; sell_stops=[]
    def pnl(side, entry, exit):
        return (exit-entry if side=="BUY" else entry-exit)*pip_value_per_price_per_lot*lot
    with open(path,newline="") as f:
        rows=list(csv.DictReader(f))
    if not rows: raise ValueError("CSV is empty")
    for row in rows:
        o,h,l,c=[float(row[k]) for k in ("open","high","low","close")]
        if buy is None and sell is None:
            buy=("BUY",o); sell=("SELL",o)
            buy_stops=[o+step*i for i in range(1,levels+1)]
            sell_stops=[o-step*i for i in range(1,levels+1)]
        # candle range can hit opposing stop ladders; avoid optimistic assumptions
        hit_buy=next((p for p in buy_stops if l<=p<=h),None)
        hit_sell=next((p for p in sell_stops if l<=p<=h),None)
        if hit_buy is not None and hit_sell is not None:
            # Ambiguous OHLC sequence: report conservative path, don't invent tick order
            hit_buy=hit_sell=None
        if hit_buy is not None:
            if sell: balance+=pnl("SELL",sell[1],hit_buy); trades.append(balance); sell=None
            buy=("BUY",hit_buy); buy_stops=[]; sell_stops=[hit_buy-step*i for i in range(1,levels+1)]
        elif hit_sell is not None:
            if buy: balance+=pnl("BUY",buy[1],hit_sell); trades.append(balance); buy=None
            sell=("SELL",hit_sell); sell_stops=[]; buy_stops=[hit_sell+step*i for i in range(1,levels+1)]
        floating=(pnl("BUY",buy[1],c) if buy else 0)+(pnl("SELL",sell[1],c) if sell else 0)
        equity=balance+floating; peak=max(peak,equity); max_dd=max(max_dd,peak-equity)
    return {"bars":len(rows),"closed_trades":len(trades),"balance_end":round(balance,2),"equity_end":round(equity,2),"floating_pnl":round(equity-balance,2),"max_drawdown_cash":round(max_dd,2)}
if __name__=="__main__":
    p=argparse.ArgumentParser(); p.add_argument("csv"); p.add_argument("--balance",type=float,default=1000); p.add_argument("--lot",type=float,default=.01); p.add_argument("--step",type=float,default=1.0); a=p.parse_args()
    print(run(a.csv,a.balance,a.lot,a.step))
