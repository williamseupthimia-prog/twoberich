/* TWOBERICH Liquidity Sweep detector
 * Pure, closed-candle-only detector. Does not place orders or mutate candles.
 * Pivot sweeps and lookback sweeps are reported independently; "combined"
 * identifies cases where both methods confirm the same side on the same bar.
 */
(function (root) {
  'use strict';

  function validBar(b) {
    return b && Number.isFinite(b.time) &&
      Number.isFinite(b.open) && Number.isFinite(b.high) &&
      Number.isFinite(b.low) && Number.isFinite(b.close) &&
      b.high >= Math.max(b.open, b.close) &&
      b.low <= Math.min(b.open, b.close);
  }

  function isPivotHigh(bars, index, left, right) {
    const value = bars[index].high;
    for (let n = index - left; n <= index + right; n++) {
      if (n < 0 || n >= bars.length || n === index) continue;
      // Tie handling is deterministic: an equal high to the left disqualifies.
      if (bars[n].high > value || (n < index && bars[n].high === value)) return false;
    }
    return index + right < bars.length;
  }

  function isPivotLow(bars, index, left, right) {
    const value = bars[index].low;
    for (let n = index - left; n <= index + right; n++) {
      if (n < 0 || n >= bars.length || n === index) continue;
      if (bars[n].low < value || (n < index && bars[n].low === value)) return false;
    }
    return index + right < bars.length;
  }

  function detectLiquiditySweeps(inputBars, options) {
    const opts = Object.assign({
      pivotLeft: 3,
      pivotRight: 3,
      lookback: 20,
      methods: ['pivot', 'lookback'],
      minWickTicks: 0,
      tickSize: 0,
      closedBarsOnly: true
    }, options || {});

    const bars = Array.isArray(inputBars) ? inputBars.filter(validBar).slice() : [];
    bars.sort((a, b) => a.time - b.time);
    // Remove duplicate timestamps; keep the last supplied candle for that time.
    const unique = [];
    for (const bar of bars) {
      if (unique.length && unique[unique.length - 1].time === bar.time) unique[unique.length - 1] = bar;
      else unique.push(bar);
    }
    const data = unique;
    if (opts.closedBarsOnly && data.length) data.pop();
    const left = Math.max(1, Math.floor(opts.pivotLeft));
    const right = Math.max(1, Math.floor(opts.pivotRight));
    const lookback = Math.max(2, Math.floor(opts.lookback));
    const minWick = Math.max(0, Number(opts.minWickTicks) || 0) * Math.max(0, Number(opts.tickSize) || 0);
    const methods = new Set(opts.methods || ['pivot', 'lookback']);
    const results = [];

    for (let i = 1; i < data.length; i++) {
      const candle = data[i];
      const pivotEvents = [];
      const lookbackEvents = [];

      if (methods.has('pivot')) {
        // Only pivots whose right-hand confirmation candles have closed are eligible.
        for (let p = Math.max(left, i - right - 1); p < i; p++) {
          if (p + right >= i) continue;
          if (isPivotHigh(data, p, left, right)) {
            const level = data[p].high;
            if (candle.high > level + minWick && candle.close < level) {
              pivotEvents.push({ side: 'SHORT', kind: 'pivot-high-sweep', level, pivotTime: data[p].time });
            }
          }
          if (isPivotLow(data, p, left, right)) {
            const level = data[p].low;
            if (candle.low < level - minWick && candle.close > level) {
              pivotEvents.push({ side: 'LONG', kind: 'pivot-low-sweep', level, pivotTime: data[p].time });
            }
          }
        }
      }

      if (methods.has('lookback') && i >= lookback) {
        const prior = data.slice(i - lookback, i);
        const high = Math.max(...prior.map(b => b.high));
        const low = Math.min(...prior.map(b => b.low));
        if (candle.high > high + minWick && candle.close < high) {
          lookbackEvents.push({ side: 'SHORT', kind: 'lookback-high-sweep', level: high });
        }
        if (candle.low < low - minWick && candle.close > low) {
          lookbackEvents.push({ side: 'LONG', kind: 'lookback-low-sweep', level: low });
        }
      }

      const combinedSides = new Set(pivotEvents.map(e => e.side).filter(side =>
        lookbackEvents.some(e => e.side === side)
      ));
      const all = pivotEvents.concat(lookbackEvents);
      for (const event of all) {
        results.push({
          time: candle.time,
          barIndex: i,
          side: event.side,
          level: event.level,
          method: event.kind,
          pivotTime: event.pivotTime == null ? null : event.pivotTime,
          combined: combinedSides.has(event.side),
          candle: { open: candle.open, high: candle.high, low: candle.low, close: candle.close }
        });
      }
    }
    return results;
  }

  root.TWBDetectors = root.TWBDetectors || {};
  root.TWBDetectors.liquiditySweep = Object.freeze({
    detect: detectLiquiditySweeps,
    isPivotHigh,
    isPivotLow
  });
})(typeof window !== 'undefined' ? window : globalThis);
