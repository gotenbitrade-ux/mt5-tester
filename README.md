# MT5 Tester — XAUUSD Grid Stop Scalper

Workspace pengembangan EA dan pengujian strategi grid stop XAUUSD.

## EA
- Source EA: ea/XAU_GridStop_Scalper.mq5.
- Akun MT5 wajib hedging agar BUY dan SELL dapat coexist.
- Default lot 0.01; lima BUY STOP dan lima SELL STOP; jarak 10 pip.
- Asumsi pip XAUUSD USD 0.10 sehingga 10 pip = USD 1.00. Cocokkan dengan spesifikasi broker.
- BUY STOP terpicu: posisi SELL milik EA ditutup; ladder dua sisi dipasang ulang. SELL STOP terpicu: posisi BUY ditutup; ladder dua sisi dipasang ulang.
- Re-arm hanya memasang pending stop; tidak membuka market entry sisi lawan.
- Tidak ada batas jumlah entry/posisi dan tidak ada fixed TP. Risiko margin dapat bertambah tanpa batas.

## Backtest satu tahun
GitHub Actions mengunduh dan menguji 71,403,972 tick Bid/Ask untuk tahun kalender lengkap 2025 (1 Januari–31 Desember UTC) dari dataset publik Dukascopy-derived:
https://github.com/Touhid-HZ/xauusd-tick-data-2025

Laporan mencakup balance/equity, PnL realized/floating, pending fills, transaksi tertutup, win rate, profit factor, maximum drawdown, floating loss terburuk, maksimum posisi terbuka, estimasi margin dan statistik spread.

PENTING: pengujian GitHub adalah simulasi Python berdasarkan tick Bid/Ask, bukan MT5 Strategy Tester native. EA MQ5 harus tetap di-compile dan divalidasi di MT5 menggunakan spesifikasi broker yang sama. Komisi tambahan, swap, requote, latensi, margin broker dan stop-out tidak dimodelkan. Slippage dan komisi baseline nol.

## Memasang EA di MT5
Salin ea/XAU_GridStop_Scalper.mq5 ke MQL5/Experts, buka MetaEditor, compile F7, lalu jalankan pada chart XAUUSD akun hedging demo. Periksa nilai pip, contract size, leverage, stop level, dan komisi broker.
