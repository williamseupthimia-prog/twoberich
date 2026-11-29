/* TWOBERICH Adaptive Liquidity Sweep detector
 * - Detects confirmed swing-pivot and rolling-lookback sweeps independently.
 * - Learns a symbol/timeframe-specific method preference from recent, resolved
 *   historical sweeps in the supplied candle series.
 * - Scores the latest confirmed candle and selects a method only when evidence
 *   is sufficiently strong. Conflicts/weak evidence return selected: null.
 * - Pure module: no network calls, storage, chart drawing, or order execution.
 */
(function (root) {
  'use strict';

  function validBar(b) {
    return !!b && Number.isFinite(b.time) &&
      Number.isFinite(b.open) && Number.isFinite(b.high) &&
      Number.isFinite(b.low) && Number.isFinite(b.close) &&
      b.high >= Math.max(b.open, b.close) &&
      b.low <= Math.min(b.open, b.close);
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
    for (let n = index - left; n <= index + right; n++) {
      if (n === index) continue;
      // An equal high to the left disqualifies the later candidate.
      if (bars[n].high > value || (n < index && bars[n].high === value)) return false;
    }
    return true;
  }

  function isPivotLow(bars, index, left, right) {
    if (!bars[index] || index < left || index + right >= bars.length) return false;
    const value = bars[index].low;
    for (let n = index - left; n <= index + right; n++) {
      if (n === index) continue;
      if (bars[n].low < value || (n < index && bars[n].low === value)) return false;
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
    let sum = 0;
    let count = 0;
    for (let i = start; i <= index; i++) {
      sum += trueRange(bars[i], i > 0 ? bars[i - 1] : null);
      count++;
    }
    return count ? sum / count : 0;
  }

  function detectOnBars(data, opts) {
    const left = Math.max(1, Math.floor(Number(opts.pivotLeft) || 3));
    const right = Math.max(1, Math.floor(Number(opts.pivotRight) || 3));
    const lookback = Math.max(2, Math.floor(Number(opts.lookback) || 20));
    const tickSize = Math.max(0, Number(opts.tickSize) || 0);
    const minWick = Math.max(0, Number(opts.minWickTicks) || 0) * tickSize;
    const methods = new Set(Array.isArray(opts.methods) ? opts.methods : ['pivot', 'lookback']);
    const results = [];

    for (let i = 1; i < data.length; i++) {
      const candle = data[i];
      const pivotEvents = [];
      const lookbackEvents = [];

      if (methods.has('pivot')) {
        // A pivot is eligible only after all right-side confirmation bars close.
        for (let p = left; p + right < i; p++) {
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
        let priorHigh = -Infinity;
        let priorLow = Infinity;
        for (let j = i - lookback; j < i; j++) {
          priorHigh = Math.max(priorHigh, data[j].high);
          priorLow = Math.min(priorLow, data[j].low);
        }
        if (candle.high > priorHigh + minWick && candle.close < priorHigh) {
          lookbackEvents.push({ side: 'SHORT', kind: 'lookback-high-sweep', level: priorHigh });
        }
        if (candle.low < priorLow - minWick && candle.close > priorLow) {
          lookbackEvents.push({ side: 'LONG', kind: 'lookback-low-sweep', level: priorLow });
        }
      }

      const combinedSides = new Set(pivotEvents.map(e => e.side).filter(side =>
        lookbackEvents.some(e => e.side === side)
      ));
      for (const event of pivotEvents.concat(lookbackEvents)) {
        results.push({
          time: candle.time,
          barIndex: i,
          side: event.side,
          level: event.level,
          method: event.kind,
          methodGroup: event.kind.indexOf('pivot-') === 0 ? 'pivot' : 'lookback',
          pivotTime: event.pivotTime == null ? null : event.pivotTime,
          combined: combinedSides.has(event.side),
          candle: { open: candle.open, high: candle.high, low: candle.low, close: candle.close }
        });
      }
    }
    return results;
  }

  function qualityScore(event, bars, options) {
    const index = event.barIndex;
    const candle = bars[index];
    if (!candle) return 0;
    const range = Math.max(candle.high - candle.low, Number(options.tickSize) || 0, 1e-12);
    const body = Math.abs(candle.close - candle.open);
    const atr = Math.max(atrAt(bars, index, options.atrPeriod), Number(options.tickSize) || 0, 1e-12);
    const wick = event.side === 'LONG'
      ? Math.max(0, Math.min(candle.open, candle.close) - candle.low)
      : Math.max(0, candle.high - Math.max(candle.open, candle.close));
    const wickRatio = Math.min(1, wick / range);
    const reclaim = event.side === 'LONG' ? candle.close - event.level : event.level - candle.close;
    const reclaimRatio = Math.max(0, Math.min(1, reclaim / range));
    const closeLocation = event.side === 'LONG'
      ? (candle.close - candle.low) / range
      : (candle.high - candle.close) / range;
    const displacement = Math.max(0, Math.min(1, body / atr));

    // 0-100 technical confirmation grade, identical for every instrument.
    return Math.round((
      wickRatio * 30 +
      reclaimRatio * 25 +
      Math.max(0, Math.min(1, closeLocation)) * 25 +
      displacement * 20
    ) * 10) / 10;
  }

  function simulatedOutcomeR(event, bars, horizon, options) {
    const index = event.barIndex;
    const signal = bars[index];
    if (!signal) return null;
    const entry = signal.close;
    const minRisk = Math.max(Number(options.tickSize) || 0, atrAt(bars, index, options.atrPeriod) * 0.05, 1e-10);
    const risk = event.side === 'LONG' ? Math.max(entry - signal.low, minRisk) : Math.max(signal.high - entry, minRisk);
    const stop = event.side === 'LONG' ? entry - risk : entry + risk;
    const target = event.side === 'LONG' ? entry + risk : entry - risk;
    const end = Math.min(bars.length - 1, index + horizon);

    for (let i = index + 1; i <= end; i++) {
      const bar = bars[i];
      const stopHit = event.side === 'LONG' ? bar.low <= stop : bar.high >= stop;
      const targetHit = event.side === 'LONG' ? bar.high >= target : bar.low <= target;
      // Conservative ambiguity handling: if SL and TP occur in one candle, count SL first.
      if (stopHit) return -1;
      if (targetHit) return 1;
    }

    const last = bars[end];
    const rawR = event.side === 'LONG' ? (last.close - entry) / risk : (entry - last.close) / risk;
    return Math.max(-1, Math.min(1, rawR));
  }

  function dedupeForStats(events, bars, options) {
    const map = new Map();
    for (const event of events) {
      const key = [event.time, event.side, event.methodGroup].join('|');
      const score = qualityScore(event, bars, options);
      const prior = map.get(key);
      if (!prior || score > prior.quality) map.set(key, { event, quality: score });
    }
    return Array.from(map.values()).map(x => x.event);
  }

  function methodPerformance(events, bars, method, options) {
    const lastIndex = bars.length - 1;
    const horizon = options.outcomeHorizon;
    const minIndex = Math.max(0, lastIndex - options.performanceLookback - horizon);
    const eligible = dedupeForStats(events, bars, options).filter(event =>
      event.methodGroup === method &&
      event.barIndex >= minIndex &&
      event.barIndex + horizon < lastIndex
    );
    const halfLife = Math.max(20, options.performanceLookback / 2);
    let totalWeight = 0;
    let weightedWins = 0;
    let weightedR = 0;
    for (const event of eligible) {
      const outcome = simulatedOutcomeR(event, bars, horizon, options);
      if (outcome == null) continue;
      const age = lastIndex - event.barIndex;
      const weight = Math.pow(0.5, age / halfLife);
      totalWeight += weight;
      if (outcome > 0) weightedWins += weight;
      weightedR += outcome * weight;
    }
    const count = eligible.length;
    const winRate = totalWeight ? weightedWins / totalWeight : null;
    const averageR = totalWeight ? weightedR / totalWeight : null;
    const rawScore = totalWeight
      ? (winRate * 50 + ((Math.max(-1, Math.min(1, averageR)) + 1) / 2) * 50)
      : 50;
    // Shrink tiny samples toward neutral to avoid overreacting to a few trades.
    const reliability = Math.min(1, count / options.minimumSamples);
    const score = 50 + (rawScore - 50) * reliability;
    return {
      samples: count,
      winRate: winRate == null ? null : Math.round(winRate * 1000) / 10,
      averageR: averageR == null ? null : Math.round(averageR * 1000) / 1000,
      reliability: Math.round(reliability * 100) / 100,
      score: Math.round(score * 10) / 10
    };
  }

  function analyseLiquiditySweep(inputBars, context, userOptions) {
    const opts = Object.assign({
      pivotLeft: 3,
      pivotRight: 3,
      lookback: 20,
      methods: ['pivot', 'lookback'],
      minWickTicks: 0,
      tickSize: 0,
      closedBarsOnly: true,
      atrPeriod: 14,
      outcomeHorizon: 12,
      performanceLookback: 500,
      minimumSamples: 8,
      minConfidence: 60,
      consensusBonus: 6,
      consensusScoreTolerance: 18
    }, userOptions || {});
    opts.atrPeriod = Math.max(2, Math.floor(Number(opts.atrPeriod) || 14));
    opts.outcomeHorizon = Math.max(2, Math.floor(Number(opts.outcomeHorizon) || 12));
    opts.performanceLookback = Math.max(30, Math.floor(Number(opts.performanceLookback) || 500));
    opts.minimumSamples = Math.max(1, Math.floor(Number(opts.minimumSamples) || 8));
    const minConfidence = Number(opts.minConfidence);
    opts.minConfidence = Number.isFinite(minConfidence) ? Math.max(0, Math.min(100, minConfidence)) : 60;

    const bars = prepareBars(inputBars, opts.closedBarsOnly);
    const symbol = String(context && context.symbol || 'UNKNOWN');
    const timeframe = String(context && context.timeframe || 'UNKNOWN');
    const identity = symbol + '|' + timeframe;
    if (bars.length < Math.max(opts.lookback, opts.pivotLeft + opts.pivotRight + opts.outcomeHorizon + 5)) {
      return {
        symbol, timeframe, identity, selected: null, confidence: 0,
        reason: 'Not enough confirmed candle history to evaluate both sweep methods.',
        methodPerformance: null, candidates: [], events: []
      };
    }

    const events = detectOnBars(bars, opts);
    const pivotStats = methodPerformance(events, bars, 'pivot', opts);
    const lookbackStats = methodPerformance(events, bars, 'lookback', opts);
    const methodPerformanceByName = { pivot: pivotStats, lookback: lookbackStats };
    const latestTime = bars[bars.length - 1].time;
    const currentEvents = dedupeForStats(events.filter(e => e.time === latestTime), bars, opts);

    if (!currentEvents.length) {
      return {
        symbol, timeframe, identity, selected: null, confidence: 0,
        reason: 'No confirmed liquidity sweep on the latest closed candle.',
        methodPerformance: methodPerformanceByName, candidates: [], events
      };
    }

    const candidates = currentEvents.map(event => {
      const quality = qualityScore(event, bars, opts);
      const historyScore = methodPerformanceByName[event.methodGroup].score;
      const score = quality * 0.60 + historyScore * 0.40;
      return {
        side: event.side,
        method: event.methodGroup,
        detection: event.method,
        level: event.level,
        time: event.time,
        barIndex: event.barIndex,
        pivotTime: event.pivotTime,
        quality: Math.round(quality * 10) / 10,
        historicalScore: historyScore,
        confidence: Math.round(score * 10) / 10,
        combined: false
      };
    });

    const sides = new Set(candidates.map(candidate => candidate.side));
    if (sides.size > 1) {
      return {
        symbol, timeframe, identity, selected: null, confidence: 0,
        reason: 'Conflicting bullish and bearish sweep confirmations occurred on the same candle.',
        methodPerformance: methodPerformanceByName, candidates, events
      };
    }

    const ranked = candidates.slice().sort((a, b) => b.confidence - a.confidence);
    const pivot = ranked.find(candidate => candidate.method === 'pivot');
    const lookback = ranked.find(candidate => candidate.method === 'lookback');
    let selected = ranked[0];

    if (pivot && lookback &&
        pivot.confidence >= opts.minConfidence &&
        lookback.confidence >= opts.minConfidence &&
        Math.abs(pivot.confidence - lookback.confidence) <= opts.consensusScoreTolerance) {
      selected = {
        ...((pivot.confidence >= lookback.confidence) ? pivot : lookback),
        method: 'combined',
        detection: 'pivot+lookback-confirmation',
        confidence: Math.min(100, Math.max(pivot.confidence, lookback.confidence) + opts.consensusBonus),
        supportingMethods: ['pivot', 'lookback'],
        combined: true
      };
    } else if (selected) {
      selected.supportingMethods = [selected.method];
    }

    if (!selected || selected.confidence < opts.minConfidence) {
      return {
        symbol, timeframe, identity, selected: null, confidence: selected ? selected.confidence : 0,
        reason: 'A sweep was detected, but its adaptive confirmation score is below the required confidence floor.',
        methodPerformance: methodPerformanceByName, candidates, events
      };
    }

    const stats = selected.method === 'combined'
      ? { pivot: pivotStats, lookback: lookbackStats }
      : methodPerformanceByName[selected.method];
    return {
      symbol, timeframe, identity,
      selected: {
        ...selected,
        stopReference: selected.side === 'LONG' ? bars[bars.length - 1].low : bars[bars.length - 1].high,
        candleClose: bars[bars.length - 1].close
      },
      confidence: selected.confidence,
      reason: selected.method === 'combined'
        ? 'Both methods confirmed the same direction and their adaptive scores are closely aligned.'
        : 'Selected ' + selected.method + ' because it has the strongest confirmation score for this symbol and timeframe.',
      selectedMethodStats: stats,
      methodPerformance: methodPerformanceByName,
      candidates,
      events
    };
  }

  function detectLiquiditySweeps(inputBars, userOptions) {
    const opts = Object.assign({
      pivotLeft: 3,
      pivotRight: 3,
      lookback: 20,
      methods: ['pivot', 'lookback'],
      minWickTicks: 0,
      tickSize: 0,
      closedBarsOnly: true
    }, userOptions || {});
    const bars = prepareBars(inputBars, opts.closedBarsOnly);
    return detectOnBars(bars, opts);
  }

  root.TWBDetectors = root.TWBDetectors || {};
  root.TWBDetectors.liquiditySweep = Object.freeze({
    detect: detectLiquiditySweeps,
    analyze: analyseLiquiditySweep,
    isPivotHigh,
    isPivotLow
  });
})(typeof window !== 'undefined' ? window : globalThis);
