#!/usr/bin/env python3
"""Tick-by-tick model of the XAUUSD rolling two-sided stop-grid strategy."""
import math

class Grid:
    def __init__(self,balance=1000.0,lot=0.01,levels=5,step=1.0,
                 contract=100.0,commission=0.0,slippage=0.0):
        if min(balance,lot,levels,step,contract)<=0:
            raise ValueError("Trading parameters must be positive")
        self.start=balance; self.balance=balance; self.lot=lot
        self.levels=levels; self.step=step; self.contract=contract
        self.commission=commission; self.slippage=slippage
        self.positions=[]; self.buy=[]; self.sell=[]
        self.ticks=self.invalid=self.ambiguous=self.stop_fills=self.closed=0
        self.initial_entries=0; self.wins=self.losses=0; self.gp=self.gl=0.0
        self.maxpos=0; self.maxfloatloss=0.0; self.maxnotional=0.0
        self.peak=balance; self.maxdd=self.maxddpct=0.0
        self.spread_sum=self.spread_max=0.0; self.spread_n=0; self.spreads=[]
        self.first=self.last=None; self.bid=self.ask=None

    def rearm(self,bid,ask):
        self.buy=[ask+self.step*i for i in range(1,self.levels+1)]
        self.sell=[bid-self.step*i for i in range(1,self.levels+1)]

    def pnl(self,pos,exit_price):
        d=exit_price-pos["entry"] if pos["side"]=="BUY" else pos["entry"]-exit_price
        return d*self.contract*self.lot

    def open(self,side,price,pending=False):
        fill=price+self.slippage if side=="BUY" else price-self.slippage
        self.positions.append({"side":side,"entry":fill})
        self.balance-=self.commission*self.lot
        if pending: self.stop_fills+=1

    def close_side(self,side,quote):
        remain=[]
        for pos in self.positions:
            if pos["side"]!=side:
                remain.append(pos); continue
            px=quote-self.slippage if side=="BUY" else quote+self.slippage
            realized=self.pnl(pos,px)-self.commission*self.lot
            self.balance+=realized; self.closed+=1
            if realized>0: self.wins+=1; self.gp+=realized
            elif realized<0: self.losses+=1; self.gl-=realized
        self.positions=remain

    def mark(self,bid,ask):
        floating=sum(self.pnl(p,bid if p["side"]=="BUY" else ask) for p in self.positions)
        equity=self.balance+floating
        self.maxfloatloss=max(self.maxfloatloss,max(0.0,-floating))
        self.maxpos=max(self.maxpos,len(self.positions))
        self.maxnotional=max(self.maxnotional,len(self.positions)*self.lot*self.contract*max(bid,ask))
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
            self.open("BUY",ask); self.open("SELL",bid); self.initial_entries+=2
            self.rearm(bid,ask); self.mark(bid,ask); return

        buy_hits=sum(ask>=p for p in self.buy)
        sell_hits=sum(bid<=p for p in self.sell)
        if buy_hits and sell_hits:
            self.ambiguous+=1
        elif buy_hits:
            for _ in range(buy_hits): self.open("BUY",ask,pending=True)
            self.close_side("SELL",ask)
            self.rearm(bid,ask)
        elif sell_hits:
            for _ in range(sell_hits): self.open("SELL",bid,pending=True)
            self.close_side("BUY",bid)
            self.rearm(bid,ask)
        self.mark(bid,ask)

    def report(self,source,expected_ticks=None):
        equity,floating=self.mark(self.bid,self.ask)
        spreads=sorted(self.spreads)
        p95=spreads[min(len(spreads)-1,int(.95*len(spreads)))] if spreads else None
        pf=self.gp/self.gl if self.gl else ("infinite" if self.gp else None)
        return {
          "source":source,"instrument":"XAUUSD","period_start_utc":self.first,"period_end_utc":self.last,
          "ticks_processed":self.ticks,"expected_ticks_source":expected_ticks,
          "invalid_ticks":self.invalid,"ambiguous_bid_ask_ticks_skipped":self.ambiguous,
          "initial_market_entries":self.initial_entries,"pending_stop_fills":self.stop_fills,
          "closed_positions":self.closed,"open_positions_at_end":len(self.positions),
          "start_balance_usd":round(self.start,2),"end_balance_usd":round(self.balance,2),
          "end_equity_usd":round(equity,2),"open_floating_pnl_usd":round(floating,2),
          "net_equity_change_usd":round(equity-self.start,2),
          "net_return_pct":round((equity/self.start-1)*100,3),
          "winning_positions":self.wins,"losing_positions":self.losses,
          "win_rate_pct":round(self.wins/self.closed*100,2) if self.closed else None,
          "gross_profit_usd":round(self.gp,2),"gross_loss_usd":round(self.gl,2),
          "profit_factor":round(pf,3) if isinstance(pf,float) else pf,
          "max_drawdown_usd":round(self.maxdd,2),"max_drawdown_pct":round(self.maxddpct,3),
          "max_floating_loss_usd":round(self.maxfloatloss,2),
          "max_concurrent_positions":self.maxpos,"max_gross_lots":round(self.maxpos*self.lot,3),
          "max_notional_usd":round(self.maxnotional,2),
          "estimated_peak_margin_usd":{"1:100":round(self.maxnotional/100,2),
             "1:500":round(self.maxnotional/500,2),"1:1000":round(self.maxnotional/1000,2)},
          "average_spread_usd":round(self.spread_sum/self.spread_n,5) if self.spread_n else None,
          "p95_sampled_spread_usd":round(p95,5) if p95 is not None else None,
          "max_spread_usd":round(self.spread_max,5),
          "assumptions":{"lot":self.lot,"contract_size_oz_per_lot":self.contract,
             "levels_each_side":self.levels,"grid_step_price_usd":self.step,
             "pip_size_assumed_usd":self.step/10,"commission_per_lot_per_side_usd":self.commission,
             "extra_slippage_price_usd":self.slippage,
             "execution":"BUY opens at Ask; SELL opens at Bid; BUY closes at Bid; SELL closes at Ask",
             "logic":"initial BUY+SELL; five stop levels per side; on trigger fill crossed stop(s) at current executable quote, close all opposite-side EA positions, cancel and rebuild both ladders; no opposite market entry on re-arm",
             "not_modelled":["broker-specific margin rejection and stop-out","swap","broker commission unless configured","latency and requotes","MT5 native pending-order implementation details"]}
        }
