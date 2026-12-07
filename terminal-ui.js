/* TWOBERICH terminal UI helpers.
   Watchlist entries are saved locally; no account or trading permissions are requested. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const KEY = 'twoberich-watchlist-v1';
  const source = $('symbol');
  const chartSelect = $('chartSymbol');
  const list = $('watchlistList');
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter(x => typeof x === 'string').slice(0, 30) : [];
    } catch (_) { return []; }
  };
  let saved = read();

  function optionFor(code) {
    if (!source) return null;
    return [...source.options].find(option => option.value === code) || null;
  }
  function renderWatchlist() {
    if (!list) return;
    list.textContent = '';
    if (!saved.length) {
      const empty = document.createElement('div');
      empty.className = 'watch-empty';
      empty.textContent = 'Your watchlist is empty. Select a market and press +.';
      list.appendChild(empty);
      return;
    }
    saved.forEach(code => {
      const option = optionFor(code);
      const row = document.createElement('div');
      row.className = 'watch-row-wrap';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'watch-row' + (chartSelect && chartSelect.value === code ? ' selected' : '');
      button.dataset.watchSymbol = code;
      const symbol = document.createElement('span');
      symbol.className = 'watch-symbol';
      symbol.textContent = code;
      const name = document.createElement('span');
      name.className = 'watch-name';
      name.textContent = option ? option.textContent : 'Deriv market';
      symbol.appendChild(name);
      button.appendChild(symbol);
      const marker = document.createElement('span');
      marker.className = 'watch-arrow';
      marker.textContent = '›';
      button.appendChild(marker);
      row.appendChild(button);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'watch-remove';
      remove.dataset.removeWatch = code;
      remove.setAttribute('aria-label', 'Remove ' + code + ' from watchlist');
      remove.textContent = '×';
      row.appendChild(remove);
      list.appendChild(row);
    });
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (_) {}
    renderWatchlist();
  }
  function choose(code) {
    if (!code || !chartSelect || !optionFor(code)) return;
    chartSelect.value = code;
    if (source) source.value = code;
    renderWatchlist();
    const load = $('chartScanBtn');
    if (load) load.click();
  }
  function addSelected() {
    const code = chartSelect && chartSelect.value;
    if (!code) {
      const status = $('headerConnection');
      if (status) status.textContent = 'Choose a market first';
      return;
    }
    if (!saved.includes(code)) saved.unshift(code);
    saved = saved.slice(0, 30);
    save();
  }
  $('addToWatchlist')?.addEventListener('click', addSelected);
  $('clearWatchlist')?.addEventListener('click', () => { saved = []; save(); });
  list?.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-watch]');
    if (remove) {
      saved = saved.filter(code => code !== remove.dataset.removeWatch);
      save();
      return;
    }
    const button = event.target.closest('[data-watch-symbol]');
    if (button) choose(button.dataset.watchSymbol);
  });
  chartSelect?.addEventListener('change', renderWatchlist);
  source && new MutationObserver(renderWatchlist).observe(source, { childList: true, subtree: true });
  renderWatchlist();

  const chartStatus = $('chartStatus');
  const headerStatus = $('headerConnection');
  if (chartStatus && headerStatus) {
    const syncStatus = () => {
      const text = chartStatus.textContent || 'Waiting for feed';
      headerStatus.textContent = text;
      headerStatus.style.color = chartStatus.dataset.good === '1' ? 'var(--green)' : 'var(--muted)';
    };
    new MutationObserver(syncStatus).observe(chartStatus, { childList: true, characterData: true, subtree: true, attributes: true });
    syncStatus();
  }
  const feed = $('feedMeta'), price = $('livePrice');
  const feedMirror = $('feedMetaMirror'), priceMirror = $('livePriceMirror');
  const assetCount = $('assetCount'), sideCount = $('assetCountSide');
  const qualified = $('qualified'), sideQualified = $('qualifiedSide');
  const timeframe = $('timeframe'), timeframeLabel = $('timeframeLabel');
  const strategy = $('strategy'), profileLabel = $('profileLabel');
  const mirror = () => {
    if (feedMirror && feed) feedMirror.textContent = feed.textContent;
    if (priceMirror && price) priceMirror.textContent = price.textContent;
    if (sideCount && assetCount) sideCount.textContent = assetCount.textContent;
    if (sideQualified && qualified) sideQualified.textContent = qualified.textContent;
    if (timeframeLabel && timeframe) timeframeLabel.textContent = ({M1:'1 minute',M5:'5 minutes',M15:'15 minutes',M30:'30 minutes',H1:'1 hour',H2:'2 hours',H4:'4 hours',D1:'1 day'})[timeframe.value] || timeframe.value;
    if (profileLabel && strategy) profileLabel.textContent = strategy.value.replace(' confluence','');
  };
  [feed,price,assetCount,qualified].filter(Boolean).forEach(el => new MutationObserver(mirror).observe(el,{childList:true,characterData:true,subtree:true}));
  timeframe?.addEventListener('change', mirror);
  strategy?.addEventListener('change', mirror);
  document.querySelectorAll('[data-chart-tf]').forEach(button => button.addEventListener('click', () => setTimeout(mirror, 0)));
  mirror();

  const notificationButton = $('notificationBtn');
  notificationButton?.addEventListener('click', async () => {
    if (!('Notification' in window)) {
      notificationButton.textContent = 'Alerts unavailable';
      notificationButton.disabled = true;
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      notificationButton.textContent = permission === 'granted' ? 'Alerts enabled' : 'Alerts not enabled';
      notificationButton.disabled = permission === 'granted';
    } catch (_) {
      notificationButton.textContent = 'Alerts unavailable';
    }
  });
})();