/* TWOBERICH MT4 indicator library and chart attachment controls.
   Indicator binaries remain installed in the user's MT4 terminal. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const STORAGE_KEY = 'twoberich-mt4-indicators-v1';
  const MAX_SLOTS = 5;
  const FALLBACK_COLORS = ['#f6bd60','#4cc9f0','#f28482','#b8e986','#cdb4db'];
  let configured = readConfigured();
  let timer = null;
  let polling = false;
  let lastFeedKey = '';
  let lastStatus = '';

  function readConfigured() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(value) ? value.filter(item =>
        item && Number.isInteger(Number(item.slot)) &&
        Number(item.slot) >= 1 && Number(item.slot) <= MAX_SLOTS &&
        typeof item.name === 'string' && item.name.trim()
      ).slice(0, MAX_SLOTS).map(item => ({
        slot: Number(item.slot),
        name: item.name.trim(),
        buffer: Math.max(0, Math.min(7, Number(item.buffer) || 0)),
        color: /^#[0-9a-f]{6}$/i.test(item.color || '') ? item.color : FALLBACK_COLORS[Number(item.slot)-1],
        scaleMode: item.scaleMode === 'independent' ? 'independent' : 'overlay',
        enabled: item.enabled !== false
      })) : [];
    } catch (_) { return []; }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(configured)); } catch (_) {}
    render();
    refresh();
  }

  function status(message, good=false) {
    const element = $('mt4BridgeStatus');
    if (element) {
      element.textContent = message;
      element.dataset.good = good ? '1' : '0';
    }
    lastStatus = message;
  }

  function currentSymbol() {
    return String($('chartSymbol')?.value || $('symbol')?.value || '').trim();
  }

  function currentTimeframe() {
    return String($('timeframe')?.value || 'M1').toUpperCase();
  }

  function render() {
    const root = $('mt4IndicatorList');
    if (!root) return;
    root.textContent = '';

    if (!configured.length) {
      const empty = document.createElement('div');
      empty.className = 'mt4-empty';
      empty.textContent = 'No MT4 indicators added. Enter an indicator name or choose a .mq4/.ex4 file to prefill its name.';
      root.appendChild(empty);
      return;
    }

    configured.slice().sort((a,b)=>a.slot-b.slot).forEach(item => {
      const row = document.createElement('div');
      row.className = 'mt4-indicator-row';

      const swatch = document.createElement('span');
      swatch.className = 'mt4-swatch';
      swatch.style.background = item.color;
      row.appendChild(swatch);

      const label = document.createElement('label');
      label.className = 'mt4-indicator-label';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.enabled;
      checkbox.dataset.toggleSlot = String(item.slot);
      const name = document.createElement('span');
      name.textContent = item.name + ' · buffer ' + item.buffer;
      const meta = document.createElement('small');
      meta.textContent = 'EA slot ' + item.slot + ' · ' + (item.scaleMode === 'independent' ? 'separate price axis' : 'price overlay');
      label.append(checkbox, name, meta);
      row.appendChild(label);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'plain-btn mt4-remove';
      remove.dataset.removeSlot = String(item.slot);
      remove.textContent = 'Remove';
      row.appendChild(remove);

      root.appendChild(row);
    });
  }

  function addIndicator() {
    const name = String($('mt4IndicatorName')?.value || '').trim().replace(/\.(mq4|ex4)$/i, '');
    const buffer = Math.max(0, Math.min(7, Number($('mt4IndicatorBuffer')?.value || 0)));
    const color = $('mt4IndicatorColor')?.value || FALLBACK_COLORS[configured.length % FALLBACK_COLORS.length];
    const scaleMode = $('mt4ScaleMode')?.value === 'independent' ? 'independent' : 'overlay';
    if (!name) {
      status('Enter an MT4 indicator name or choose its file first.');
      return;
    }

    const existing = configured.find(item => item.name.toLowerCase() === name.toLowerCase() && item.buffer === buffer);
    if (existing) {
      existing.enabled = true;
      existing.color = color;
      existing.scaleMode = scaleMode;
      status('Re-enabled ' + name + ' · buffer ' + buffer + '. Match its EA slot inputs in MT4.', true);
      save();
      return;
    }

    const used = new Set(configured.map(item => item.slot));
    let slot = 0;
    for (let i = 1; i <= MAX_SLOTS; i++) if (!used.has(i)) { slot = i; break; }
    if (!slot) {
      status('All five MT4 indicator slots are in use. Remove one before adding another.');
      return;
    }

    configured.push({slot, name, buffer, color, scaleMode, enabled:true});
    if ($('mt4IndicatorName')) $('mt4IndicatorName').value = '';
    if ($('mt4IndicatorFile')) $('mt4IndicatorFile').value = '';
    status('Added ' + name + ' to website slot ' + slot + '. Set Indicator' + slot + 'Name and Indicator' + slot + 'Buffer to the same values in the MT4 EA inputs.', true);
    save();
  }

  function onListClick(event) {
    const toggle = event.target.closest('[data-toggle-slot]');
    if (toggle) {
      const item = configured.find(x => x.slot === Number(toggle.dataset.toggleSlot));
      if (item) item.enabled = toggle.checked;
      save();
      return;
    }
    const remove = event.target.closest('[data-remove-slot]');
    if (remove) {
      const slot = Number(remove.dataset.removeSlot);
      configured = configured.filter(x => x.slot !== slot);
      status('Removed website slot ' + slot + '. Clear the matching Indicator' + slot + 'Name input in MT4 if you no longer need it.');
      save();
    }
  }

  function applyFeed(feed, symbol, timeframe) {
    const indicators = [];
    const sourceIndicators = Array.isArray(feed.indicators) ? feed.indicators : [];
    for (const item of configured) {
      if (!item.enabled) continue;
      const found = sourceIndicators.find(source =>
        String(source.name || '').toLowerCase() === item.name.toLowerCase() &&
        Number(source.buffer) === item.buffer
      );
      if (!found) continue;
      const values = (found.values || []).map(point => ({
        time: Number(point.time),
        value: Number(point.value)
      })).filter(point => Number.isFinite(point.time) && Number.isFinite(point.value));
      if (!values.length) continue;
      indicators.push({
        id: 'mt4-slot-' + item.slot,
        name: item.name,
        buffer: item.buffer,
        color: item.color,
        scaleMode: item.scaleMode,
        values
      });
    }

    if (window.TWBChart && typeof window.TWBChart.setExternalIndicators === 'function') {
      window.TWBChart.setExternalIndicators(indicators);
    }

    const missing = configured.filter(item => item.enabled && !sourceIndicators.some(source =>
      String(source.name || '').toLowerCase() === item.name.toLowerCase() &&
      Number(source.buffer) === item.buffer
    ));
    const age = Number(feed.age_seconds || 0);
    if (feed.stale || age > 15) {
      status('MT4 connected, but data is stale (' + age + 's). Check that MT4 and the bridge EA are running.');
    } else if (missing.length) {
      status('MT4 feed received for ' + symbol + ' ' + timeframe + ', but waiting for: ' +
        missing.map(x => x.name + ' buffer ' + x.buffer + ' (EA slot ' + x.slot + ')').join(', ') +
        '. Match these names/buffers in the MT4 EA inputs.', true);
    } else if (!configured.length) {
      status('MT4 connected for ' + symbol + ' ' + timeframe + '. Add indicators above to display their buffers.', true);
    } else {
      status('MT4 connected · ' + symbol + ' ' + timeframe + ' · ' + indicators.length + ' indicator plot(s) on chart.', true);
    }
  }

  async function refresh() {
    if (polling) return;
    const symbol = currentSymbol();
    const timeframe = currentTimeframe();
    if (!symbol || !window.TWBMT4Bridge) return;
    polling = true;
    try {
      const feed = await window.TWBMT4Bridge.getMarket(symbol, timeframe);
      const key = symbol + '|' + timeframe + '|' + String(feed.received_at || '');
      lastFeedKey = key;
      applyFeed(feed, symbol, timeframe);
    } catch (error) {
      if (error && error.status === 404) {
        const names = configured.filter(item => item.enabled).map(item => item.name + ' [' + item.buffer + ']');
        status('Waiting for MT4 publisher on ' + symbol + ' ' + timeframe +
          (names.length ? '. EA slots expected: ' + names.join(', ') : '. Attach TWOBERICH_MT4_Bridge to the matching MT4 chart.'));
      } else {
        status('MT4 bridge read error: ' + String(error && error.message || error));
      }
      if (window.TWBChart && typeof window.TWBChart.setExternalIndicators === 'function') {
        window.TWBChart.setExternalIndicators([]);
      }
    } finally {
      polling = false;
    }
  }

  function init() {
    const add = $('mt4AddIndicator');
    if (add) add.addEventListener('click', addIndicator);
    $('mt4IndicatorList')?.addEventListener('change', onListClick);
    $('mt4IndicatorList')?.addEventListener('click', onListClick);

    $('mt4IndicatorFile')?.addEventListener('change', event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const name = file.name.replace(/\.(mq4|ex4)$/i, '');
      if ($('mt4IndicatorName')) $('mt4IndicatorName').value = name;
      status('Selected ' + file.name + '. Copy/compile it into MT4 MQL4/Indicators first; the browser only prefills its name.');
    });

    ['chartSymbol','symbol','timeframe'].forEach(id => $(id)?.addEventListener('change', refresh));
    render();
    refresh();
    if (timer) clearInterval(timer);
    timer = setInterval(refresh, 2500);
  }

  window.TWBMT4Indicators = { refresh, getConfigured: () => configured.slice() };
  document.addEventListener('DOMContentLoaded', init);
})();
