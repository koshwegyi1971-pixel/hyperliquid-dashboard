/**
 * 1H Smart Money Concepts helpers for SOL desk.
 * Implements structure rules reflected in the official sample report;
 * swing/BOS/FVG detection is algorithmic approximation of the bot’s narrative SMC.
 */

import type { Bar } from './indicators'
import { atr } from './indicators'
import type { Direction } from '../data/types'

export interface SwingPoint {
  index: number
  time: number
  price: number
  kind: 'high' | 'low'
}

export interface FvgZone {
  index: number
  time: number
  top: number
  bottom: number
  kind: 'bullish' | 'bearish'
  mitigated: boolean
}

export interface SmcSnapshot {
  direction: Direction
  swings: SwingPoint[]
  lastSwingHigh: SwingPoint | null
  lastSwingLow: SwingPoint | null
  invalidationExtreme: number
  takeProfitSwing: number
  dealingRange: { low: number; high: number; mid: number; position: number }
  location: 'discount' | 'premium' | 'equilibrium'
  unusedBearishFvg: FvgZone | null
  unusedBullishFvg: FvgZone | null
  lastBearishBos: { level: number; time: number; label: string } | null
  lastBullishBos: { level: number; time: number; label: string } | null
  chochAgainstBias: boolean
  displacement: {
    index: number
    time: number
    direction: Direction
    range: number
    body: number
  } | null
  consolidation: { low: number; high: number; mid: number; position: number } | null
  structureSummary: string
}

/** Confirmed 3-bar swings: pivot at i requires closed bars i-1, i, i+1. */
export function findSwings(bars: Bar[]): SwingPoint[] {
  const swings: SwingPoint[] = []
  for (let i = 1; i < bars.length - 1; i++) {
    const isHigh =
      bars[i].h > bars[i - 1].h &&
      bars[i].h > bars[i + 1].h &&
      bars[i].h >= bars[i - 1].h &&
      bars[i].h >= bars[i + 1].h
    const isLow =
      bars[i].l < bars[i - 1].l &&
      bars[i].l < bars[i + 1].l &&
      bars[i].l <= bars[i - 1].l &&
      bars[i].l <= bars[i + 1].l
    if (isHigh) {
      swings.push({ index: i, time: bars[i].t, price: bars[i].h, kind: 'high' })
    }
    if (isLow) {
      swings.push({ index: i, time: bars[i].t, price: bars[i].l, kind: 'low' })
    }
  }
  return swings
}

export function findFvgs(bars: Bar[]): FvgZone[] {
  const zones: FvgZone[] = []
  for (let i = 2; i < bars.length; i++) {
    // Bearish FVG: candle i low of gap is high[i] < low[i-2]
    if (bars[i].h < bars[i - 2].l) {
      zones.push({
        index: i,
        time: bars[i].t,
        top: bars[i - 2].l,
        bottom: bars[i].h,
        kind: 'bearish',
        mitigated: false,
      })
    }
    // Bullish FVG: high[i] of prior vs low of third
    if (bars[i].l > bars[i - 2].h) {
      zones.push({
        index: i,
        time: bars[i].t,
        top: bars[i].l,
        bottom: bars[i - 2].h,
        kind: 'bullish',
        mitigated: false,
      })
    }
  }
  // Mark mitigation using later closes/wicks through the zone
  for (const z of zones) {
    for (let j = z.index + 1; j < bars.length; j++) {
      if (z.kind === 'bearish' && bars[j].h >= z.bottom && bars[j].l <= z.top) {
        // touched into the gap
        if (bars[j].h >= z.top || bars[j].c >= z.bottom) {
          z.mitigated = bars[j].h >= z.bottom
        }
        if (bars[j].h >= z.top) {
          z.mitigated = true
          break
        }
      }
      if (z.kind === 'bullish' && bars[j].l <= z.top && bars[j].h >= z.bottom) {
        if (bars[j].l <= z.bottom) {
          z.mitigated = true
          break
        }
      }
    }
  }
  return zones
}

function fmtPx(n: number): string {
  return n.toFixed(3).replace(/\.?0+$/, (m) => (m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m))
}

function mmtLabel(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Rangoon',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms))
}

function detectDisplacement(bars: Bar[], lookback = 48): SmcSnapshot['displacement'] {
  const atrSeries = atr(bars, 14)
  const start = Math.max(1, bars.length - lookback)
  let best: SmcSnapshot['displacement'] = null
  for (let i = start; i < bars.length; i++) {
    const a = atrSeries[i]
    if (a == null || a <= 0) continue
    const range = bars[i].h - bars[i].l
    const body = Math.abs(bars[i].c - bars[i].o)
    // Displacement: range >> ATR and body substantial
    if (range < a * 2.2 || body < a * 0.9) continue
    const direction: Direction = bars[i].c < bars[i].o ? 'Short' : 'Long'
    if (!best || range > best.range) {
      best = { index: i, time: bars[i].t, direction, range, body }
    }
  }
  return best
}

/**
 * Walk closed bars to infer last in-force bias from close-confirmed BOS/CHoCH.
 */
export function analyzeSmc(bars: Bar[]): SmcSnapshot {
  const swings = findSwings(bars)
  const fvgs = findFvgs(bars)
  const i = bars.length - 1
  const close = bars[i].c

  // Track structure by scanning BOS events
  let bias: Direction = 'Short'
  let lastBearishBos: SmcSnapshot['lastBearishBos'] = null
  let lastBullishBos: SmcSnapshot['lastBullishBos'] = null

  for (const s of swings) {
    // Evaluate BOS using closes after the swing confirmation bar (s.index+1)
    for (let j = s.index + 2; j <= i; j++) {
      if (s.kind === 'low' && bars[j].c < s.price) {
        lastBearishBos = {
          level: s.price,
          time: bars[j].t,
          label: `bearish BOS through ${fmtPx(s.price)} (${mmtLabel(s.time)})`,
        }
        bias = 'Short'
      }
      if (s.kind === 'high' && bars[j].c > s.price) {
        lastBullishBos = {
          level: s.price,
          time: bars[j].t,
          label: `bullish BOS through ${fmtPx(s.price)} (${mmtLabel(s.time)})`,
        }
        bias = 'Long'
      }
    }
  }

  // Refine: use chronological last BOS between bullish/bearish
  if (lastBearishBos && lastBullishBos) {
    bias = lastBearishBos.time >= lastBullishBos.time ? 'Short' : 'Long'
  } else if (lastBearishBos) bias = 'Short'
  else if (lastBullishBos) bias = 'Long'
  else {
    // Fallback: EMA-free — compare close to mid of recent range
    const window = bars.slice(-120)
    const hi = Math.max(...window.map((b) => b.h))
    const lo = Math.min(...window.map((b) => b.l))
    bias = close < (hi + lo) / 2 ? 'Short' : 'Long'
  }

  const swingHighs = swings.filter((s) => s.kind === 'high')
  const swingLows = swings.filter((s) => s.kind === 'low')
  const lastSwingHigh = swingHighs.length ? swingHighs[swingHighs.length - 1] : null
  const lastSwingLow = swingLows.length ? swingLows[swingLows.length - 1] : null

  // Recent liquidity sweep anchor: lowest print in the last ~72 closed bars
  const sweepWindow = 72
  const sweepFrom = Math.max(0, bars.length - sweepWindow)
  let sweepIndex = sweepFrom
  let sweepLow = bars[sweepFrom].l
  for (let j = sweepFrom; j < bars.length; j++) {
    if (bars[j].l <= sweepLow) {
      sweepLow = bars[j].l
      sweepIndex = j
    }
  }

  // Dealing-range high: best swing high in the ~120 bars leading into the sweep
  const preSweepHighs = swingHighs.filter(
    (s) => s.index >= sweepIndex - 120 && s.index <= sweepIndex,
  )
  const dealHigh = preSweepHighs.length
    ? Math.max(...preSweepHighs.map((s) => s.price))
    : Math.max(...bars.slice(Math.max(0, sweepIndex - 120), sweepIndex + 1).map((b) => b.h))
  const dealLow = sweepLow
  const mid = (dealLow + dealHigh) / 2
  const position = dealHigh === dealLow ? 0.5 : (close - dealLow) / (dealHigh - dealLow)
  const location: SmcSnapshot['location'] =
    position < 0.45 ? 'discount' : position > 0.55 ? 'premium' : 'equilibrium'

  // Invalidation / TP by bias
  let invalidationExtreme: number
  let takeProfitSwing: number
  if (bias === 'Short') {
    // Post-sweep invalidation: highest official 1H print since the sweep low,
    // including the sweep bar itself (may not yet be a confirmed 3-bar swing).
    let postSweepHigh = bars[sweepIndex].h
    for (let j = sweepIndex; j <= i; j++) {
      postSweepHigh = Math.max(postSweepHigh, bars[j].h)
    }
    invalidationExtreme = postSweepHigh
    takeProfitSwing = dealLow
  } else {
    // Mirror: highest print in recent window as sweep high, invalidation = post-sweep low
    const rallyWindow = 72
    const rallyFrom = Math.max(0, bars.length - rallyWindow)
    let rallyIndex = rallyFrom
    let rallyHigh = bars[rallyFrom].h
    for (let j = rallyFrom; j < bars.length; j++) {
      if (bars[j].h >= rallyHigh) {
        rallyHigh = bars[j].h
        rallyIndex = j
      }
    }
    let postRallyLow = bars[rallyIndex].l
    for (let j = rallyIndex; j <= i; j++) {
      postRallyLow = Math.min(postRallyLow, bars[j].l)
    }
    invalidationExtreme = postRallyLow
    const postHighs = swingHighs.filter((s) => s.index >= rallyIndex)
    takeProfitSwing = postHighs.length
      ? Math.max(...postHighs.map((s) => s.price))
      : rallyHigh
  }

  const unusedBearish = [...fvgs]
    .reverse()
    .find((z) => z.kind === 'bearish' && !z.mitigated && z.bottom > close * 0.85)
  const unusedBullish = [...fvgs]
    .reverse()
    .find((z) => z.kind === 'bullish' && !z.mitigated && z.top < close * 1.15)

  const displacement = detectDisplacement(bars)

  // Local consolidation: last N bars range if tight vs ATR
  const a = atr(bars, 14)[i]
  let consolidation: SmcSnapshot['consolidation'] = null
  if (a != null) {
    const n = Math.min(8, bars.length)
    const slice = bars.slice(-n)
    const hi = Math.max(...slice.map((b) => b.h))
    const lo = Math.min(...slice.map((b) => b.l))
    if (hi - lo < a * 3.5) {
      const cMid = (hi + lo) / 2
      consolidation = {
        low: lo,
        high: hi,
        mid: cMid,
        position: hi === lo ? 0.5 : (close - lo) / (hi - lo),
      }
    }
  }

  const chochAgainstBias =
    bias === 'Short'
      ? Boolean(lastSwingHigh && bars[i].c > lastSwingHigh.price)
      : Boolean(lastSwingLow && bars[i].c < lastSwingLow.price)

  const parts: string[] = []
  parts.push(`1H structure bias ${bias}.`)
  if (lastBearishBos) parts.push(`Last in-force ${lastBearishBos.label}.`)
  if (lastBullishBos) parts.push(`Last bullish event: ${lastBullishBos.label}.`)
  if (displacement) {
    parts.push(
      `Recent ${displacement.direction.toLowerCase()} displacement at ${mmtLabel(displacement.time)} (range ${displacement.range.toFixed(3)}, body ${displacement.body.toFixed(3)}).`,
    )
  }
  if (bias === 'Short' && lastSwingHigh) {
    parts.push(
      chochAgainstBias
        ? `Bullish CHoCH risk: close through swing high ${fmtPx(lastSwingHigh.price)}.`
        : `No bullish 1H CHoCH — swing high ${fmtPx(invalidationExtreme)} not closed through (high ${fmtPx(bars[i].h)} / close ${fmtPx(close)}).`,
    )
  }
  if (consolidation) {
    parts.push(
      `Local consolidation ${fmtPx(consolidation.low)}–${fmtPx(consolidation.high)} (position ${consolidation.position.toFixed(3)}).`,
    )
  }
  parts.push(
    `Macro location ${location}: close ${fmtPx(close)} at position ${position.toFixed(3)} of ${fmtPx(dealLow)}–${fmtPx(dealHigh)}.`,
  )

  return {
    direction: bias,
    swings,
    lastSwingHigh,
    lastSwingLow: lastSwingLow,
    invalidationExtreme,
    takeProfitSwing,
    dealingRange: { low: dealLow, high: dealHigh, mid, position },
    location,
    unusedBearishFvg: unusedBearish ?? null,
    unusedBullishFvg: unusedBullish ?? null,
    lastBearishBos,
    lastBullishBos,
    chochAgainstBias,
    displacement,
    consolidation,
    structureSummary: parts.join(' '),
  }
}

export interface EntryModelResult {
  tradeSetup: 'WAIT' | 'READY'
  reason: string
  entryMode: 'momentum' | 'breakout-retest' | 'retracement' | 'closed-structure' | 'none'
  forbidRetracementShort: boolean
}

export function classifyEntryModel(
  bars: Bar[],
  smc: SmcSnapshot,
  volVsSma20: number,
): EntryModelResult {
  const i = bars.length - 1
  const bar = bars[i]
  const body = Math.abs(bar.c - bar.o)
  const range = bar.h - bar.l
  const isDoji = range > 0 && body / range < 0.25
  const bearishClose = bar.c < bar.o
  const bullishClose = bar.c > bar.o

  const forbidRetracementShort =
    smc.direction === 'Short' && smc.location === 'discount'

  // Momentum: current or very recent displacement aligned with bias
  const momentumNow =
    smc.displacement &&
    smc.displacement.direction === smc.direction &&
    i - smc.displacement.index <= 1 &&
    range > 0 &&
    body / range > 0.55 &&
    volVsSma20 >= 0.8

  if (momentumNow && smc.direction === 'Short' && bearishClose) {
    return {
      tradeSetup: 'READY',
      entryMode: 'momentum',
      forbidRetracementShort,
      reason:
        'Momentum Entry — closed 1H bearish displacement aligned with short bias and volume expansion',
    }
  }
  if (momentumNow && smc.direction === 'Long' && bullishClose) {
    return {
      tradeSetup: 'READY',
      entryMode: 'momentum',
      forbidRetracementShort,
      reason:
        'Momentum Entry — closed 1H bullish displacement aligned with long bias and volume expansion',
    }
  }

  // Breakout retest: close retests last BOS level or unused FVG edge from the correct side
  if (smc.direction === 'Short' && smc.lastBearishBos) {
    const lvl = smc.lastBearishBos.level
    const retest =
      bar.h >= lvl * 0.998 &&
      bar.c < lvl &&
      bearishClose &&
      !forbidRetracementShort
    if (retest) {
      return {
        tradeSetup: 'READY',
        entryMode: 'breakout-retest',
        forbidRetracementShort,
        reason: `Breakout Retest Entry — rejection of bearish BOS level ${fmtPx(lvl)}`,
      }
    }
  }

  // Retracement into unused FVG
  if (smc.direction === 'Short' && smc.unusedBearishFvg) {
    const z = smc.unusedBearishFvg
    const inZone = bar.h >= z.bottom && bar.l <= z.top
    if (inZone) {
      if (forbidRetracementShort) {
        return {
          tradeSetup: 'WAIT',
          entryMode: 'retracement',
          forbidRetracementShort: true,
          reason: `Retracement Short in 1H discount is forbidden — unused bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)} is not official Entry`,
        }
      }
      if (bearishClose) {
        return {
          tradeSetup: 'READY',
          entryMode: 'retracement',
          forbidRetracementShort,
          reason: `Retracement Entry — closed rejection inside unused bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)} in premium/equilibrium`,
        }
      }
    }
  }

  // Default: closed-structure level only
  const reasons: string[] = []
  reasons.push(
    `1H bias remains ${smc.direction.toLowerCase()}${smc.lastBearishBos ? ` after ${smc.lastBearishBos.label}` : ''}`,
  )
  if (forbidRetracementShort) {
    reasons.push(
      `official close ${fmtPx(bar.c)} is 1H discount of ${fmtPx(smc.dealingRange.low)}–${fmtPx(smc.dealingRange.high)}, so this is not Retracement Entry`,
    )
  }
  if (smc.unusedBearishFvg && smc.direction === 'Short') {
    const z = smc.unusedBearishFvg
    reasons.push(
      `this is not a retest of ${smc.lastBearishBos ? fmtPx(smc.lastBearishBos.level) : 'prior BOS'} or the fresh bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)}, so this is not Breakout Retest Entry`,
    )
  }
  if (isDoji || volVsSma20 < 0.5) {
    reasons.push(
      `this bar is a ${volVsSma20 < 0.5 ? 'low-volume ' : ''}${isDoji ? 'doji' : 'bar'}${bullishClose && smc.direction === 'Short' ? ' with a bullish close' : ''}${smc.consolidation ? ` inside ${fmtPx(smc.consolidation.low)}–${fmtPx(smc.consolidation.high)}` : ''}, not displacement, so this is not Momentum Entry`,
    )
  }

  return {
    tradeSetup: 'WAIT',
    entryMode: 'closed-structure',
    forbidRetracementShort,
    reason: reasons.join('; '),
  }
}
