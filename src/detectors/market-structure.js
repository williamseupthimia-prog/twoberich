/* TWOBERICH Market Structure detector
 * Detects BOS (continuation) and MSS (opposing structure shift) from confirmed
 * swing levels. A break is accepted only after a candle closes beyond the level.
 * Pure analysis module: no chart writes, persistence, network calls or execution.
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
      if (unique.length && unique[unique.length - 1].time === bar.time) {
        unique[unique.length - 1] = bar;
      } else {
        unique.push(bar);
      }
    }
    if (closedBarsOnly && unique.length) unique.pop();
    return unique;
  }

  function isPivotHigh(bars, index, left, right) {
    if (!bars[index] || index < left || index + right >= bars.length) return false;
    const value = bars[index].high;
    for (let i = index - left; i <= index + right; i++) {
      if (i === index) continue;
      if (bars[i].high > value || (i < index && bars[i].high === value)) return false;
    }
    return true;
  }

  function isPivotLow(bars, index, left, right) {
    if (!bars[index] || index < left || index + right >= bars.length) return false;
    const value = bars[index].low;
    for (let i = index - left; i <= index + right; i++) {
      if (i === index) continue;
      if (bars[i].low < value || (i < index && bars[i].low === value)) return false;
    }
    return true;
  }

  function trueRange(bar, previous) {
    if (!previous) return bar.high - bar.low;
    return Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - previous.close),
      Math.abs(bar.low - previous.close)
    );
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

  function inferBias(highs, lows) {
    if (highs.length < 2 || lows.length < 2) return 'NEUTRAL';
    const previousHigh = highs[highs.length - 2].price;
    const latestHigh = highs[highs.length - 1].price;
    const previousLow = lows[lows.length - 2].price;
    const latestLow = lows[lows.length - 1].price;
    if (latestHigh > previousHigh && latestLow > previousLow) return 'BULLISH';
    if (latestHigh < previousHigh && latestLow < previousLow) return 'BEARISH';
    return 'NEUTRAL';
  }

  function normaliseBias(value) {
    const bias = String(value || 'NEUTRAL').toUpperCase();
    if (bias === 'BUY' || bias === 'LONG' || bias === 'BULL' || bias === 'BULLISH') return 'BULLISH';
    if (bias === 'SELL' || bias === 'SHORT' || bias === 'BEAR' || bias === 'BEARISH') return 'BEARISH';
    return 'NEUTRAL';
  }

  function strengthScore(bar, level, direction, atr) {
    const range = Math.max(bar.high - bar.low, 1e-12);
    const body = Math.abs(bar.close - bar.open);
    const closeDistance = direction === 'BULLISH' ? bar.close - level : level - bar.close;
    const breakATR = Math.max(0, closeDistance / Math.max(atr, 1e-12));
    const bodyATR = body / Math.max(atr, 1e-12);
    const directionalBody = direction === 'BULLISH' ? bar.close > bar.open : bar.close < bar.open;
    const closePosition = direction === 'BULLISH'
      ? (bar.close - bar.low) / range
      : (bar.high - bar.close) / range;
    const distanceScore = Math.min(1, breakATR / 0.5) * 30;
    const bodyScore = Math.min(1, bodyATR / 1.0) * 30;
    const directionScore = directionalBody ? 20 : 0;
    const closeScore = Math.max(0, Math.min(1, closePosition)) * 20;
    return Math.round((distanceScore + bodyScore + directionScore + closeScore) * 10) / 10;
  }

  function detectMarketStructure(inputBars, userOptions) {
    const opts = Object.assign({
      pivotLeft: 3,
      pivotRight: 3,
      atrPeriod: 14,
      minBreakDistanceATR: 0,
      closedBarsOnly: true,
      initialBias: 'NEUTRAL',
      maxEvents: 100
    }, userOptions || {});

    const left = Math.max(1, Math.floor(Number(opts.pivotLeft) || 3));
    const right = Math.max(1, Math.floor(Number(opts.pivotRight) || 3));
    const atrPeriod = Math.max(2, Math.floor(Number(opts.atrPeriod) || 14));
    const minBreakDistanceATR = Math.max(0, Number(opts.minBreakDistanceATR) || 0);
    const bars = prepareBars(inputBars, opts.closedBarsOnly);
    const minimumBars = left + right + Math.max(atrPeriod, 5) + 2;

    if (bars.length < minimumBars) {
      return {
        ready: false,
        reason: 'Not enough completed candles to confirm swing structure.',
        bias: normaliseBias(opts.initialBias),
        events: [],
        latest: null
      };
    }

    let activeHigh = null;
    let activeLow = null;
    let bias = normaliseBias(opts.initialBias);
    const pivotHighs = [];
    const pivotLows = [];
    const events = [];

    for (let i = 1; i < bars.length; i++) {
      const pivotIndex = i - right;

      // Confirm a pivot only when all right-hand confirmation candles have closed.
      if (pivotIndex >= left) {
        if (isPivotHigh(bars, pivotIndex, left, right)) {
          activeHigh = { price: bars[pivotIndex].high, time: bars[pivotIndex].time, index: pivotIndex };
          pivotHighs.push(activeHigh);
          if (pivotHighs.length > 8) pivotHighs.shift();
        }
        if (isPivotLow(bars, pivotIndex, left, right)) {
          activeLow = { price: bars[pivotIndex].low, time: bars[pivotIndex].time, index: pivotIndex };
          pivotLows.push(activeLow);
          if (pivotLows.length > 8) pivotLows.shift();
        }
      }

      const previous = bars[i - 1];
      const current = bars[i];
      const atr = atrAt(bars, i, atrPeriod);
      if (!atr) continue;

      const swingBias = inferBias(pivotHighs, pivotLows);
      const priorBias = bias !== 'NEUTRAL' ? bias : swingBias;
      const buffer = atr * minBreakDistanceATR;
      const breaksUp = !!activeHigh &&
        previous.close <= activeHigh.price + buffer &&
        current.close > activeHigh.price + buffer;
      const breaksDown = !!activeLow &&
        previous.close >= activeLow.price - buffer &&
        current.close < activeLow.price - buffer;

      if (breaksUp && breaksDown) {
        events.push({
          time: current.time,
          barIndex: i,
          type: 'AMBIGUOUS',
          side: 'CONFLICT',
          classification: 'AMBIGUOUS_BREAK',
          priorBias,
          newBias: 'NEUTRAL',
          reason: 'The same candle closed beyond both active swing levels; direction is ambiguous.',
          levels: { high: activeHigh.price, low: activeLow.price },
          strength: 0
        });
        activeHigh = null;
        activeLow = null;
        continue;
      }

      if (breaksUp) {
        const level = activeHigh;
        const classification = priorBias === 'BEARISH' ? 'MSS' : 'BOS';
        const event = {
          time: current.time,
          barIndex: i,
          type: classification,
          side: 'LONG',
          direction: 'BULLISH',
          classification,
          initialBreak: priorBias === 'NEUTRAL',
          priorBias,
          newBias: 'BULLISH',
          breakLevel: level.price,
          pivotTime: level.time,
          pivotBarIndex: level.index,
          close: current.close,
          breakDistanceATR: Math.round(((current.close - level.price) / atr) * 1000) / 1000,
          bodyATR: Math.round((Math.abs(current.close - current.open) / atr) * 1000) / 1000,
          strength: strengthScore(current, level.price, 'BULLISH', atr),
          reason: classification === 'MSS'
            ? 'Candle closed above the confirmed swing high against the prior bearish structure.'
            : 'Candle closed above the confirmed swing high, continuing or establishing bullish structure.'
        };
        events.push(event);
        bias = 'BULLISH';
        activeHigh = null;
      } else if (breaksDown) {
        const level = activeLow;
        const classification = priorBias === 'BULLISH' ? 'MSS' : 'BOS';
        const event = {
          time: current.time,
          barIndex: i,
          type: classification,
          side: 'SHORT',
          direction: 'BEARISH',
          classification,
          initialBreak: priorBias === 'NEUTRAL',
          priorBias,
          newBias: 'BEARISH',
          breakLevel: level.price,
          pivotTime: level.time,
          pivotBarIndex: level.index,
          close: current.close,
          breakDistanceATR: Math.round(((level.price - current.close) / atr) * 1000) / 1000,
          bodyATR: Math.round((Math.abs(current.close - current.open) / atr) * 1000) / 1000,
          strength: strengthScore(current, level.price, 'BEARISH', atr),
          reason: classification === 'MSS'
            ? 'Candle closed below the confirmed swing low against the prior bullish structure.'
            : 'Candle closed below the confirmed swing low, continuing or establishing bearish structure.'
        };
        events.push(event);
        bias = 'BEARISH';
        activeLow = null;
      }
    }

    const boundedEvents = events.slice(-Math.max(1, Math.floor(Number(opts.maxEvents) || 100)));
    const latest = boundedEvents.length ? boundedEvents[boundedEvents.length - 1] : null;
    return {
      ready: true,
      symbol: '',
      timeframe: '',
      bias,
      swingBias: inferBias(pivotHighs, pivotLows),
      activeLevels: {
        high: activeHigh ? { price: activeHigh.price, time: activeHigh.time } : null,
        low: activeLow ? { price: activeLow.price, time: activeLow.time } : null
      },
      events: boundedEvents,
      latest,
      reason: latest ? 'Latest confirmed market-structure event: ' + latest.classification : 'No confirmed BOS or MSS on the supplied closed candles.'
    };
  }

  function analyseMarketStructure(inputBars, context, userOptions) {
    const result = detectMarketStructure(inputBars, userOptions);
    const symbol = String(context && context.symbol || 'UNKNOWN');
    const timeframe = String(context && context.timeframe || 'UNKNOWN');
    return Object.assign({}, result, {
      symbol,
      timeframe,
      identity: symbol + '|' + timeframe
    });
  }

  root.TWBDetectors = root.TWBDetectors || {};
  root.TWBDetectors.marketStructure = Object.freeze({
    detect: detectMarketStructure,
    analyze: analyseMarketStructure,
    isPivotHigh,
    isPivotLow
  });
})(typeof window !== 'undefined' ? window : globalThis);
