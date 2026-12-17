# XAUUSD EA Lab

Static web workspace for XAUUSD live market, five-year historical data, EA setup and browser-based OHLC backtests.

## Cloudflare Pages

- Repository: gotenbitrade-ux/mt5-tester
- Production branch: main (use feature/ea-testing-web for a preview)
- Framework preset: None
- Build command: no build command
- Build output directory: web
- Root directory: repository root

## Historical data pipeline

GitHub Actions workflow .github/workflows/xauusd-history.yml downloads XAUUSD M5 and D1 BID/ASK candles using dukascopy-node, from 2021-12-17 through the latest available date. It creates these compressed files in web/data:

- xauusd-m5-bid.csv.gz
- xauusd-m5-ask.csv.gz
- xauusd-d1-bid.csv.gz
- xauusd-d1-ask.csv.gz

The workflow can be started manually and refreshes weekly. On completion it validates the CSVs, writes manifest.json and commits the archive to the branch that ran the workflow.

## Live chart

Live Market embeds the TradingView Advanced Chart widget for OANDA:XAUUSD. Feed availability and any delay follow TradingView/OANDA. It is not the same as the executable price feed at an MT5 broker.

## Backtest limitations

The first browser test adapter is Rolling Grid Stop v1.10 using M5 or D1 OHLC bars. If a candle reaches both BUY STOP and SELL STOP sides, that candle's ambiguous trigger is skipped because OHLC does not reveal the intrabar tick order. Stops and targets are also approximations within a candle. This is not tick-level execution and is not the native MT5 Strategy Tester.

Custom MQ5 files can be registered in the local EA Library, but the static browser cannot compile or execute arbitrary MQ5 source files. Native EA tests require a Windows runner with MetaTrader 5 and MetaEditor, broker/tester data, Strategy Tester configuration and the target broker's symbol and account properties. Never store broker passwords in the website.

## Data resolution

Five years of tick-by-tick bid/ask data is extremely large and is not committed to Git in this first version. The five-year archive uses M5 and D1 bid/ask candle data. Use real tick data for shorter test windows when exact pending-order fills and intrabar sequencing matter. Verify pip size, contract size, leverage, spread, commission, swap, slippage, margin and stop-out against the intended broker.


## Cloudflare Pages deployment
A dedicated Cloudflare Pages project named `xauusd-ea-lab` is configured for this repository. It tracks `feature/ea-testing-web` as its production branch and serves the `web` directory without a build command.
