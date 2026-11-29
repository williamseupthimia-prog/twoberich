/* TWOBERICH Fair Value Gap detector
 * Detects three-candle bullish/bearish imbalances on completed candles and
 * tracks each zone through touch, partial mitigation, fill, invalidation or expiry.
 * Pure analysis only: no chart mutation, storage, network or trade execution.
 */
(function (root) {
  'use strict';

  function validBar(bar) {
    return !!bar && Number.isFinite(bar.time) &&
      Number.isFinite(bar.open) && Number.isFinite(bar.high) &&
      Number.isFinite(bar.low) && Number.isFinite(bar.close) &&
      bar.high >= Math.max(bar.open, bar.close) &&
      bar.low <= Math.min(bar.open, bar.close);
  }

  function prepareBars(inputBars, closedBarsOnly) {
    const sorted = Array.isArray(inputBars) ? inputBars.filter(validBar).slice() : [];
    sorted.sort((a, b) => a.time - b.time);
    const unique = [];
    for (const bar of sorted) {
      if (unique.length && unique[unique.length - 1].time === bar.time) unique[unique.length - 1] = bar;
      else unique.push(bar);
    }
    if (closedBarsOnly && unique.length) unique.pop();
    return unique;
  }

  function trueRange(bar, previous) {
    if (!previous) return bar.high - bar.low;
    return Math.max(bar.high - bar.low, Math.abs(bar.high - previous.close), Math.abs(bar.low - previous.close));
  }

  function atrAt(bars, index, period) {
    const start = Math.max(0, index - period + 1);
    let total = 0;
    let count = 0;
    for (let i = start; i <= index; i++) {
      total += trueRange(bars[i], i > 0 ? bars[i - 1] : null);
      count++;
    }
    return count ? total / count : 0;
  }

  function updateGap(gap, candle, barIndex, options) {
    if (gap.status === 'FILLED' || gap.status === 'INVALIDATED' || gap.status === 'EXPIRED') return;
    const age = barIndex - gap.creationIndex;
    if (options.maxAgeBars > 0 && age > options.maxAgeBars) {
      gap.status = 'EXPIRED';
      gap.expiredAt = candle.time;
      gap.lastUpdateTime = candle.time;
      return;
    }

    const width = Math.max(gap.top - gap.bottom, 1e-12);
    if (gap.direction === 'BULLISH') {
      if (candle.close < gap.bottom) {
        gap.status = 'INVALIDATED';
        gap.mitigationPercent = 100;
        gap.invalidatedAt = candle.time;
      } else if (candle.low <= gap.bottom) {
        gap.status = 'FILLED';
        gap.mitigationPercent = 100;
        gap.filledAt = candle.time;
      } else if (candle.low <= gap.top) {
        const depth = Math.max(0, Math.min(width, gap.top - candle.low));
        gap.mitigationPercent = Math.round(depth / width * 1000) / 10;
        gap.status = gap.mitigationPercent > 0 ? 'PARTIALLY_MITIGATED' : 'TOUCHED';
        if (gap.touchAt == null) gap.touchAt = candle.time;
        if (gap.mitigationPercent > 0 && gap.mitigatedAt == null) gap.mitigatedAt = candle.time;
      }
    } else {
      if (candle.close > gap.top) {
        gap.status = 'INVALIDATED';
        gap.mitigationPercent = 100;
        gap.invalidatedAt = candle.time;
      } else if (candle.high >= gap.top) {
        gap.status = 'FILLED';
        gap.mitigationPercent = 100;
        gap.filledAt = candle.time;
      } else if (candle.high >= gap.bottom) {
        const depth = Math.max(0, Math.min(width, candle.high - gap.bottom));
        gap.mitigationPercent = Math.round(depth / width * 1000) / 10;
        gap.status = gap.mitigationPercent > 0 ? 'PARTIALLY_MITIGATED' : 'TOUCHED';
        if (gap.touchAt == null) gap.touchAt = candle.time;
        if (gap.mitigationPercent > 0 && gap.mitigatedAt == null) gap.mitigatedAt = candle.time;
      }
    }
    gap.lastUpdateTime = candle.time;
  }

  function detectFairValueGaps(inputBars, userOptions) {
    const opts = Object.assign({
      closedBarsOnly: true,
      atrPeriod: 14,
      minGapATR: 0.05,
      minGapTicks: 0,
      tickSize: 0,
      maxAgeBars: 300,
      maxGaps: 200,
      includeTerminal: true
    }, userOptions || {});

    opts.atrPeriod = Math.max(2, Math.floor(Number(opts.atrPeriod) || 14));
    opts.minGapATR = Math.max(0, Number(opts.minGapATR) || 0);
    opts.minGapTicks = Math.max(0, Number(opts.minGapTicks) || 0);
    opts.tickSize = Math.max(0, Number(opts.tickSize) || 0);
    opts.maxAgeBars = Math.max(0, Math.floor(Number(opts.maxAgeBars) || 0));
    opts.maxGaps = Math.max(1, Math.floor(Number(opts.maxGaps) || 200));

    const bars = prepareBars(inputBars, opts.closedBarsOnly);
    const gaps = [];
    if (bars.length < 3) return gaps;

    for (let i = 2; i < bars.length; i++) {
      const candle = bars[i];

      // Update gaps created on earlier candles before checking a new formation.
      for (const gap of gaps) updateGap(gap, candle, i, opts);

      const first = bars[i - 2];
      const gapATR = atrAt(bars, i, opts.atrPeriod);
      const minimumWidth = Math.max(opts.minGapTicks * opts.tickSize, gapATR * opts.minGapATR);

      // Bullish FVG: the third candle's low is above the first candle's high.
      const bullishWidth = candle.low - first.high;
      if (bullishWidth > 0 && bullishWidth >= minimumWidth) {
        gaps.push({
          id: 'FVG-' + String(candle.time) + '-BULL',
          type: 'FVG',
          direction: 'BULLISH',
          side: 'LONG',
          bottom: first.high,
          top: candle.low,
          midpoint: (first.high + candle.low) / 2,
          width: bullishWidth,
          widthATR: gapATR ? Math.round(bullishWidth / gapATR * 1000) / 1000 : null,
          creationTime: candle.time,
          creationIndex: i,
          firstCandleTime: first.time,
          status: 'OPEN',
          mitigationPercent: 0,
          touchAt: null,
          mitigatedAt: null,
          filledAt: null,
          invalidatedAt: null,
          expiredAt: null,
          lastUpdateTime: candle.time
        });
      }

      // Bearish FVG: the third candle's high is below the first candle's low.
      const bearishWidth = first.low - candle.high;
      if (bearishWidth > 0 && bearishWidth >= minimumWidth) {
        gaps.push({
          id: 'FVG-' + String(candle.time) + '-BEAR',
          type: 'FVG',
          direction: 'BEARISH',
          side: 'SHORT',
          bottom: candle.high,
          top: first.low,
          midpoint: (candle.high + first.low) / 2,
          width: bearishWidth,
          widthATR: gapATR ? Math.round(bearishWidth / gapATR * 1000) / 1000 : null,
          creationTime: candle.time,
          creationIndex: i,
          firstCandleTime: first.time,
          status: 'OPEN',
          mitigationPercent: 0,
          touchAt: null,
          mitigatedAt: null,
          filledAt: null,
          invalidatedAt: null,
          expiredAt: null,
          lastUpdateTime: candle.time
        });
      }

      if (gaps.length > opts.maxGaps) gaps.splice(0, gaps.length - opts.maxGaps);
    }

    return opts.includeTerminal ? gaps : gaps.filter(gap =>
      gap.status !== 'FILLED' && gap.status !== 'INVALIDATED' && gap.status !== 'EXPIRED'
    );
  }

  function analyseFairValueGaps(inputBars, context, userOptions) {
    const gaps = detectFairValueGaps(inputBars, userOptions);
    const symbol = String(context && context.symbol || 'UNKNOWN');
    const timeframe = String(context && context.timeframe || 'UNKNOWN');
    const active = gaps.filter(gap => gap.status === 'OPEN' || gap.status === 'TOUCHED' || gap.status === 'PARTIALLY_MITIGATED');
    return {
      symbol,
      timeframe,
      identity: symbol + '|' + timeframe,
      gaps,
      active,
      latestBullish: active.filter(gap => gap.direction === 'BULLISH').slice(-1)[0] || null,
      latestBearish: active.filter(gap => gap.direction === 'BEARISH').slice(-1)[0] || null,
      counts: {
        total: gaps.length,
        active: active.length,
        open: gaps.filter(gap => gap.status === 'OPEN').length,
        partial: gaps.filter(gap => gap.status === 'PARTIALLY_MITIGATED').length,
        filled: gaps.filter(gap => gap.status === 'FILLED').length,
        invalidated: gaps.filter(gap => gap.status === 'INVALIDATED').length,
        expired: gaps.filter(gap => gap.status === 'EXPIRED').length
      }
    };
  }

  root.TWBDetectors = root.TWBDetectors || {};
  root.TWBDetectors.fairValueGap = Object.freeze({
    detect: detectFairValueGaps,
    analyze: analyseFairValueGaps
  });
})(typeof window !== 'undefined' ? window : globalThis);
