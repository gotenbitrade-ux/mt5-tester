import json,sys
from pathlib import Path
p=Path(sys.argv[1]); r=json.loads(p.read_text()); a=r["assumptions"]
rows=[
("Periode UTC",f"{r['first_tick_utc']} — {r['last_tick_utc']}"),
("Tick",f"{r['ticks_seen']:,}"),
("Saldo awal",f"USD {r['starting_balance_usd']:,.2f}"),
("Saldo akhir",f"USD {r['balance_end_usd']:,.2f}"),
("Equity akhir",f"USD {r['equity_end_usd']:,.2f}"),
("Perubahan equity",f"USD {r['net_equity_change_usd']:,.2f} ({r['net_return_pct']:.3f}%)"),
("Posisi ditutup",f"{r['closed_positions']:,}"),
("Stop order terpicu",f"{r['stop_order_fills']:,}"),
("Win rate","N/A" if r["win_rate_pct"] is None else f"{r['win_rate_pct']:.2f}%"),
("Profit factor",str(r["profit_factor"])),
("Drawdown maksimum",f"USD {r['max_drawdown_usd']:,.2f} ({r['max_drawdown_pct']:.3f}%)"),
("Floating loss maksimum",f"USD {r['max_floating_loss_usd']:,.2f}"),
("Posisi bersamaan maksimum",str(r["max_concurrent_positions"])),
("Spread rata-rata",f"USD {r['average_spread_usd']:.5f}"),
("Spread P95 sampel",f"USD {r['p95_sampled_spread_usd']:.5f}")]
lines=["# XAUUSD Grid Stop Scalper — hasil backtest tick","",
"> Simulasi Python dari bid/ask tick Dukascopy; bukan MT5 Strategy Tester native.","",
"| Metrik | Hasil |","|---|---:|"]
lines += [f"| {k} | {v} |" for k,v in rows]
lines += ["","## Asumsi dan batasan","",
f"- Lot: {a['lot']}; contract size asumsi: {a['contract_size_oz_per_lot']} oz per lot.",
f"- Lima level pending per sisi; jarak grid USD {a['grid_step_price_usd']:.2f} (asumsi 10 pip = USD {a['grid_step_price_usd']:.2f}).",
"- BUY dibuka pada Ask dan ditandai pada Bid; SELL dibuka pada Bid dan ditandai pada Ask (spread termasuk).",
"- Saat satu sisi terpicu, semua posisi market lawan ditutup dan kedua ladder dipasang ulang; re-arm tidak membuka posisi market lawan.",
"- Komisi dan slippage tambahan diset nol; swap, margin, stop-out broker, requote, dan latensi tidak disimulasikan.",
"- Pip, contract size, spread, dan margin harus diverifikasi terhadap broker demo.",
"","Profit positif bukan bukti aman untuk akun real. Perhatikan drawdown, floating loss, posisi bersamaan, dan margin broker.",""]
out=p.with_suffix(".md"); out.write_text("\n".join(lines),encoding="utf-8"); print("\n".join(lines))
