/**
 * Smart Money Concepts helpers for SOL desk (30M official Entry/SL/TP;
 * also reused on 15M confirm, optional 4H bias, and unit tests).
 * Swing/BOS/FVG detection is an algorithmic approximation of narrative SMC.
 */

import type { Bar } from './indicators'
import { atr, sma } from './indicators'
import type { Direction } from '../data/types'

/** Momentum body/range gate (strict). */
const MOMENTUM_BODY_RANGE = 0.55
/** Softened body/range for extreme high-range / high-vol dumps. */
const MOMENTUM_EXTREME_BODY_RANGE = 0.45
/** Range must be ≥ this × ATR(14) to use the softened Momentum body gate. */
const MOMENTUM_EXTREME_RANGE_ATR = 3
/** Volume must be ≥ this × SMA20 to use the softened Momentum body gate. */
const MOMENTUM_EXTREME_VOL = 2
/** Max age (closed 1H bars) for a bearish BOS to unlock Breakout Retest Short in discount. */
const FRESH_BOS_MAX_AGE_BARS = 8

/** Default displacement qualification: range ≥ this × ATR(14). */
const DISP_RANGE_ATR = 2.2
/** Soft displacement range floor for high body-ratio continuation dumps. */
const DISP_RANGE_ATR_SOFT = 1.5
/** Displacement body must be ≥ this × ATR(14). */
const DISP_BODY_ATR = 0.9
/** Soft displacement also needs body/range ≥ this (strong close through the bar). */
const DISP_SOFT_BODY_RANGE = 0.7
/** Soft displacement also needs vol ≥ this × SMA20. */
const DISP_SOFT_VOL = 1.0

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

export interface BosEvent {
  level: number
  time: number
  swingTime: number
  label: string
}

export interface SmcSnapshot {
  direction: Direction
  swings: SwingPoint[]
  lastSwingHigh: SwingPoint | null
  lastSwingLow: SwingPoint | null
  invalidationExtreme: number
  takeProfitSwing: number
  dealingRange: { low: number; high: number; mid: number; position: number }
  /** Secondary macro range when a lower significant swing high exists. */
  secondaryRange: { low: number; high: number; mid: number; position: number } | null
  location: 'discount' | 'premium' | 'equilibrium'
  unusedBearishFvg: FvgZone | null
  unusedBullishFvg: FvgZone | null
  lastBearishBos: BosEvent | null
  lastBullishBos: BosEvent | null
  /** Chronological recent bearish BOS levels (oldest → newest), capped. */
  recentBearishBos: BosEvent[]
  chochAgainstBias: boolean
  /** Wick through a level without close confirmation. */
  wickThroughCeiling: boolean
  displacement: {
    index: number
    time: number
    direction: Direction
    range: number
    body: number
  } | null
  consolidation: { low: number; high: number; mid: number; position: number } | null
  /** True when close sits mid-range inside a tight consolidation (do not chase). */
  midRangeChase: boolean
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

/**
 * Most recent qualifying displacement in the lookback (not max-range).
 * Preferring recency keeps Momentum age≤1 meaningful after mega-candles.
 *
 * Soft path (18:30-class continuation dumps): range ≥ 1.5×ATR with
 * body ≥ 0.9×ATR, body/range ≥ 0.7, and vol ≥ 1×SMA20 — documented
 * separately from the default ≥ 2.2×ATR gate.
 */
export function detectDisplacement(
  bars: Bar[],
  lookback = 48,
): SmcSnapshot['displacement'] {
  const atrSeries = atr(bars, 14)
  const volSma = sma(
    bars.map((b) => b.v),
    20,
  )
  const start = Math.max(1, bars.length - lookback)
  let best: SmcSnapshot['displacement'] = null
  for (let i = start; i < bars.length; i++) {
    const a = atrSeries[i]
    if (a == null || a <= 0) continue
    const range = bars[i].h - bars[i].l
    const body = Math.abs(bars[i].c - bars[i].o)
    const bodyRange = range > 0 ? body / range : 0
    const volRatio =
      volSma[i] != null && volSma[i]! > 0 ? bars[i].v / volSma[i]! : 0
    const strict = range >= a * DISP_RANGE_ATR && body >= a * DISP_BODY_ATR
    const soft =
      range >= a * DISP_RANGE_ATR_SOFT &&
      body >= a * DISP_BODY_ATR &&
      bodyRange >= DISP_SOFT_BODY_RANGE &&
      volRatio >= DISP_SOFT_VOL
    if (!strict && !soft) continue
    const direction: Direction = bars[i].c < bars[i].o ? 'Short' : 'Long'
    // Always take a later qualifying bar (most recent wins over larger stale range)
    best = { index: i, time: bars[i].t, direction, range, body }
  }
  return best
}

function barIndexForTime(bars: Bar[], time: number): number {
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].t === time) return i
  }
  return -1
}

/** Age in closed bars of a BOS confirmation time (0 = this bar). */
export function bosAgeBars(bars: Bar[], bos: BosEvent | null | undefined): number | null {
  if (!bos) return null
  const idx = barIndexForTime(bars, bos.time)
  if (idx < 0) return null
  return bars.length - 1 - idx
}

function momentumBodyGate(
  body: number,
  range: number,
  atr14: number | null,
  volVsSma20: number,
): boolean {
  if (range <= 0) return false
  const bodyRange = body / range
  if (bodyRange > MOMENTUM_BODY_RANGE) return true
  // Extreme dump soften: high-range + high-vol → allow body≥ATR or body/range≥0.45
  if (
    atr14 != null &&
    atr14 > 0 &&
    range >= atr14 * MOMENTUM_EXTREME_RANGE_ATR &&
    volVsSma20 >= MOMENTUM_EXTREME_VOL &&
    (bodyRange >= MOMENTUM_EXTREME_BODY_RANGE || body >= atr14)
  ) {
    return true
  }
  return false
}

/**
 * Walk closed bars to infer last in-force bias from close-confirmed BOS/CHoCH.
 * Wick-through alone is never close confirmation.
 * @param tfLabel Label for structure prose (e.g. "30M", "1H", "4H", "15M").
 */
export function analyzeSmc(bars: Bar[], tfLabel = '1H'): SmcSnapshot {
  const swings = findSwings(bars)
  const fvgs = findFvgs(bars)
  const i = bars.length - 1
  const close = bars[i].c
  const bar = bars[i]

  // Chronological BOS events: first close through each swing after confirmation
  const bearishBosEvents: BosEvent[] = []
  const bullishBosEvents: BosEvent[] = []
  const brokenLow = new Set<number>()
  const brokenHigh = new Set<number>()

  for (let j = 2; j <= i; j++) {
    for (const s of swings) {
      if (s.index + 1 >= j) continue
      if (s.kind === 'low' && !brokenLow.has(s.index) && bars[j].c < s.price) {
        brokenLow.add(s.index)
        bearishBosEvents.push({
          level: s.price,
          time: bars[j].t,
          swingTime: s.time,
          label: `bearish BOS through ${fmtPx(s.price)} (${mmtLabel(s.time)})`,
        })
      }
      if (s.kind === 'high' && !brokenHigh.has(s.index) && bars[j].c > s.price) {
        brokenHigh.add(s.index)
        bullishBosEvents.push({
          level: s.price,
          time: bars[j].t,
          swingTime: s.time,
          label: `bullish BOS through ${fmtPx(s.price)} (${mmtLabel(s.time)})`,
        })
      }
    }
  }

  const lastBearishBos = bearishBosEvents.length
    ? bearishBosEvents[bearishBosEvents.length - 1]
    : null
  const lastBullishBos = bullishBosEvents.length
    ? bullishBosEvents[bullishBosEvents.length - 1]
    : null
  // Keep last few distinct meaningful BOS for Trade Setup prose
  const recentBearishBos = bearishBosEvents.slice(-4)

  let bias: Direction
  if (lastBearishBos && lastBullishBos) {
    bias = lastBearishBos.time >= lastBullishBos.time ? 'Short' : 'Long'
  } else if (lastBearishBos) bias = 'Short'
  else if (lastBullishBos) bias = 'Long'
  else {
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

  // Dealing-range high: prefer significant pre-sweep swing highs (not single wick spikes).
  // Prefer the top two swing highs so discount notes can cite a secondary range.
  const preSweepHighs = swingHighs
    .filter((s) => s.index >= sweepIndex - 160 && s.index <= sweepIndex)
    .sort((a, b) => b.price - a.price)
  const dealHigh = preSweepHighs.length
    ? preSweepHighs[0].price
    : Math.max(
        ...bars.slice(Math.max(0, sweepIndex - 160), sweepIndex + 1).map((b) => b.h),
      )
  // Secondary: next distinct swing high ≥ 1% below primary when available
  let secondaryHigh: number | null = null
  for (const s of preSweepHighs.slice(1)) {
    if (s.price <= dealHigh * 0.99) {
      secondaryHigh = s.price
      break
    }
  }
  const dealLow = sweepLow
  const mid = (dealLow + dealHigh) / 2
  const position = dealHigh === dealLow ? 0.5 : (close - dealLow) / (dealHigh - dealLow)
  const location: SmcSnapshot['location'] =
    position < 0.45 ? 'discount' : position > 0.55 ? 'premium' : 'equilibrium'

  const secondaryRange =
    secondaryHigh != null
      ? {
          low: dealLow,
          high: secondaryHigh,
          mid: (dealLow + secondaryHigh) / 2,
          position:
            secondaryHigh === dealLow
              ? 0.5
              : (close - dealLow) / (secondaryHigh - dealLow),
        }
      : null

  // Invalidation / TP by bias
  let invalidationExtreme: number
  let takeProfitSwing: number
  if (bias === 'Short') {
    // Post-sweep invalidation: highest official 1H print since the sweep low
    let postSweepHigh = bars[sweepIndex].h
    for (let j = sweepIndex; j <= i; j++) {
      postSweepHigh = Math.max(postSweepHigh, bars[j].h)
    }
    invalidationExtreme = postSweepHigh
    takeProfitSwing = dealLow
  } else {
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

  // Local consolidation: prefer post-sweep / post-displacement bars so the
  // sweep candle itself does not inflate the range and hide the coil.
  const a = atr(bars, 14)[i]
  let consolidation: SmcSnapshot['consolidation'] = null
  if (a != null) {
    const afterAnchor = Math.max(
      sweepIndex + 1,
      displacement ? displacement.index + 1 : 0,
      bars.length - 8,
    )
    const sliceStart = Math.min(afterAnchor, bars.length - 2)
    if (sliceStart < bars.length) {
      const slice = bars.slice(sliceStart)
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
  }

  // Mid-range chase: inside consolidation, not at the decision edge
  const midRangeChase = Boolean(
    consolidation &&
      consolidation.position > 0.25 &&
      consolidation.position < 0.85,
  )

  // CHoCH needs close through swing; wick alone is not confirmation
  const chochAgainstBias =
    bias === 'Short'
      ? Boolean(lastSwingHigh && bar.c > lastSwingHigh.price)
      : Boolean(lastSwingLow && bar.c < lastSwingLow.price)

  const ceiling =
    consolidation?.high ??
    (bias === 'Short' ? invalidationExtreme : lastSwingHigh?.price ?? null)
  const wickThroughCeiling =
    ceiling != null && bar.h > ceiling && bar.c < ceiling

  const parts: string[] = []
  parts.push(`${tfLabel} structure bias ${bias}.`)
  if (recentBearishBos.length && bias === 'Short') {
    const cited = recentBearishBos.slice(-3)
    parts.push(
      `Last in-force bearish events: ${cited.map((e) => e.label).join('; ')}.`,
    )
  } else if (lastBearishBos) {
    parts.push(`Last in-force ${lastBearishBos.label}.`)
  }
  if (lastBullishBos && bias === 'Long') {
    parts.push(`Last bullish event: ${lastBullishBos.label}.`)
  }
  if (displacement) {
    parts.push(
      `Recent ${displacement.direction.toLowerCase()} displacement at ${mmtLabel(displacement.time)} (range ${displacement.range.toFixed(3)}, body ${displacement.body.toFixed(3)}).`,
    )
  }
  if (bias === 'Short') {
    parts.push(
      chochAgainstBias
        ? `Bullish CHoCH: close through swing high ${fmtPx(lastSwingHigh?.price ?? invalidationExtreme)}.`
        : `No bullish ${tfLabel} CHoCH — post-sweep invalidation ${fmtPx(invalidationExtreme)} not closed through (high ${fmtPx(bar.h)} / close ${fmtPx(close)}).`,
    )
  }
  if (wickThroughCeiling && ceiling != null) {
    parts.push(
      `Wick through ${fmtPx(ceiling)} is not ${tfLabel} close confirmation of a break.`,
    )
  }
  if (consolidation) {
    parts.push(
      midRangeChase
        ? `Do not chase mid-range consolidation ${fmtPx(consolidation.low)}–${fmtPx(consolidation.high)} (position ${consolidation.position.toFixed(3)}).`
        : `Local consolidation ${fmtPx(consolidation.low)}–${fmtPx(consolidation.high)} (position ${consolidation.position.toFixed(3)}).`,
    )
  }
  parts.push(
    `Macro location ${location}: close ${fmtPx(close)} at position ${position.toFixed(3)} of ${fmtPx(dealLow)}–${fmtPx(dealHigh)}.`,
  )
  if (secondaryRange) {
    parts.push(
      `Secondary range position ${secondaryRange.position.toFixed(3)} of ${fmtPx(secondaryRange.low)}–${fmtPx(secondaryRange.high)}.`,
    )
  }

  return {
    direction: bias,
    swings,
    lastSwingHigh,
    lastSwingLow,
    invalidationExtreme,
    takeProfitSwing,
    dealingRange: { low: dealLow, high: dealHigh, mid, position },
    secondaryRange,
    location,
    unusedBearishFvg: unusedBearish ?? null,
    unusedBullishFvg: unusedBullish ?? null,
    lastBearishBos,
    lastBullishBos,
    recentBearishBos,
    chochAgainstBias,
    wickThroughCeiling,
    displacement,
    consolidation,
    midRangeChase,
    structureSummary: parts.join(' '),
  }
}

export interface EntryModelResult {
  tradeSetup: 'WAIT' | 'READY'
  reason: string
  entryMode: 'momentum' | 'breakout-retest' | 'retracement' | 'closed-structure' | 'none'
  forbidRetracementShort: boolean
  /** Compact gate labels for the desk UI (structure / model / chase). */
  gates: {
    structureOk: boolean
    modelComplete: boolean
    notChasing: boolean
    modelLabel: string
  }
}

export function classifyEntryModel(
  bars: Bar[],
  smc: SmcSnapshot,
  volVsSma20: number,
  tfLabel = '1H',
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

  const structureOk = !smc.chochAgainstBias
  const notChasing = !smc.midRangeChase

  const baseGates = {
    structureOk,
    modelComplete: false,
    notChasing,
    modelLabel: 'no tight Entry Model',
  }

  const atr14 = atr(bars, 14)[i]

  // Momentum: displacement on this/prior bar, aligned close, volume, not mid-range chase
  const momentumNow =
    smc.displacement &&
    smc.displacement.direction === smc.direction &&
    i - smc.displacement.index <= 1 &&
    range > 0 &&
    momentumBodyGate(body, range, atr14, volVsSma20) &&
    volVsSma20 >= 0.85 &&
    notChasing &&
    structureOk

  if (momentumNow && smc.direction === 'Short' && bearishClose) {
    return {
      tradeSetup: 'READY',
      entryMode: 'momentum',
      forbidRetracementShort,
      reason:
        `Momentum Entry — closed ${tfLabel} bearish displacement aligned with short bias and volume expansion`,
      gates: {
        structureOk,
        modelComplete: true,
        notChasing,
        modelLabel: 'Momentum Entry',
      },
    }
  }
  if (momentumNow && smc.direction === 'Long' && bullishClose) {
    return {
      tradeSetup: 'READY',
      entryMode: 'momentum',
      forbidRetracementShort,
      reason:
        `Momentum Entry — closed ${tfLabel} bullish displacement aligned with long bias and volume expansion`,
      gates: {
        structureOk,
        modelComplete: true,
        notChasing,
        modelLabel: 'Momentum Entry',
      },
    }
  }

  // Breakout retest: rejection of a recent BOS level from the correct side.
  // Discount normally blocks this path, but a *fresh* bearish BOS unlocks
  // Breakout Retest Short (FVG Retracement Short in discount stays forbidden).
  if (smc.direction === 'Short' && notChasing && structureOk) {
    const bosCandidates = [
      ...smc.recentBearishBos,
      ...(smc.lastBearishBos ? [smc.lastBearishBos] : []),
    ]
    const seen = new Set<number>()
    for (const bos of bosCandidates) {
      const lvl = bos.level
      if (seen.has(lvl)) continue
      seen.add(lvl)
      const age = bosAgeBars(bars, bos)
      // Fresh = confirmed on a prior bar (not this breakout bar) and still recent.
      // Same-bar BOS close-through is a breakout, not a retest.
      const freshBos =
        age != null && age >= 1 && age <= FRESH_BOS_MAX_AGE_BARS
      // In discount, only allow when the retested BOS itself is fresh
      if (forbidRetracementShort && !freshBos) continue
      const retest =
        bar.h >= lvl * 0.998 &&
        bar.c < lvl &&
        bearishClose &&
        body / Math.max(range, 1e-9) > 0.35
      if (retest) {
        const discountNote = forbidRetracementShort
          ? ` (discount allowed via fresh bearish BOS age ${age})`
          : ''
        return {
          tradeSetup: 'READY',
          entryMode: 'breakout-retest',
          forbidRetracementShort,
          reason: `Breakout Retest Entry — rejection of bearish BOS level ${fmtPx(lvl)}${discountNote}`,
          gates: {
            structureOk,
            modelComplete: true,
            notChasing,
            modelLabel: 'Breakout Retest Entry',
          },
        }
      }
    }
  }

  // Retracement into unused FVG — Short in discount is hard-forbidden
  if (smc.direction === 'Short' && smc.unusedBearishFvg) {
    const z = smc.unusedBearishFvg
    const inZone = bar.h >= z.bottom && bar.l <= z.top
    if (inZone) {
      if (forbidRetracementShort) {
        return {
          tradeSetup: 'WAIT',
          entryMode: 'retracement',
          forbidRetracementShort: true,
          reason: `Retracement Short in ${tfLabel} discount is forbidden — unused bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)} is not official Entry`,
          gates: {
            ...baseGates,
            modelLabel: 'Retracement forbidden (discount)',
          },
        }
      }
      if (bearishClose && notChasing && structureOk) {
        return {
          tradeSetup: 'READY',
          entryMode: 'retracement',
          forbidRetracementShort,
          reason: `Retracement Entry — closed rejection inside unused bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)} in premium/equilibrium`,
          gates: {
            structureOk,
            modelComplete: true,
            notChasing,
            modelLabel: 'Retracement Entry',
          },
        }
      }
    }
  }

  // Default WAIT — closed-structure level only; never upgrade on R:R alone
  const reasons: string[] = []
  const bosCite =
    smc.recentBearishBos.length >= 2
      ? smc.recentBearishBos
          .slice(-2)
          .map((e) => fmtPx(e.level))
          .join(' then ')
      : smc.lastBearishBos
        ? fmtPx(smc.lastBearishBos.level)
        : null
  reasons.push(
    `${tfLabel} bias remains ${smc.direction.toLowerCase()}${bosCite ? ` after still-in-force bearish BOS through ${bosCite}` : ''}${
      smc.displacement && smc.displacement.direction === smc.direction
        ? `, and after the ${mmtLabel(smc.displacement.time)} ${smc.displacement.direction.toLowerCase()} displacement`
        : ''
    }`,
  )
  if (forbidRetracementShort) {
    const ranges = [
      `${fmtPx(smc.dealingRange.low)}–${fmtPx(smc.dealingRange.high)}`,
    ]
    if (smc.secondaryRange) {
      ranges.push(
        `${fmtPx(smc.secondaryRange.low)}–${fmtPx(smc.secondaryRange.high)}`,
      )
    }
    reasons.push(
      `official close ${fmtPx(bar.c)} is ${tfLabel} discount of ${ranges.join(' and of ')}, so this is not Retracement Entry`,
    )
  }
  if (smc.unusedBearishFvg && smc.direction === 'Short') {
    const z = smc.unusedBearishFvg
    const retestLevels = bosCite ?? 'prior BOS'
    reasons.push(
      `this is not a retest of ${retestLevels} or the fresh bearish FVG ${fmtPx(z.bottom)}–${fmtPx(z.top)}, so this is not Breakout Retest Entry`,
    )
  }
  if (smc.midRangeChase && smc.consolidation) {
    reasons.push(
      `desk does not chase mid-range consolidation ${fmtPx(smc.consolidation.low)}–${fmtPx(smc.consolidation.high)}`,
    )
  }
  if (isDoji || volVsSma20 < 0.5 || !smc.displacement || i - (smc.displacement?.index ?? 0) > 1) {
    reasons.push(
      `this bar is a ${volVsSma20 < 0.5 ? 'low-volume ' : ''}${isDoji ? 'doji' : 'bar'}${bullishClose && smc.direction === 'Short' ? ' with a bullish close' : ''}${smc.consolidation ? ` inside ${fmtPx(smc.consolidation.low)}–${fmtPx(smc.consolidation.high)}` : ''}, not bearish displacement, so this is not Momentum Entry`,
    )
  }

  return {
    tradeSetup: 'WAIT',
    entryMode: 'closed-structure',
    forbidRetracementShort,
    reason: reasons.join('; '),
    gates: baseGates,
  }
}
