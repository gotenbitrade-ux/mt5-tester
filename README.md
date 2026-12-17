# MT5 Tester — XAUUSD Grid Stop Scalper

Workspace untuk pengujian strategi grid stop XAUUSD.

## Interpretasi strategi yang diuji
1. Buka BUY pada Ask dan SELL pada Bid, masing-masing 0.01 lot.
2. Pasang lima BUY STOP di atas harga dan lima SELL STOP di bawah harga.
3. Saat BUY STOP terpicu, order menjadi posisi BUY, semua posisi SELL yang terbuka ditutup, lalu kedua ladder lima tingkat dipasang ulang. Tidak ada market SELL baru saat re-arm.
4. Saat SELL STOP terpicu, order menjadi posisi SELL, semua posisi BUY yang terbuka ditutup, lalu kedua ladder lima tingkat dipasang ulang. Tidak ada market BUY baru saat re-arm.
5. Ladder diperbarui setelah setiap pemicu agar EA tetap memiliki lima pending stop di masing-masing sisi.

## Asumsi awal
- XAUUSD; saldo USD 1,000; lot tetap 0.01.
- Lima tingkat pending order per sisi.
- Jarak 10 pip diasumsikan USD 1.00 (pip USD 0.10), mengikuti prototipe sebelumnya. Wajib cocokkan dengan spesifikasi simbol broker demo.
- Contract size diasumsikan 100 troy ounce per 1.00 lot. Verifikasi ke broker.
- Data bid/ask tick Dukascopy memasukkan spread. Slippage ekstra dan komisi diset nol pada pengujian pertama.
- Swap, margin, stop-out broker, requote dan latensi tidak dimodelkan.

## Backtest GitHub Actions
Workflow mengunduh bid/ask tick historis dari Dukascopy menggunakan dukascopy-node, menjalankan unit test dan simulator Python, lalu menerbitkan report.json dan report.md sebagai artifact dan ringkasan Actions. Periode awal: 16 November 2026 hingga 16 Desember 2026 UTC.

Ini adalah simulasi Python berbasis tick, **bukan MetaTrader 5 Strategy Tester native**. Validasi MT5 native tetap membutuhkan EA MQ5, terminal MetaTrader, spesifikasi simbol broker yang sama, dan akun MT5 hedging.

## Metrik
Saldo/equity akhir, P&L terealisasi dan floating, return, jumlah posisi tertutup, fill count, win rate, profit factor, drawdown maksimum, floating loss terburuk, posisi bersamaan maksimum, dan statistik spread.
