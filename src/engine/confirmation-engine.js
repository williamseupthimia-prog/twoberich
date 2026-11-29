/* TWOBERICH confirmation engine
 * Combines the existing 25-strategy analysis with the adaptive sweep, confirmed
 * BOS/MSS and active FVG detectors. This is a deterministic rules-based system,
 * not a trained ML model. Signals use completed candles and frozen price levels.
 */
(function (root) {
  'use strict';

  const TIMEFRAMES = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400 };

  function normaliseBars(input) {
    const sorted = Array.isArray(input) ? input.filter(bar =>
      bar && Number.isFinite(Number(bar.time)) &&
      [bar.open, bar.high, bar.low, bar.close].every(value => Number.isFinite(Number(value))) &&
      Number(bar.high) >= Math.max(Number(bar.open), Number(bar.close)) &&
      Number(bar.low) <= Math.min(Number(bar.open), Number(bar.close))
    ).map(bar => ({
      time: Number(bar.time), open: Number(bar.open), high: Number(bar.high),
      low: Number(bar.low), close: Number(bar.close)
    })).sort((a, b) => a.time - b.time) : [];

    const unique = [];
    for (const bar of sorted) {
      if (unique.length && unique[unique.length - 1].time === bar.time) unique[unique.length - 1] = bar;
      else unique.push(bar);
    }
    return unique;
  }

  function atr(bars, period) {
    if (bars.length < period + 1) return 0;
    const values = [];
    for (let i = 1; i < bars.length; i++) {
      const bar = bars[i], prev = bars[i - 1];
      values.push(Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prev.close),
        Math.abs(bar.low - prev.close)
      ));
    }
    const slice = values.slice(-period);
    return slice.reduce((sum, value) => sum + value, 0) / slice.length;
  }

  function relevantFvg(gaps, side, price, volatility, lastIndex, maxAge) {
    return (gaps || []).filter(gap => {
      if (gap.side !== side) return false;
      if (!['OPEN', 'TOUCHED', 'PARTIALLY_MITIGATED'].includes(gap.status)) return false;
      if (lastIndex - gap.creationIndex > maxAge) return false;
      if (side === 'LONG') return price >= gap.bottom && price - gap.top <= volatility * 1.5;
      return price <= gap.top && gap.bottom - price <= volatility * 1.5;
    }).sort((a, b) => Math.abs((a.midpoint || 0) - price) - Math.abs((b.midpoint || 0) - price));
  }

  function evaluate(inputBars, context, userOptions) {
    const opts = Object.assign({
      minBaseScore: 76,
      minFinalScore: 82,
      minInstitutionalConfirmations: 2,
      maxFvgAgeBars: 20,
      liquidityMinConfidence: 60,
      liquidityPerformanceLookback: 300,
      liquidityMinimumSamples: 6,
      sweepPivotLeft: 3,
      sweepPivotRight: 3,
      sweepLookback: 20,
      structurePivotLeft: 3,
      structurePivotRight: 3,
      atrPeriod: 14,
      expiryBars: 12
    }, userOptions || {});

    const bars = normaliseBars(inputBars);
    const symbol = String(context && context.symbol || 'UNKNOWN');
    const timeframe = String(context && context.timeframe || 'UNKNOWN');
    const interval = TIMEFRAMES[timeframe] || Number(context && context.period) || 60;
    const identity = symbol + '|' + timeframe;
    if (bars.length < 100) {
      return { state: 'WARMING', symbol, timeframe, identity, reason: 'At least 100 completed candles are required for full confirmation.', entry: null };
    }

    const engine = root.TWOBERICH_ENGINE;
    const detectors = root.TWBDetectors || {};
    if (!engine || typeof engine.evaluate !== 'function' ||
        !detectors.liquiditySweep || !detectors.marketStructure || !detectors.fairValueGap) {
      return { state: 'UNAVAILABLE', symbol, timeframe, identity, reason: 'One or more required analysis modules have not loaded.', entry: null };
    }

    // All inputs are already closed candles, therefore detector options disable their own final-bar removal.
    const base = engine.evaluate(bars, { symbol, timeframe, profile: 'Adaptive confluence' });
    const last = bars[bars.length - 1];
    const volatility = atr(bars, opts.atrPeriod);
    if (!volatility || !Number.isFinite(last.close)) {
      return { state: 'WARMING', symbol, timeframe, identity, reason: 'Waiting for valid volatility and price data.', entry: null };
    }

    const liquidity = detectors.liquiditySweep.analyze(bars, { symbol, timeframe }, {
      closedBarsOnly: false,
      pivotLeft: opts.sweepPivotLeft,
      pivotRight: opts.sweepPivotRight,
      lookback: opts.sweepLookback,
      minConfidence: opts.liquidityMinConfidence,
      performanceLookback: opts.liquidityPerformanceLookback,
      minimumSamples: opts.liquidityMinimumSamples,
      outcomeHorizon: 10,
      atrPeriod: opts.atrPeriod
    });

    const structure = detectors.marketStructure.analyze(bars, { symbol, timeframe }, {
      closedBarsOnly: false,
      pivotLeft: opts.structurePivotLeft,
      pivotRight: opts.structurePivotRight,
      atrPeriod: opts.atrPeriod,
      minBreakDistanceATR: 0
    });

    const fvgAnalysis = detectors.fairValueGap.analyze(bars, { symbol, timeframe }, {
      closedBarsOnly: false,
      atrPeriod: opts.atrPeriod,
      minGapATR: 0.05,
      maxAgeBars: 300,
      maxGaps: 150
    });

    if (base.state !== 'QUALIFIED' || !['BUY', 'SELL'].includes(base.side)) {
      return {
        state: 'NO_TRADE',
        symbol, timeframe, identity,
        reason: base.message || 'The core strategy engine did not qualify this closed candle.',
        baseScore: Number(base.score) || 0,
        base,
        institutionalConfirmations: [],
        liquidity, structure, fvg: fvgAnalysis
      };
    }

    const side = base.side === 'BUY' ? 'LONG' : 'SHORT';
    const currentIndex = bars.length - 1;
    const sweep = liquidity.selected &&
      liquidity.selected.time === last.time &&
      liquidity.selected.side === side &&
      liquidity.selected.confidence >= opts.liquidityMinConfidence
      ? liquidity.selected : null;

    const structureEvent = structure.latest &&
      structure.latest.barIndex === currentIndex &&
      structure.latest.side === (side === 'LONG' ? 'LONG' : 'SHORT') &&
      ['BOS', 'MSS'].includes(structure.latest.classification)
      ? structure.latest : null;

    const matchingFvgs = relevantFvg(fvgAnalysis.active, side, last.close, volatility, currentIndex, opts.maxFvgAgeBars);
    const fvg = matchingFvgs[0] || null;

    const confirmations = [];
    if (sweep) confirmations.push({
      module: 'ADAPTIVE_LIQUIDITY_SWEEP',
      side,
      confidence: sweep.confidence,
      method: sweep.method,
      level: sweep.level,
      reason: 'The adaptive sweep selector confirmed this direction on the latest completed candle.'
    });
    if (structureEvent) confirmations.push({
      module: 'BOS_MSS',
      side,
      confidence: structureEvent.strength,
      method: structureEvent.classification,
      level: structureEvent.breakLevel,
      reason: structureEvent.reason
    });
    if (fvg) confirmations.push({
      module: 'FAIR_VALUE_GAP',
      side,
      confidence: Math.min(100, 65 + (fvg.widthATR || 0) * 12),
      method: fvg.status,
      level: fvg.midpoint,
      reason: 'A recent, active ' + fvg.direction.toLowerCase() + ' fair-value gap supports the same direction.'
    });

    const institutionalCount = confirmations.length;
    const finalScore = Math.min(100, Math.round(
      (Number(base.score) || 0) * 0.70 +
      (institutionalCount / 3) * 30
    ));

    if (institutionalCount < opts.minInstitutionalConfirmations || finalScore < opts.minFinalScore) {
      return {
        state: 'WAIT_CONFIRMATION',
        symbol, timeframe, identity,
        side,
        baseScore: Number(base.score) || 0,
        score: finalScore,
        institutionalConfirmations: confirmations,
        requiredConfirmations: opts.minInstitutionalConfirmations,
        reason: 'Core confluence is present, but additional institutional confirmations or the final score are below the required threshold. No fixed entry plan has been issued.',
        base, liquidity, structure, fvg: fvgAnalysis
      };
    }

    // The entry is frozen at this fully confirmed candle close. Later quotes never reprice it.
    const entry = last.close;
    const sl = Number(base.sl), tp1 = Number(base.tp1), tp2 = Number(base.tp2);
    const levelsValid = side === 'LONG'
      ? Number.isFinite(sl) && Number.isFinite(tp1) && Number.isFinite(tp2) && sl < entry && tp1 > entry && tp2 > tp1
      : Number.isFinite(sl) && Number.isFinite(tp1) && Number.isFinite(tp2) && sl > entry && tp1 < entry && tp2 < tp1;

    if (!levelsValid) {
      return {
        state: 'REJECTED',
        symbol, timeframe, identity, side, score: finalScore,
        institutionalConfirmations: confirmations,
        reason: 'The proposed stop and target levels failed directional validation. No trade plan was issued.',
        base, liquidity, structure, fvg: fvgAnalysis
      };
    }

    const expiresAt = last.time + interval * opts.expiryBars;
    const signalId = [symbol, timeframe, last.time, side].join('|');
    return {
      state: 'QUALIFIED',
      symbol, timeframe, identity, signalId, side: side === 'LONG' ? 'BUY' : 'SELL',
      direction: side,
      score: finalScore,
      baseScore: Number(base.score) || 0,
      institutionalConfirmations: confirmations,
      confirmationCount: institutionalCount,
      requiredConfirmations: opts.minInstitutionalConfirmations,
      entry,
      sl, tp1, tp2,
      risk: Math.abs(entry - sl),
      rewardRisk: Math.abs(tp2 - entry) / Math.abs(entry - sl),
      entryMode: 'FIXED_CONFIRMATION_CLOSE',
      confirmedAt: last.time,
      barTime: last.time,
      expiresAt,
      expiryBars: opts.expiryBars,
      invalidation: side === 'LONG' ? 'A completed candle reaches the stop-loss level.' : 'A completed candle reaches the stop-loss level.',
      levelsFrozen: true,
      reason: 'Qualified by the 25-strategy core engine and ' + institutionalCount + ' aligned institutional confirmations. Entry and risk levels are frozen to the confirmation candle.',
      base,
      liquidity,
      structure,
      fvg: fvgAnalysis
    };
  }

  root.TWBConfirmationEngine = Object.freeze({
    evaluate,
    normaliseBars,
    timeframeSeconds: timeframe => TIMEFRAMES[String(timeframe || '').toUpperCase()] || 60
  });
})(typeof window !== 'undefined' ? window : globalThis);
