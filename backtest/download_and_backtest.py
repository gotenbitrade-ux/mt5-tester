#!/usr/bin/env python3
"""Download one full year of Dukascopy-derived XAUUSD ticks and run the simulation."""
import argparse,csv,gzip,json,time
from pathlib import Path
from urllib.request import Request,urlopen
from grid_sim import Grid

BASE="https://raw.githubusercontent.com/Touhid-HZ/xauusd-tick-data-2025/main/data/tick"
EXPECTED_TICKS=71_403_972

def download_week(week,dest):
    name=f"XAUUSD_2025_w{week:02d}.csv.gz"
    url=f"{BASE}/{name}"
    for attempt in range(1,6):
        try:
            request=Request(url,headers={"User-Agent":"mt5-tester-backtest/1.0"})
            with urlopen(request,timeout=180) as response,dest.open("wb") as out:
                while True:
                    chunk=response.read(1024*1024)
                    if not chunk: break
                    out.write(chunk)
            if dest.stat().st_size==0: raise RuntimeError("empty data file")
            return name
        except Exception:
            dest.unlink(missing_ok=True)
            if attempt==5: raise
            delay=2**attempt
            print(f"Retry {attempt} for {name} in {delay}s",flush=True)
            time.sleep(delay)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--balance",type=float,default=1000.0)
    ap.add_argument("--lot",type=float,default=0.01)
    ap.add_argument("--pip-size",type=float,default=0.10)
    ap.add_argument("--step-pips",type=int,default=10)
    ap.add_argument("--levels",type=int,default=5)
    ap.add_argument("--contract-size",type=float,default=100.0)
    ap.add_argument("--commission",type=float,default=0.0)
    ap.add_argument("--slippage",type=float,default=0.0)
    ap.add_argument("--workdir",type=Path,default=Path("backtest/data"))
    ap.add_argument("--report",type=Path,default=Path("backtest/results/report.json"))
    args=ap.parse_args()
    args.workdir.mkdir(parents=True,exist_ok=True)
    sim=Grid(args.balance,args.lot,args.levels,args.pip_size*args.step_pips,
             args.contract_size,args.commission,args.slippage)
    total=0; files=[]
    for week in range(1,54):
        name=f"XAUUSD_2025_w{week:02d}.csv.gz"
        path=args.workdir/name
        if not path.exists() or path.stat().st_size==0:
            download_week(week,path)
        print(f"Processing {name} ({path.stat().st_size/1048576:.1f} MiB compressed)",flush=True)
        before=sim.ticks
        with gzip.open(path,"rt",encoding="utf-8",newline="") as stream:
            reader=csv.DictReader(stream)
            if not reader.fieldnames or not {"timestamp","ask","bid"}.issubset(set(reader.fieldnames)):
                raise ValueError(f"Unexpected CSV header in {name}: {reader.fieldnames}")
            for row in reader:
                try: sim.tick(row["timestamp"],float(row["ask"]),float(row["bid"]))
                except (TypeError,ValueError,KeyError): sim.invalid+=1
                if sim.ticks and sim.ticks%2_000_000==0:
                    print(f"Progress: {sim.ticks:,} ticks",flush=True)
        count=sim.ticks-before; total+=count; files.append(name)
        print(f"Completed {name}: {count:,} ticks; cumulative {total:,}",flush=True)
        path.unlink(missing_ok=True)
    if total!=EXPECTED_TICKS:
        raise RuntimeError(f"Tick count mismatch: got {total:,}; source expected {EXPECTED_TICKS:,}")
    report=sim.report("Touhid-HZ/xauusd-tick-data-2025 (Dukascopy-derived)",EXPECTED_TICKS)
    report["calendar_period"]="2025-01-01 through 2025-12-31 UTC; complete calendar year"
    report["weeks_processed"]=len(files)
    report["parameters"]={"balance_usd":args.balance,"lot":args.lot,"levels_each_side":args.levels,
      "pip_size_assumed_usd":args.pip_size,"spacing_pips":args.step_pips,
      "grid_spacing_price_usd":args.pip_size*args.step_pips,
      "contract_size_oz_per_lot":args.contract_size,
      "commission_per_lot_per_side_usd":args.commission,"extra_slippage_price_usd":args.slippage}
    args.report.parent.mkdir(parents=True,exist_ok=True)
    args.report.write_text(json.dumps(report,indent=2),encoding="utf-8")
    metrics=[
      ("Period UTC",f"{report['period_start_utc']} — {report['period_end_utc']}"),
      ("Ticks processed",f"{report['ticks_processed']:,}"),
      ("Initial market entries",report["initial_market_entries"]),
      ("Pending stop fills",report["pending_stop_fills"]),
      ("Closed positions",report["closed_positions"]),
      ("End balance",f"USD {report['end_balance_usd']:,.2f}"),
      ("End equity",f"USD {report['end_equity_usd']:,.2f}"),
      ("Net equity change",f"USD {report['net_equity_change_usd']:,.2f} ({report['net_return_pct']:.3f}%)"),
      ("Win rate","N/A" if report["win_rate_pct"] is None else f"{report['win_rate_pct']:.2f}%"),
      ("Profit factor",str(report["profit_factor"])),
      ("Maximum drawdown",f"USD {report['max_drawdown_usd']:,.2f} ({report['max_drawdown_pct']:.3f}%)"),
      ("Maximum floating loss",f"USD {report['max_floating_loss_usd']:,.2f}"),
      ("Maximum concurrent positions",report["max_concurrent_positions"]),
      ("Maximum gross lots",report["max_gross_lots"]),
      ("Estimated peak margin at 1:100",f"USD {report['estimated_peak_margin_usd']['1:100']:,.2f}"),
      ("Estimated peak margin at 1:500",f"USD {report['estimated_peak_margin_usd']['1:500']:,.2f}"),
      ("Average spread",f"USD {report['average_spread_usd']:.5f}"),
      ("P95 sampled spread",f"USD {report['p95_sampled_spread_usd']:.5f}")]
    lines=["# XAUUSD Grid Stop Scalper — 1-year tick backtest","",
      "> Python tick simulation using Dukascopy-derived bid/ask quotes; not the native MT5 Strategy Tester.","",
      "| Metric | Result |","|---|---:|"]
    lines += [f"| {k} | {v} |" for k,v in metrics]
    lines += ["","## Assumptions and limitations","",
      f"- Fixed lot {args.lot}; starting balance USD {args.balance:,.2f}.",
      f"- Five pending levels on each side; assumed spacing {args.step_pips} pips x USD {args.pip_size:.2f} = USD {args.pip_size*args.step_pips:.2f}.",
      f"- Assumed contract size {args.contract_size:g} troy ounces per lot.",
      "- BUY opens at Ask; SELL opens at Bid; BUY closes at Bid; SELL closes at Ask.",
      "- When stops trigger, all crossed levels on that side are filled at the current executable quote, every opposite-side EA position closes, and both five-level ladders are rebuilt.",
      "- The re-arm step places pending stops only; it does not open an opposite-side market position.",
      "- Extra slippage and commission are zero; swap, broker-specific margin rejection/stop-out, latency and requotes are not simulated.",
      "- Estimated margin is not a broker calculation. Verify pip size, contract size, leverage, commission and margin rules on the intended demo account."]
    md=args.report.with_suffix(".md")
    md.write_text("\n".join(lines),encoding="utf-8")
    print(json.dumps(report,indent=2),flush=True)
    print(f"Markdown report: {md}",flush=True)

if __name__=="__main__": main()
