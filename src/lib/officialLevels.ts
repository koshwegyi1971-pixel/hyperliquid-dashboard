/**
 * Official SL/TP selection — including displacement-session overrides so
 * extreme impulse dumps can clear preferred net R:R ≥ 1:2 without widening
 * quiet-bar WAIT spam (R:R never upgrades WAIT→READY alone).
 */

import {
  roundToTick,
  type Bar,
} from './indicators'
import type { Direction } from '../data/types'
import type { SmcSnapshot } from './smc'

export interface LevelPick {
  stopLoss: number
  takeProfit: number
  /** Structural invalidation used before tick/ATR buffer (for diagnostics). */
  invalidationUsed: number
  /** Compact reason for engine notes / tests. */
  reason: string
}

function shortNetRR(entry: number, sl: number, tp: number, fee: number): number {
  const feeEntry = entry * fee
  const feeExitTp = tp * fee
  const feeExitSl = sl * fee
  const netRisk = sl - entry + feeEntry + feeExitSl
  const netReward = entry - tp - feeEntry - feeExitTp
  return netRisk > 0 ? netReward / netRisk : 0
}

function longNetRR(entry: number, sl: number, tp: number, fee: number): number {
  const feeEntry = entry * fee
  const feeExitTp = tp * fee
  const feeExitSl = sl * fee
  const netRisk = entry - sl + feeEntry + feeExitSl
  const netReward = tp - entry - feeEntry - feeExitTp
  return netRisk > 0 ? netReward / netRisk : 0
}

function uniqueSortedDesc(values: number[]): number[] {
  return [...new Set(values.map((v) => Number(v.toFixed(8))))]
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => b - a)
}

/**
 * Pick Official Short SL/TP.
 *
 * Default: post-sweep invalidation + 0.25×ATR SL, nearest sweep TP.
 * Displacement-session (fresh age ≤ 1): prefer tighter body-extreme / ATR
 * structural SL, and extend TP via measured move / ATR projection when the
 * nearest sweep fails net R:R ≥ 1:2. Prefer nearest TP then tightest SL.
 */
export function pickOfficialShortLevels(args: {
  entry: number
  atr14: number
  atrBuffer: number
  defaultInv: number
  defaultTp: number
  series: Bar[]
  displacement: SmcSnapshot['displacement']
  tick: number
  takerFee: number
  minNetRR?: number
}): LevelPick {
  const {
    entry,
    atr14,
    atrBuffer,
    defaultInv,
    defaultTp,
    series,
    displacement,
    tick,
    takerFee,
  } = args
  const minNetRR = args.minNetRR ?? 2

  const defaultSl = roundToTick(defaultInv + atrBuffer, tick, 'up')
  let defaultTpRounded = roundToTick(defaultTp, tick, 'nearest')
  if (defaultSl <= entry) {
    // Caller also guards; keep a sane fallback.
  }
  if (defaultTpRounded >= entry) {
    defaultTpRounded = roundToTick(
      Math.min(...series.map((b) => b.l)),
      tick,
      'nearest',
    )
  }

  const i = series.length - 1
  const age =
    displacement != null ? i - displacement.index : Number.POSITIVE_INFINITY
  const freshDisp =
    displacement != null &&
    displacement.direction === 'Short' &&
    age <= 1

  if (!freshDisp) {
    return {
      stopLoss: defaultSl <= entry
        ? roundToTick(entry + atrBuffer, tick, 'up')
        : defaultSl,
      takeProfit: defaultTpRounded,
      invalidationUsed: defaultInv,
      reason: 'default post-sweep SL / nearest-sweep TP',
    }
  }

  const dBar = series[displacement!.index]
  const bodyExtreme = Math.max(dBar.o, dBar.c)
  const range = displacement!.range
  const bodyRange = range > 0 ? displacement!.body / range : 0
  const extremeImpulse =
    range >= 3 * atr14 || (range >= 1.5 * atr14 && bodyRange >= 0.7)

  // SL candidates: tightest first. Body extreme when tighter than wick/post-sweep;
  // on extreme impulse also allow ATR-buffered structural stop from entry.
  const invCandidates: { inv: number; label: string }[] = []
  if (bodyExtreme < defaultInv && bodyExtreme > entry) {
    invCandidates.push({ inv: bodyExtreme, label: 'disp-body-extreme' })
  }
  invCandidates.push({ inv: defaultInv, label: 'post-sweep' })

  const slCandidates: { sl: number; inv: number; label: string }[] = []
  for (const c of invCandidates) {
    const sl = roundToTick(c.inv + atrBuffer, tick, 'up')
    if (sl > entry) slCandidates.push({ sl, inv: c.inv, label: c.label })
  }
  if (extremeImpulse) {
    // Fee-aware ATR stop sized so nearest-sweep TP can clear minNetRR when possible.
    if (defaultTp < entry) {
      const netReward =
        entry - defaultTp - entry * takerFee - defaultTp * takerFee
      const targetRisk = netReward / minNetRR
      const slClear =
        (targetRisk + entry * (1 - takerFee)) / (1 + takerFee)
      // Round down so tick rounding cannot push net R:R back under the floor.
      const structured = roundToTick(slClear, tick, 'down')
      if (structured > entry) {
        slCandidates.push({
          sl: structured,
          inv: structured - atrBuffer,
          label: 'extreme-atr-stop',
        })
      }
    }
    const atrSl = roundToTick(entry + 1.0 * atr14, tick, 'up')
    if (atrSl > entry) {
      slCandidates.push({
        sl: atrSl,
        inv: entry + 1.0 * atr14 - atrBuffer,
        label: 'extreme-atr-1x',
      })
    }
  }

  // Prefer tightest structural SL, then nearest TP that clears minNetRR.
  const seenSl = new Set<number>()
  const slOrdered = [...slCandidates]
    .sort((a, b) => a.sl - b.sl)
    .filter((c) => {
      const key = Math.round(c.sl / tick)
      if (seenSl.has(key)) return false
      seenSl.add(key)
      return true
    })

  // TP candidates: nearest first (prefer structural sweep, then measured / ATR).
  const rawTp: number[] = [defaultTp]
  for (const k of [1, 1.5, 2, 2.5]) {
    rawTp.push(entry - k * range)
  }
  for (const k of [2, 3, 4]) {
    rawTp.push(entry - k * atr14)
  }
  // Older liquidity below the nearest sweep
  for (const b of series) {
    if (b.l < defaultTp) rawTp.push(b.l)
  }
  const tpOrdered = uniqueSortedDesc(rawTp.filter((tp) => tp < entry)).map(
    (tp) => roundToTick(tp, tick, 'nearest'),
  )

  for (const slPick of slOrdered) {
    for (const tp of tpOrdered) {
      if (!(slPick.sl > entry && tp < entry)) continue
      const rr = shortNetRR(entry, slPick.sl, tp, takerFee)
      if (rr >= minNetRR) {
        return {
          stopLoss: slPick.sl,
          takeProfit: tp,
          invalidationUsed: slPick.inv,
          reason: `disp-session ${slPick.label} SL + TP (net R:R ${rr.toFixed(2)})`,
        }
      }
    }
  }

  // No combination cleared 1:2 — keep defaults (READY still blocked by R:R gate).
  return {
    stopLoss: defaultSl <= entry
      ? roundToTick(entry + atrBuffer, tick, 'up')
      : defaultSl,
    takeProfit: defaultTpRounded,
    invalidationUsed: defaultInv,
    reason: 'default post-sweep SL / nearest-sweep TP (disp-session could not clear 1:2)',
  }
}

/** Long-side mirror of pickOfficialShortLevels (fresh bullish displacement). */
export function pickOfficialLongLevels(args: {
  entry: number
  atr14: number
  atrBuffer: number
  defaultInv: number
  defaultTp: number
  series: Bar[]
  displacement: SmcSnapshot['displacement']
  tick: number
  takerFee: number
  minNetRR?: number
}): LevelPick {
  const {
    entry,
    atr14,
    atrBuffer,
    defaultInv,
    defaultTp,
    series,
    displacement,
    tick,
    takerFee,
  } = args
  const minNetRR = args.minNetRR ?? 2

  const defaultSl = roundToTick(defaultInv - atrBuffer, tick, 'down')
  let defaultTpRounded = roundToTick(defaultTp, tick, 'nearest')
  if (defaultTpRounded <= entry) {
    defaultTpRounded = roundToTick(
      Math.max(...series.map((b) => b.h)),
      tick,
      'nearest',
    )
  }

  const i = series.length - 1
  const age =
    displacement != null ? i - displacement.index : Number.POSITIVE_INFINITY
  const freshDisp =
    displacement != null &&
    displacement.direction === 'Long' &&
    age <= 1

  if (!freshDisp) {
    return {
      stopLoss: defaultSl >= entry
        ? roundToTick(entry - atrBuffer, tick, 'down')
        : defaultSl,
      takeProfit: defaultTpRounded,
      invalidationUsed: defaultInv,
      reason: 'default post-rally SL / nearest-swing TP',
    }
  }

  const dBar = series[displacement!.index]
  const bodyExtreme = Math.min(dBar.o, dBar.c)
  const range = displacement!.range
  const bodyRange = range > 0 ? displacement!.body / range : 0
  const extremeImpulse =
    range >= 3 * atr14 || (range >= 1.5 * atr14 && bodyRange >= 0.7)

  const invCandidates: { inv: number; label: string }[] = []
  if (bodyExtreme > defaultInv && bodyExtreme < entry) {
    invCandidates.push({ inv: bodyExtreme, label: 'disp-body-extreme' })
  }
  invCandidates.push({ inv: defaultInv, label: 'post-rally' })

  const slCandidates: { sl: number; inv: number; label: string }[] = []
  for (const c of invCandidates) {
    const sl = roundToTick(c.inv - atrBuffer, tick, 'down')
    if (sl < entry) slCandidates.push({ sl, inv: c.inv, label: c.label })
  }
  if (extremeImpulse) {
    if (defaultTp > entry) {
      const netReward =
        defaultTp - entry - entry * takerFee - defaultTp * takerFee
      const targetRisk = netReward / minNetRR
      const slClear =
        (entry * (1 + takerFee) - targetRisk) / (1 + takerFee)
      const structured = roundToTick(slClear, tick, 'up')
      if (structured < entry) {
        slCandidates.push({
          sl: structured,
          inv: structured + atrBuffer,
          label: 'extreme-atr-stop',
        })
      }
    }
    const atrSl = roundToTick(entry - 1.0 * atr14, tick, 'down')
    if (atrSl < entry) {
      slCandidates.push({
        sl: atrSl,
        inv: entry - 1.0 * atr14 + atrBuffer,
        label: 'extreme-atr-1x',
      })
    }
  }

  const seenSl = new Set<number>()
  const slOrdered = [...slCandidates]
    .sort((a, b) => b.sl - a.sl) // tightest long SL = highest price below entry
    .filter((c) => {
      const key = Math.round(c.sl / tick)
      if (seenSl.has(key)) return false
      seenSl.add(key)
      return true
    })

  const rawTp: number[] = [defaultTp]
  for (const k of [1, 1.5, 2, 2.5]) {
    rawTp.push(entry + k * range)
  }
  for (const k of [2, 3, 4]) {
    rawTp.push(entry + k * atr14)
  }
  for (const b of series) {
    if (b.h > defaultTp) rawTp.push(b.h)
  }
  const tpOrdered = uniqueSortedDesc(rawTp.filter((tp) => tp > entry))
    .reverse()
    .map((tp) => roundToTick(tp, tick, 'nearest'))

  for (const slPick of slOrdered) {
    for (const tp of tpOrdered) {
      if (!(slPick.sl < entry && tp > entry)) continue
      const rr = longNetRR(entry, slPick.sl, tp, takerFee)
      if (rr >= minNetRR) {
        return {
          stopLoss: slPick.sl,
          takeProfit: tp,
          invalidationUsed: slPick.inv,
          reason: `disp-session ${slPick.label} SL + TP (net R:R ${rr.toFixed(2)})`,
        }
      }
    }
  }

  return {
    stopLoss: defaultSl >= entry
      ? roundToTick(entry - atrBuffer, tick, 'down')
      : defaultSl,
    takeProfit: defaultTpRounded,
    invalidationUsed: defaultInv,
    reason: 'default post-rally SL / nearest-swing TP (disp-session could not clear 1:2)',
  }
}

export function pickOfficialLevels(args: {
  direction: Direction
  entry: number
  atr14: number
  atrBuffer: number
  defaultInv: number
  defaultTp: number
  series: Bar[]
  displacement: SmcSnapshot['displacement']
  tick: number
  takerFee: number
}): LevelPick {
  if (args.direction === 'Short') return pickOfficialShortLevels(args)
  return pickOfficialLongLevels(args)
}
