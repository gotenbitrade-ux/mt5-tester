#!/usr/bin/env python3
"""Tick-level simulation of the XAUUSD rolling two-sided stop grid."""
import argparse, csv, json, math
from pathlib import Path

class Grid:
    def __init__(self, balance=1000.0, lot=0.01, levels=5, step=1.0,
                 contract=100.0, commission=0.0, slippage=0.0):
        if min(balance, lot, levels, step, contract) <= 0:
            raise ValueError("Trading parameters must be positive")
        self.start=balance; self.balance=balance; self.lot=lot
        self.levels=levels; self.step=step; self.contract=contract
        self.commission=commission; self.slippage=slippage
        self.positions=[]; self.buy=[]; self.sell=[]
        self.ticks=self.invalid=self.ambiguous=self.fills=self.closed=0
        self.wins=self.losses=0; self.gp=self.gl=0.0
        self.maxpos=0; self.maxfloatloss=0.0; self.peak=balance
        self.maxdd=self.maxddpct=0.0
        self.spread_sum=self.spread_max=0.0; self.spread_n=0; self.spreads=[]
        self.first=self.last=None; self.bid=self.ask=None

    def rearm(self,bid,ask):
        self.buy=[ask+self.step*i for i in range(1,self.levels+1)]
        self.sell=[bid-self.step*i for i in range(1,self.levels+1)]

    def pnl(self,pos,exit_price):
        d=exit_price-pos["entry"] if pos["side"]=="BUY" else pos["entry"]-exit_price
        return d*self.contract*self.lot

    def open(self,side,price):
        px=price+self.slippage if side=="BUY" else price-self.slippage
        self.positions.append({"side":side,"entry":px})
        self.balance-=self.commission*self.lot; self.fills+=1

    def close_side(self,side,quote):
        remain=[]
        for pos in self.positions:
            if pos["side"]!=side:
                remain.append(pos); continue
            px=quote-self.slippage if side=="BUY" else quote+self.slippage
            value=self.pnl(pos,px)-self.commission*self.lot
            self.balance+=value; self.closed+=1
            if value>0: self.wins+=1; self.gp+=value
            elif value<0: self.losses+=1; self.gl-=value
        self.positions=remain

    def mark(self,bid,ask):
        floating=sum(self.pnl(p,bid if p["side"]=="BUY" else ask) for p in self.positions)
        equity=self.balance+floating
        self.maxfloatloss=max(self.maxfloatloss,max(0.0,-floating))
        self.maxpos=max(self.maxpos,len(self.positions))
        self.peak=max(self.peak,equity)
        dd=self.peak-equity; self.maxdd=max(self.maxdd,dd)
        if self.peak>0: self.maxddpct=max(self.maxddpct,dd/self.peak*100)
        return equity,floating

    def tick(self,ts,ask,bid):
        self.ticks+=1
        if not (math.isfinite(ask) and math.isfinite(bid)) or bid<=0 or ask<bid:
            self.invalid+=1; return
        self.first=self.first or ts; self.last=ts; self.ask=ask; self.bid=bid
        spread=ask-bid; self.spread_sum+=spread; self.spread_n+=1
        self.spread_max=max(self.spread_max,spread)
        if len(self.spreads)<100000: self.spreads.append(spread)
        elif self.ticks%997==0: self.spreads[(self.ticks//997)%100000]=spread
        if not self.positions:
            self.open("BUY",ask); self.open("SELL",bid); self.rearm(bid,ask)
            self.mark(bid,ask); return
        bhit=any(ask>=p for p in self.buy); shit=any(bid<=p for p in self.sell)
        if bhit and shit:
            self.ambiguous+=1
        elif bhit:
            n=sum(ask>=p for p in self.buy)
            for _ in range(n): self.open("BUY",ask)
            self.close_side("SELL",ask); self.rearm(bid,ask)
        elif shit:
            n=sum(bid<=p for p in self.sell)
            for _ in range(n): self.open("SELL",bid)
            self.close_side("BUY",bid); self.rearm(bid,ask)
        self.mark(bid,ask)

    def report(self,source):
        equity,floating=self.mark(self.bid,self.ask)
        ss=sorted(self.spreads)
        p95=ss[min(len(ss)-1,int(.95*len(ss)))] if ss else None
        pf=self.gp/self.gl if self.gl else ("infinite" if self.gp else None)
        return {
          "source_file":source,"instrument":"XAUUSD","first_tick_utc":self.first,"last_tick_utc":self.last,
          "ticks_seen":self.ticks,"invalid_ticks_skipped":self.invalid,"ambiguous_ticks_skipped":self.ambiguous,
          "starting_balance_usd":round(self.start,2),"balance_end_usd":round(self.balance,2),
          "equity_end_usd":round(equity,2),"floating_pnl_end_usd":round(floating,2),
          "net_equity_change_usd":round(equity-self.start,2),"net_return_pct":round((equity/self.start-1)*100,3),
          "closed_positions":self.closed,"stop_order_fills":self.fills,
          "winning_closed_positions":self.wins,"losing_closed_positions":self.losses,
          "win_rate_pct":round(self.wins/self.closed*100,2) if self.closed else None,
          "gross_profit_usd":round(self.gp,2),"gross_loss_usd":round(self.gl,2),
          "profit_factor":round(pf,3) if isinstance(pf,float) else pf,
          "max_drawdown_usd":round(self.maxdd,2),"max_drawdown_pct":round(self.maxddpct,3),
          "max_floating_loss_usd":round(self.maxfloatloss,2),"max_concurrent_positions":self.maxpos,
          "max_gross_lots":round(self.maxpos*self.lot,2),
          "average_spread_usd":round(self.spread_sum/self.spread_n,5) if self.spread_n else None,
          "p95_sampled_spread_usd":round(p95,5) if p95 is not None else None,
          "max_spread_usd":round(self.spread_max,5),
          "assumptions":{"lot":self.lot,"contract_size_oz_per_lot":self.contract,"levels_each_side":self.levels,
            "grid_step_price_usd":self.step,"pip_size_assumed_usd":self.step/10,
            "commission_per_lot_per_side_usd":self.commission,"extra_slippage_price_usd":self.slippage,
            "execution":"BUY opens at ask; SELL opens at bid; BUY closes at bid; SELL closes at ask",
            "logic":"rolling five BUY STOP and five SELL STOP levels; a trigger closes all opposite positions and rearms both ladders; no opposite market entry on rearm",
            "excluded":["broker margin and stop-out","swap","broker fees unless configured","latency and requotes"]}
        }

def find_col(names,*options):
    lower={n.strip().lower():n for n in names if n}
    for x in options:
        if x.lower() in lower: return lower[x.lower()]
    raise ValueError(f"CSV needs one of {options}; found columns {names}")

def main():
    a=argparse.ArgumentParser()
    a.add_argument("csv",type=Path); a.add_argument("--balance",type=float,default=1000)
    a.add_argument("--lot",type=float,default=.01); a.add_argument("--levels",type=int,default=5)
    a.add_argument("--pip-size",type=float,default=.10); a.add_argument("--step-pips",type=float,default=10)
    a.add_argument("--contract-size",type=float,default=100); a.add_argument("--commission",type=float,default=0)
    a.add_argument("--slippage",type=float,default=0); a.add_argument("--json-out",type=Path,default=Path("backtest/results/report.json"))
    x=a.parse_args(); g=Grid(x.balance,x.lot,x.levels,x.pip_size*x.step_pips,x.contract_size,x.commission,x.slippage)
    with x.csv.open(newline="",encoding="utf-8-sig") as f:
        rd=csv.DictReader(f)
        if not rd.fieldnames: raise ValueError("CSV header missing")
        tc=find_col(rd.fieldnames,"timestamp","time","datetime")
        ac=find_col(rd.fieldnames,"askPrice","ask","ask_price")
        bc=find_col(rd.fieldnames,"bidPrice","bid","bid_price")
        for row in rd:
            try: g.tick(row.get(tc,""),float(row[ac]),float(row[bc]))
            except (TypeError,ValueError,KeyError): g.invalid+=1
    if not g.spread_n: raise ValueError("No valid bid/ask ticks to test")
    result=g.report(x.csv.name); x.json_out.parent.mkdir(parents=True,exist_ok=True)
    x.json_out.write_text(json.dumps(result,indent=2),encoding="utf-8")
    print(json.dumps(result,indent=2))

if __name__=="__main__": main()
