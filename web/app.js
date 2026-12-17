(() => {
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const FILES = {
  m5: { bid: './data/xauusd-m5-bid.csv.gz', ask: './data/xauusd-m5-ask.csv.gz' },
  d1: { bid: './data/xauusd-d1-bid.csv.gz', ask: './data/xauusd-d1-ask.csv.gz' }
};
const S = { data: {}, side: 'bid', dash: null, hist: null, reportChart: null, last: null,
  library: read('ea-lab-library', [{ name: 'XAU Grid Stop Scalper', version: '1.10', source: 'ea/XAU_GridStop_Scalper.mq5' }]) };
let selectedCustomEA = read('ea-lab-selected-custom-ea', null);

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; }
  catch (_) { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (_) { toast('Browser storage penuh. Ringkasan tidak dapat disimpan.', 'error'); }
}
function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function usd(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(num(value, 0));
}
function pct(value) {
  return (num(value, 0) >= 0 ? '+' : '') + num(value, 0).toFixed(2) + '%';
}
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}
function toast(message, type) {
  const element = document.createElement('div');
  element.className = 'toast ' + (type || '');
  element.textContent = message;
  $('#toasts').appendChild(element);
  setTimeout(() => element.remove(), 4500);
}
function go(name) {
  if (!$('#page-' + name)) return;
  $$('.page').forEach(page => page.classList.toggle('active', page.id === 'page-' + name));
  $$('.nav').forEach(button => button.classList.toggle('active', button.dataset.page === name));
  $('#crumb-page').textContent = ({
    dashboard: 'Dashboard', live: 'Live Market', history: 'Historical Data',
    backtest: 'Backtest', library: 'EA Library', results: 'Test Results'
  })[name] || name;
  if (name === 'live') mountTradingView();
  if (name === 'history') loadHistory();
  if (name === 'library') renderLibrary();
  if (name === 'results') renderResults();
  if (name === 'backtest') updateReadiness();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$$('.nav').forEach(button => button.addEventListener('click', () => go(button.dataset.page)));
$$('[data-go]').forEach(button => button.addEventListener('click', () => go(button.dataset.go)));

function updateClock() {
  $('#clock').textContent = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date()) + ' WIB';
}
updateClock();
setInterval(updateClock, 1000);

async function decompressGzip(response) {
  if (!response.ok) throw new Error('Dataset belum tersedia (HTTP ' + response.status + ').');
  if (!window.DecompressionStream) throw new Error('Browser ini belum mendukung pembacaan gzip.');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
}
function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(value => value.trim().toLowerCase());
  const index = name => headers.indexOf(name);
  const ti = index('timestamp'), oi = index('open'), hi = index('high'), li = index('low'), ci = index('close');
  if ([ti, oi, hi, li, ci].some(value => value < 0)) {
    throw new Error('Format CSV tidak sesuai. Diperlukan timestamp, open, high, low, close.');
  }
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const fields = lines[i].split(',');
    const timestamp = Number(fields[ti]);
    const open = Number(fields[oi]), high = Number(fields[hi]), low = Number(fields[li]), close = Number(fields[ci]);
    if (Number.isFinite(timestamp) && [open, high, low, close].every(Number.isFinite)) {
      rows.push({ timestamp, time: Math.floor(timestamp / 1000), open, high, low, close });
    }
  }
  return rows;
}
async function loadDataset(timeframe, force) {
  if (S.data[timeframe] && !force) return S.data[timeframe];
  const files = FILES[timeframe];
  if (!files) throw new Error('Timeframe belum tersedia.');
  const [bidText, askText] = await Promise.all([
    fetch(files.bid, { cache: force ? 'reload' : 'default' }).then(decompressGzip),
    fetch(files.ask, { cache: force ? 'reload' : 'default' }).then(decompressGzip)
  ]);
  const bidRows = parseCsv(bidText), askRows = parseCsv(askText);
  const askMap = new Map(askRows.map(row => [row.timestamp, row]));
  const joined = [];
  bidRows.forEach(bid => {
    const ask = askMap.get(bid.timestamp);
    if (ask) joined.push({ timestamp: bid.timestamp, time: bid.time, bid, ask, spread: ask.open - bid.open });
  });
  if (!joined.length) throw new Error('Data BID dan ASK tidak memiliki timestamp yang cocok.');
  S.data[timeframe] = joined;
  const status = $('#' + timeframe + '-status');
  if (status) {
    status.textContent = joined.length.toLocaleString('en-US') + ' BARS';
    status.style.color = '#69d6a4';
  }
  $('#history-status').textContent = joined.length.toLocaleString('en-US') + ' candles available';
  $('#range-stat').textContent = '5 YEARS';
  $('#dashboard-data-label').textContent = joined.length.toLocaleString('en-US') + ' ' + timeframe.toUpperCase() + ' BID/ASK candles loaded';
  $('#history-state').textContent = 'DATA READY';
  return joined;
}
function selectPrice(row, side) {
  if (side !== 'mid') return row[side];
  return {
    open: (row.bid.open + row.ask.open) / 2,
    high: (row.bid.high + row.ask.high) / 2,
    low: (row.bid.low + row.ask.low) / 2,
    close: (row.bid.close + row.ask.close) / 2
  };
}
function createCandleChart(element) {
  if (!window.LightweightCharts) throw new Error('Chart library tidak berhasil dimuat.');
  const chart = LightweightCharts.createChart(element, {
    width: element.clientWidth, height: element.clientHeight,
    layout: { background: { type: 'solid', color: '#101923' }, textColor: '#8998aa', fontFamily: 'DM Mono, monospace', fontSize: 10 },
    grid: { vertLines: { color: '#1d2936' }, horzLines: { color: '#1d2936' } },
    rightPriceScale: { borderColor: '#293747' },
    timeScale: { borderColor: '#293747', timeVisible: true, secondsVisible: false, rightOffset: 5 },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal }
  });
  chart.candleSeries = chart.addCandlestickSeries({
    upColor: '#35bd86', downColor: '#e36f78',
    borderUpColor: '#35bd86', borderDownColor: '#e36f78',
    wickUpColor: '#35bd86', wickDownColor: '#e36f78'
  });
  return chart;
}
async function drawHistoryChart(chartId, timeframe, side, emptyId, titleId, countId) {
  const element = $('#' + chartId), empty = $(emptyId);
  try {
    const rows = await loadDataset(timeframe);
    let chart;
    if (chartId === 'dashboard-chart') {
      if (!S.dash) S.dash = createCandleChart(element);
      chart = S.dash;
    } else {
      if (S.hist) S.hist.remove();
      S.hist = createCandleChart(element);
      chart = S.hist;
    }
    chart.candleSeries.setData(rows.map(row => {
      const candle = selectPrice(row, side);
      return { time: row.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close };
    }));
    chart.timeScale().fitContent();
    empty.classList.add('hidden');
    if (titleId) $(titleId).textContent = 'XAUUSD · ' + timeframe.toUpperCase() + ' · ' + side.toUpperCase();
    if (countId) {
      $(countId).textContent = rows.length.toLocaleString('en-US') + ' candles · ' +
        new Date(rows[0].timestamp).toISOString().slice(0, 10) + ' — ' +
        new Date(rows[rows.length - 1].timestamp).toISOString().slice(0, 10);
    }
    requestAnimationFrame(() => chart.applyOptions({ width: element.clientWidth, height: element.clientHeight }));
    return rows;
  } catch (error) {
    empty.classList.remove('hidden');
    empty.querySelector('strong').textContent = 'Dataset belum tersedia';
    empty.querySelector('span').textContent = error.message + ' Jalankan GitHub Actions XAUUSD five-year historical data.';
    if (titleId) $(titleId).textContent = 'XAUUSD · ' + timeframe.toUpperCase() + ' · ' + side.toUpperCase();
    $('#history-state').textContent = 'DATA PENDING';
    return null;
  }
}
function initDashboardChart() {
  drawHistoryChart('dashboard-chart', 'd1', 'bid', '#dashboard-empty', null, null).catch(console.warn);
}
async function loadHistory() {
  const timeframe = $('#history-timeframe').value;
  return drawHistoryChart('history-chart', timeframe, S.side, '#history-empty', '#history-title', '#history-count');
}
$('#history-timeframe').addEventListener('change', loadHistory);
$$('[data-side]').forEach(button => button.addEventListener('click', () => {
  $$('[data-side]').forEach(item => item.classList.remove('selected'));
  button.classList.add('selected');
  S.side = button.dataset.side;
  loadHistory();
}));
$('#refresh-history').addEventListener('click', async () => {
  delete S.data[$('#history-timeframe').value];
  $('#history-state').textContent = 'REFRESHING…';
  await loadHistory();
});
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
$('#download-history').addEventListener('click', async () => {
  try {
    const timeframe = $('#history-timeframe').value, rows = await loadDataset(timeframe);
    const lines = ['timestamp,bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close,spread_open'];
    rows.forEach(row => lines.push([
      row.timestamp, row.bid.open, row.bid.high, row.bid.low, row.bid.close,
      row.ask.open, row.ask.high, row.ask.low, row.ask.close, row.spread
    ].join(',')));
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'xauusd-' + timeframe + '-bid-ask-5y.csv');
    toast('CSV BID/ASK berhasil dibuat.', 'success');
  } catch (error) { toast(error.message, 'error'); }
});
$$('[data-file]').forEach(button => button.addEventListener('click', async () => {
  const [timeframe, side] = button.dataset.file.split('-');
  try {
    const response = await fetch(FILES[timeframe][side]);
    if (!response.ok) throw new Error('File dataset belum tersedia. Jalankan workflow download.');
    downloadBlob(await response.blob(), 'xauusd-' + timeframe + '-' + side + '-5y.csv.gz');
  } catch (error) { toast(error.message, 'error'); }
}));

let tvMounted = false;
function mountTradingView() {
  if (tvMounted) return;
  const host = $('#tradingview-chart');
  host.innerHTML = '<div class="tradingview-widget-container" style="height:100%;width:100%"><div class="tradingview-widget-container__widget" style="height:calc(100% - 28px);width:100%"></div><div style="font:10px Arial;color:#7d8a99;padding:5px">Chart by TradingView</div></div>';
  const script = document.createElement('script');
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
  script.async = true;
  script.type = 'text/javascript';
  script.text = JSON.stringify({
    autosize: true, symbol: 'OANDA:XAUUSD', interval: '60', timezone: 'Asia/Jakarta',
    theme: 'dark', style: '1', locale: 'en', allow_symbol_change: false,
    calendar: false, support_host: 'https://www.tradingview.com',
    hide_side_toolbar: false, withdateranges: true, details: true,
    hotlist: false, save_image: false, studies: ['STD;EMA'], range: '12M'
  });
  host.querySelector('.tradingview-widget-container__widget').appendChild(script);
  tvMounted = true;
}

function value(id) { return $('#' + id).value; }
function collectConfig() {
  return {
    ea: { name: value('ea-name').trim(), version: value('ea-version').trim(),
      source_file: $('#ea-file').files[0] ? $('#ea-file').files[0].name : (selectedCustomEA ? selectedCustomEA.source : null), adapter: value('strategy-engine') },
    market: { symbol: value('bt-symbol'), timeframe: value('bt-timeframe'), price_mode: value('bt-price-mode'),
      source: value('bt-source'), from: value('bt-from'), to: value('bt-to'), provider: 'Dukascopy', timezone: 'UTC' },
    account: { balance: num(value('balance'), 1000), currency: value('currency'), leverage: num(value('leverage'), 100),
      mode: value('account-mode'), lot_mode: value('lot-mode'), lot: num(value('lot'), 0.01),
      risk: num(value('risk'), 1), max_lots: num(value('max-lots'), 0), max_positions: num(value('max-positions'), 0),
      contract: num(value('contract'), 100), point: num(value('point'), 0.01), pip: num(value('pip'), 0.1) },
    cost: { commission: num(value('commission'), 0), slippage: num(value('slippage'), 0),
      max_spread: num(value('max-spread'), 0), swap_long: num(value('swap-long'), 0),
      swap_short: num(value('swap-short'), 0), margin_warning: num(value('margin-level'), 100) },
    strategy: { levels: num(value('levels'), 5), step: num(value('step'), 1), sl: num(value('sl'), 0),
      tp: num(value('tp'), 0), dd_stop: num(value('dd-stop'), 0), close_end: value('close-end'),
      custom_inputs: value('custom-inputs') },
    engine: { type: 'bar_based_approximation', native_mt5: false }
  };
}
function validateConfig(config) {
  if (!config.ea.name) return 'Isi nama EA.';
  if (!config.market.from || !config.market.to || config.market.from >= config.market.to) return 'Tanggal mulai harus sebelum tanggal akhir.';
  if (config.account.balance <= 0 || config.account.lot <= 0 || config.account.contract <= 0) return 'Deposit, lot, dan contract size harus di atas nol.';
  if (config.strategy.levels < 1 || config.strategy.step <= 0) return 'Grid levels dan step tidak valid.';
  if (config.account.mode !== 'hedging') return 'Grid Stop membutuhkan akun hedging.';
  if (config.market.source !== 'dukascopy') return 'Import CSV belum diaktifkan.';
  if (config.ea.adapter !== 'grid') return 'Adapter EA belum tersedia.';
  if (config.account.lot_mode === 'risk') return 'Risk-percent sizing dicatat tetapi belum digunakan adapter ini.';
  return null;
}
function updateReadiness() {
  const config = collectConfig(), error = validateConfig(config), loaded = !!S.data[config.market.timeframe];
  const checks = [['ready-data', loaded], ['ready-params', !error], ['ready-ea', config.ea.adapter === 'grid']];
  checks.forEach(([id, ok]) => {
    const item = $('#' + id);
    item.classList.toggle('done', ok);
    item.textContent = (ok ? '✓ ' : '○ ') + item.textContent.replace(/^[✓○] /, '');
  });
  const score = checks.filter(item => item[1]).length;
  $('#readiness-number').textContent = Math.round(score / 3 * 100) + '%';
  $('#readiness-state').textContent = score === 3 ? 'Ready to test' : 'Needs attention';
  $('#readiness-fill').style.width = (score / 3 * 100) + '%';
  $('#aside-dataset').textContent = config.market.timeframe.toUpperCase() + ' · Dukascopy';
  $('#aside-balance').textContent = usd(config.account.balance);
  $('#aside-leverage').textContent = '1:' + config.account.leverage;
  $('#aside-lot').textContent = config.account.lot.toFixed(2);
  $('#aside-account').textContent = config.account.mode;
  return error;
}
[
  'ea-name','ea-version','strategy-engine','bt-timeframe','bt-price-mode','bt-from','bt-to','bt-source',
  'balance','leverage','account-mode','lot-mode','lot','risk','max-lots','max-positions','contract','point','pip',
  'commission','slippage','max-spread','swap-long','swap-short','margin-level','levels','step','sl','tp','dd-stop','close-end','custom-inputs'
].forEach(id => {
  $('#' + id).addEventListener('input', updateReadiness);
  $('#' + id).addEventListener('change', updateReadiness);
});
function saveCustomEAFile(file) {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('Penyimpanan file lokal tidak didukung browser ini.'));
      return;
    }
    const request = indexedDB.open('xauusd-ea-lab-files', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('ea-files')) {
        db.createObjectStore('ea-files', { keyPath: 'source' });
      }
    };
    request.onerror = () => reject(request.error || new Error('Gagal membuka penyimpanan file.'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('ea-files', 'readwrite');
      tx.objectStore('ea-files').put({
        source: file.name,
        name: file.name.replace(/\\.(mq5|ex5)$/i, ''),
        size: file.size,
        lastModified: file.lastModified,
        file
      });
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { const error = tx.error; db.close(); reject(error || new Error('Gagal menyimpan file EA.')); };
      tx.onabort = () => { const error = tx.error; db.close(); reject(error || new Error('Penyimpanan file EA dibatalkan.')); };
    };
  });
}
function applyCustomEASelection(info, persist) {
  selectedCustomEA = info;
  $('#ea-name').value = info.name;
  $('#ea-version').value = info.version || 'Custom';
  $('#ea-file-name').textContent = info.source + ' · tersimpan di browser';
  $('#selected-ea-name').textContent = info.name;
  $('#selected-ea-meta').textContent = (info.version || 'Custom') + ' · ' + info.source + ' · local storage';
  $('#selected-ea-status').textContent = 'CUSTOM · LOCAL';
  $('#custom-ea-message').textContent = 'File tersimpan di browser ini, bukan di server. Mesin backtest belum dapat menjalankan file MQ5/EX5; hubungkan runner MT5 native untuk menguji EA custom.';
  $('#run-backtest').disabled = true;
  $('#run-backtest').textContent = 'Custom EA · MT5 runner diperlukan';
  $('#reset-default-ea').hidden = false;
  if (persist) write('ea-lab-selected-custom-ea', info);
}
function resetToDefaultEA() {
  selectedCustomEA = null;
  localStorage.removeItem('ea-lab-selected-custom-ea');
  $('#ea-name').value = 'XAU Grid Stop Scalper';
  $('#ea-version').value = '1.10';
  $('#ea-file').value = '';
  $('#ea-file-name').textContent = 'Internal preset';
  $('#selected-ea-name').textContent = 'XAU Grid Stop Scalper';
  $('#selected-ea-meta').textContent = 'Versi 1.10 · Browser OHLC adapter';
  $('#selected-ea-status').textContent = 'READY';
  $('#custom-ea-message').textContent = 'File .mq5 atau .ex5 akan disimpan di browser ini. Pengujian custom EA membutuhkan runner MT5 native.';
  $('#run-backtest').disabled = false;
  $('#run-backtest').textContent = '▶  Run Backtest';
  $('#reset-default-ea').hidden = true;
}
$('#upload-custom-ea').addEventListener('click', () => $('#ea-file').click());
$('#reset-default-ea').addEventListener('click', resetToDefaultEA);
$('#ea-file').addEventListener('change', async () => {
  const file = $('#ea-file').files[0];
  if (!file) return;
  if (!/\\.(mq5|ex5)$/i.test(file.name)) {
    toast('Pilih file EA .mq5 atau .ex5.', 'error');
    $('#ea-file').value = '';
    return;
  }
  try {
    await saveCustomEAFile(file);
    const info = {
      name: file.name.replace(/\\.(mq5|ex5)$/i, ''),
      version: 'Custom',
      source: file.name,
      size: file.size,
      lastModified: file.lastModified
    };
    addLibraryFile(file);
    applyCustomEASelection(info, true);
    $('#ea-file').value = '';
    toast(file.name + ' tersimpan di browser. Runner MT5 native belum terhubung.', 'success');
  } catch (error) {
    $('#ea-file').value = '';
    toast(error.message || 'Gagal menyimpan file EA.', 'error');
  }
});
$('#export-config').addEventListener('click', () => {
  downloadBlob(new Blob([JSON.stringify(collectConfig(), null, 2)], { type: 'application/json' }), 'xauusd-ea-test-config.json');
});

function runGridModel(rows, config) {
  const account = config.account, cost = config.cost, strategy = config.strategy;
  const lot = account.lot, contract = account.contract;
  const from = new Date(config.market.from + 'T00:00:00Z').getTime();
  const to = new Date(config.market.to + 'T00:00:00Z').getTime() + 86400000;
  const data = rows.filter(row => row.timestamp >= from && row.timestamp < to);
  if (data.length < 10) throw new Error('Candle tidak cukup untuk periode tanggal pilihan.');
  let balance = account.balance, positions = [], buyStops = [], sellStops = [], trades = [], equityCurve = [];
  let ambiguous = 0, filtered = 0, maxPositions = 0, peakEquity = balance, maxDD = 0, maxDDPct = 0;
  let maxMargin = 0, totalCommission = 0, totalSwap = 0, grossProfit = 0, grossLoss = 0, wins = 0, losses = 0;
  let stopped = false, previousDay = Math.floor(data[0].timestamp / 86400000), lastProcessed = data[0];

  function openPosition(side, price, row, reason) {
    if (account.max_lots > 0 && (positions.length + 1) * lot > account.max_lots + 1e-9) return;
    if (account.max_positions > 0 && positions.length >= account.max_positions) return;
    const fill = side === 'BUY' ? price + cost.slippage : price - cost.slippage;
    balance -= cost.commission * lot;
    totalCommission += cost.commission * lot;
    positions.push({ side, entry: fill, opened: row.timestamp, reason });
    maxPositions = Math.max(maxPositions, positions.length);
  }
  function closePosition(position, price, row, reason) {
    const exit = position.side === 'BUY' ? price - cost.slippage : price + cost.slippage;
    const raw = (position.side === 'BUY' ? exit - position.entry : position.entry - exit) * contract * lot;
    const pnl = raw - cost.commission * lot;
    balance += pnl;
    totalCommission += cost.commission * lot;
    if (pnl > 0) { grossProfit += pnl; wins++; }
    else if (pnl < 0) { grossLoss += Math.abs(pnl); losses++; }
    trades.push({ side: position.side, entry: position.entry, exit, pnl, opened: position.opened, closed: row.timestamp, reason });
  }
  function closeSide(side, price, row, reason) {
    const remaining = [];
    positions.forEach(position => {
      if (position.side === side) closePosition(position, price, row, reason);
      else remaining.push(position);
    });
    positions = remaining;
  }
  function rearm(row) {
    buyStops = []; sellStops = [];
    for (let level = 1; level <= strategy.levels; level++) {
      buyStops.push(row.ask.close + strategy.step * level);
      sellStops.push(row.bid.close - strategy.step * level);
    }
  }
  function floating(row) {
    return positions.reduce((sum, position) => sum +
      (position.side === 'BUY' ? row.bid.close - position.entry : position.entry - row.ask.close) * contract * lot, 0);
  }
  function applyProtection(row) {
    if (!strategy.sl && !strategy.tp) return;
    const remaining = [];
    positions.forEach(position => {
      let exit = null, reason = '';
      if (position.side === 'BUY') {
        if (strategy.sl && row.bid.low <= position.entry - strategy.sl) {
          exit = row.bid.open <= position.entry - strategy.sl ? row.bid.open : position.entry - strategy.sl;
          reason = 'stop_loss';
        } else if (strategy.tp && row.bid.high >= position.entry + strategy.tp) {
          exit = row.bid.open >= position.entry + strategy.tp ? row.bid.open : position.entry + strategy.tp;
          reason = 'take_profit';
        }
      } else {
        if (strategy.sl && row.ask.high >= position.entry + strategy.sl) {
          exit = row.ask.open >= position.entry + strategy.sl ? row.ask.open : position.entry + strategy.sl;
          reason = 'stop_loss';
        } else if (strategy.tp && row.ask.low <= position.entry - strategy.tp) {
          exit = row.ask.open <= position.entry - strategy.tp ? row.ask.open : position.entry - strategy.tp;
          reason = 'take_profit';
        }
      }
      if (exit === null) remaining.push(position);
      else closePosition(position, exit, row, reason);
    });
    positions = remaining;
  }

  data.forEach((row, index) => {
    if (stopped) return;
    lastProcessed = row;
    if (index === 0) {
      openPosition('BUY', row.ask.open, row, 'initial_hedge');
      openPosition('SELL', row.bid.open, row, 'initial_hedge');
      rearm(row);
    } else {
      const spreadAllowed = !cost.max_spread || row.ask.open - row.bid.open <= cost.max_spread;
      const buyHit = buyStops.some(level => row.ask.high >= level);
      const sellHit = sellStops.some(level => row.bid.low <= level);
      if (spreadAllowed && buyHit && sellHit) {
        ambiguous++;
      } else if (spreadAllowed && buyHit) {
        const crossed = buyStops.filter(level => row.ask.high >= level).sort((a, b) => a - b);
        const firstFill = Math.max(row.ask.open, crossed[0]);
        closeSide('SELL', firstFill, row, 'opposite_basket_closed');
        crossed.forEach(level => openPosition('BUY', Math.max(row.ask.open, level), row, 'buy_stop'));
        rearm(row);
      } else if (spreadAllowed && sellHit) {
        const crossed = sellStops.filter(level => row.bid.low <= level).sort((a, b) => b - a);
        const firstFill = Math.min(row.bid.open, crossed[0]);
        closeSide('BUY', firstFill, row, 'opposite_basket_closed');
        crossed.forEach(level => openPosition('SELL', Math.min(row.bid.open, level), row, 'sell_stop'));
        rearm(row);
      } else if (!spreadAllowed && (buyHit || sellHit)) filtered++;
      applyProtection(row);
    }
    const day = Math.floor(row.timestamp / 86400000);
    if (day > previousDay) {
      const nights = Math.min(4, day - previousDay);
      positions.forEach(position => {
        const swap = (position.side === 'BUY' ? cost.swap_long : cost.swap_short) * lot * nights;
        balance += swap; totalSwap += swap;
      });
      previousDay = day;
    }
    const equity = balance + floating(row);
    peakEquity = Math.max(peakEquity, equity);
    const drawdown = peakEquity - equity;
    maxDD = Math.max(maxDD, drawdown);
    if (peakEquity > 0) maxDDPct = Math.max(maxDDPct, drawdown / peakEquity * 100);
    maxMargin = Math.max(maxMargin, positions.length * lot * row.bid.close * contract / account.leverage);
    if (strategy.dd_stop > 0 && equity <= account.balance * (1 - strategy.dd_stop / 100)) stopped = true;
    if (index % Math.max(1, Math.floor(data.length / 2000)) === 0 || index === data.length - 1) {
      equityCurve.push({ time: row.time, value: equity });
    }
  });
  const last = lastProcessed;
  let floatingEnd = floating(last);
  if (strategy.close_end === 'close' && positions.length) {
    positions.slice().forEach(position => closePosition(position, position.side === 'BUY' ? last.bid.close : last.ask.close, last, 'end_of_test'));
    positions = []; floatingEnd = 0;
  }
  const endEquity = balance + floatingEnd, net = endEquity - account.balance;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0);
  return {
    id: 'BT-' + Date.now().toString(36).toUpperCase(), ea: config.ea, config,
    start: data[0].timestamp, end: last.timestamp, balance_start: account.balance,
    balance_end: balance, equity_end: endEquity, net_profit: net, return_pct: net / account.balance * 100,
    gross_profit: grossProfit, gross_loss: grossLoss, profit_factor: profitFactor,
    trades_count: trades.length, wins, losses, win_rate: trades.length ? wins / trades.length * 100 : 0,
    expected: trades.length ? net / trades.length : 0, max_dd: maxDD, max_dd_pct: maxDDPct,
    max_positions: maxPositions, max_margin: maxMargin, commission: totalCommission, swap: totalSwap,
    ambiguous, filtered, open_positions: positions.length, floating: floatingEnd,
    stop_reason: stopped ? 'max_drawdown_stop' : 'data_end', data_count: data.length,
    equity_curve: equityCurve, trades: trades.slice(-1000)
  };
}
function metric(label, value, className) {
  return '<div class="result-metric"><span>' + esc(label) + '</span><strong class="' + (className || '') + '">' + esc(value) + '</strong></div>';
}
function showReport(result) {
  const host = $('#result-detail');
  const trades = result.trades.length ? result.trades.slice().reverse().map(trade =>
    '<tr><td>' + new Date(trade.opened).toISOString().slice(0, 19) + '</td><td>' + trade.side +
    '</td><td>' + trade.entry.toFixed(2) + '</td><td>' + new Date(trade.closed).toISOString().slice(0, 19) +
    '</td><td>' + trade.exit.toFixed(2) + '</td><td class="' + (trade.pnl >= 0 ? 'positive' : 'negative') +
    '">' + usd(trade.pnl) + '</td><td>' + esc(trade.reason) + '</td></tr>').join('') :
    '<tr><td colspan="7" class="empty">Tidak ada posisi yang ditutup.</td></tr>';
  host.innerHTML = '<article class="panel result-detail-panel"><div class="panel-top"><div><small class="eyebrow">BACKTEST REPORT · ' +
    esc(result.id) + '</small><b>' + esc(result.ea.name) + ' v' + esc(result.ea.version) + '</b></div><small>' +
    result.config.market.timeframe.toUpperCase() + ' · ' + result.data_count.toLocaleString() + ' BARS</small></div><div class="result-metrics">' +
    metric('NET PROFIT', usd(result.net_profit), result.net_profit >= 0 ? 'positive' : 'negative') +
    metric('NET RETURN', pct(result.return_pct), result.net_profit >= 0 ? 'positive' : 'negative') +
    metric('PROFIT FACTOR', Number.isFinite(result.profit_factor) ? result.profit_factor.toFixed(2) : '∞', result.profit_factor >= 1 ? 'positive' : 'negative') +
    metric('MAX DRAWDOWN', usd(result.max_dd) + ' (' + result.max_dd_pct.toFixed(1) + '%)', 'negative') +
    metric('CLOSED TRADES', result.trades_count.toLocaleString()) + metric('WIN RATE', result.win_rate.toFixed(1) + '%') +
    metric('EXPECTED PAYOFF', usd(result.expected), result.expected >= 0 ? 'positive' : 'negative') +
    metric('MAX POSITIONS', String(result.max_positions)) + '</div><small class="eyebrow">EQUITY CURVE · MARK TO MARKET</small><div class="mini-chart" id="equity-chart"></div>' +
    '<small class="eyebrow">TRADE LOG · LAST ' + result.trades.length + ' POSITIONS</small><div class="table-wrap"><table><thead><tr><th>OPEN UTC</th><th>SIDE</th><th>ENTRY</th><th>CLOSE UTC</th><th>EXIT</th><th>NET PNL</th><th>REASON</th></tr></thead><tbody>' +
    trades + '</tbody></table></div><div class="inline-note">OHLC approximation. ' + result.ambiguous +
    ' candle(s) with both stop sides touched skipped; ' + result.filtered +
    ' trigger candles filtered by max spread. Not an MT5 native report.</div></article>';
  if (S.reportChart) S.reportChart.remove();
  const element = $('#equity-chart');
  S.reportChart = LightweightCharts.createChart(element, {
    width: element.clientWidth, height: element.clientHeight,
    layout: { background: { type: 'solid', color: '#101923' }, textColor: '#8998aa' },
    grid: { vertLines: { color: '#1d2936' }, horzLines: { color: '#1d2936' } },
    rightPriceScale: { borderColor: '#293747' }, timeScale: { borderColor: '#293747', timeVisible: true }
  });
  S.reportChart.addLineSeries({ color: '#d5ad65', lineWidth: 2 }).setData(result.equity_curve);
  S.reportChart.timeScale().fitContent();
}
$('#backtest-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (selectedCustomEA) {
    toast('File custom sudah tersimpan, tetapi belum dapat dieksekusi. Backtest custom memerlukan runner MetaTrader 5 native.', 'error');
    return;
  }
  const error = updateReadiness(), config = collectConfig();
  if (error) { toast(error, 'error'); return; }
  const button = $('#run-backtest');
  button.disabled = true; button.textContent = 'Loading data…';
  try {
    const rows = await loadDataset(config.market.timeframe);
    button.textContent = 'Running simulation…';
    await new Promise(requestAnimationFrame);
    const result = runGridModel(rows, config);
    result.created_at = new Date().toISOString();
    S.last = result;
    const list = read('ea-lab-results', []);
    const summary = Object.assign({}, result);
    delete summary.config; delete summary.equity_curve; delete summary.trades;
    write('ea-lab-results', [summary].concat(list.filter(item => item.id !== result.id)).slice(0, 30));
    const fullReports = read('ea-lab-full-reports', []);
    write('ea-lab-full-reports', [result].concat(fullReports.filter(item => item.id !== result.id)).slice(0, 3));
    refreshSummary();
    showReport(result);
    const openButton = document.createElement('button');
    openButton.className = 'btn'; openButton.type = 'button'; openButton.textContent = 'Open Test Results';
    openButton.addEventListener('click', () => go('results'));
    $('#result-detail').prepend(openButton);
    $('#result-detail').scrollIntoView({ behavior: 'smooth' });
    toast('Backtest selesai.', 'success');
  } catch (error) { toast(error.message || 'Backtest gagal.', 'error'); }
  finally { button.disabled = false; button.textContent = '▶ Run backtest'; updateReadiness(); }
});

function renderLibrary() {
  const initial = '<article class="ea-card"><b class="tag">READY · OHLC</b><h3>XAU Grid Stop Scalper</h3><p>Rolling two-sided stop grid · initial adapter.</p><footer>v1.10 · ea/XAU_GridStop_Scalper.mq5 · Browser OHLC</footer></article>';
  const other = S.library.filter(item => item.name !== 'XAU Grid Stop Scalper').map(item =>
    '<article class="ea-card"><small>SOURCE ADDED</small><h3>' + esc(item.name) + '</h3><p>File metadata recorded locally.</p><footer>' +
    esc(item.version || 'Unspecified') + ' · ' + esc(item.source || 'Local file') + ' · Engine not connected</footer></article>').join('');
  $('#ea-library').innerHTML = initial + other;
  $('#ea-count-stat').textContent = S.library.length;
}
function addLibraryFile(file) {
  if (!file || S.library.some(item => item.source === file.name)) return;
  S.library.push({ name: file.name.replace(/\.(mq5|mqh)$/i, ''), version: 'Unspecified', source: file.name });
  write('ea-lab-library', S.library);
  renderLibrary();
  toast(file.name + ' dicatat di browser. Belum diunggah ke GitHub.', 'success');
}
$('#add-ea').addEventListener('click', () => $('#library-file').click());
$('#library-file').addEventListener('change', function () { addLibraryFile(this.files[0]); this.value = ''; });

function renderResults() {
  const rows = read('ea-lab-results', []);
  $('#result-count').textContent = rows.length;
  $('#results-table').innerHTML = rows.length ? rows.map(result =>
    '<tr class="result-row" data-result-id="' + esc(result.id) + '"><td>' + esc(result.id) + '</td><td>' + esc(result.ea.name) + ' / ' + esc(result.ea.version) +
    '</td><td>' + new Date(result.start).toISOString().slice(0, 10) + ' — ' + new Date(result.end).toISOString().slice(0, 10) +
    '</td><td>' + result.trades_count + '</td><td class="' + (result.net_profit >= 0 ? 'positive' : 'negative') + '">' +
    usd(result.net_profit) + '</td><td>' + pct(result.return_pct) + '</td><td>' +
    (Number.isFinite(result.profit_factor) ? result.profit_factor.toFixed(2) : '∞') +
    '</td><td class="negative">' + result.max_dd_pct.toFixed(1) + '%</td><td>' +
    new Date(result.created_at).toLocaleString('id-ID') + '</td></tr>').join('') :
    '<tr><td colspan="9" class="empty">Belum ada hasil pengujian.</td></tr>';
  $('.result-row').forEach(row => row.addEventListener('click', () => {
    const id = row.dataset.resultId;
    const report = read('ea-lab-full-reports', []).find(item => item.id === id);
    if (report) { S.last = report; showReport(report); $('#result-detail').scrollIntoView({ behavior: 'smooth' }); }
    else toast('Laporan lengkap tidak ditemukan di browser ini.', 'error');
  }));
}
$('#clear-results').addEventListener('click', () => {
  if (!confirm('Hapus ringkasan pengujian lokal?')) return;
  localStorage.removeItem('ea-lab-results');
  renderResults(); refreshSummary(); toast('Riwayat lokal dihapus.', 'success');
});
function refreshSummary() {
  const rows = read('ea-lab-results', []);
  $('#result-count').textContent = rows.length;
  $('#run-count-stat').textContent = rows.length;
  $('#ea-count-stat').textContent = S.library.length;
  $('#recent-table').innerHTML = rows.length ? rows.slice(0, 5).map(result =>
    '<tr><td>' + esc(result.id) + '</td><td>' + esc(result.ea.name) + ' v' + esc(result.ea.version) +
    '</td><td>' + new Date(result.start).toISOString().slice(0, 10) + ' — ' + new Date(result.end).toISOString().slice(0, 10) +
    '</td><td class="' + (result.net_profit >= 0 ? 'positive' : 'negative') + '">' + pct(result.return_pct) +
    '</td><td>' + (Number.isFinite(result.profit_factor) ? result.profit_factor.toFixed(2) : '∞') +
    '</td><td>COMPLETE</td></tr>').join('') :
    '<tr><td colspan="6" class="empty">Belum ada backtest.</td></tr>';
}
window.addEventListener('resize', () => {
  if (S.dash) S.dash.applyOptions({ width: $('#dashboard-chart').clientWidth });
  if (S.hist) S.hist.applyOptions({ width: $('#history-chart').clientWidth });
  if (S.reportChart && $('#equity-chart')) S.reportChart.applyOptions({ width: $('#equity-chart').clientWidth });
});
refreshSummary();
renderLibrary();
initDashboardChart();
if (selectedCustomEA) applyCustomEASelection(selectedCustomEA, false);
updateReadiness();
})();