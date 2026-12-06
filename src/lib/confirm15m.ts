/**
 * 15M confirmation for Entry READY notify.
 * Official Entry/SL/TP come from the 30M SMC engine — this module only
 * confirms structure + RSI/EMA/volume before notify. No ADX/MACD triggers.
 * Gates are unchanged: structure + RSI(14) vs 50 + EMA9/21 + vol > SMA20.
 */

import type { Direction } from '../data/types'
import { ema, rsi, sma, type Bar } from './indicators'
import { analyzeSmc, findFvgs } from './smc'

const TF_MS = 15 * 60 * 1000

export interface Confirm15mInput {
  candles: Bar[]
  direction: Direction
  /** Official 30M SMC Entry — used for Entry-zone retest check. */
  entry: number
  nowMs?: number
}

export interface Confirm15mResult {
  ok: boolean
  closedBars: number
  lastCloseMs: number | null
  structureOk: boolean
  structureReason: string
  rsiOk: boolean
  rsi14: number | null
  emaOk: boolean
  ema9: number | null
  ema21: number | null
  emaReason: string
  volumeOk: boolean
  volVsSma20: number | null
  reasons: string[]
  summary: string
}

function dropOpenBar(candles: Bar[], nowMs: number): Bar[] {
  if (candles.length === 0) return []
  const last = candles[candles.length - 1]
  if (nowMs < last.t + TF_MS) return candles.slice(0, -1)
  return candles
}

function entryZoneRetest(
  bars: Bar[],
  direction: Direction,
  entry: number,
): boolean {
  if (bars.length < 2 || !(entry > 0)) return false
  const last = bars[bars.length - 1]
  // Soft zone around official Entry (±0.35%) — 15M wick/close touch counts.
  const pad = entry * 0.0035
  const lo = entry - pad
  const hi = entry + pad
  const touched = last.l <= hi && last.h >= lo
  if (!touched) return false
  if (direction === 'Short') {
    // Rejection: closed at/below zone mid after touching from above/inside
    return last.c <= entry + pad * 0.25
  }
  return last.c >= entry - pad * 0.25
}

function recentBosOrChochInDirection(bars: Bar[], direction: Direction): {
  ok: boolean
  reason: string
} {
  if (bars.length < 40) {
    return { ok: false, reason: 'insufficient 15M bars for structure' }
  }
  const smc = analyzeSmc(bars)
  const last = bars[bars.length - 1]
  const lookbackMs = 6 * 60 * 60 * 1000 // last ~6h of 15M structure

  if (direction === 'Short') {
    const bos =
      smc.lastBearishBos && last.t - smc.lastBearishBos.time <= lookbackMs
        ? smc.lastBearishBos
        : null
    // CHoCH into short: bullish bias broken by bearish BOS, or close through swing high failed and bearish event
    const chochIntoShort =
      smc.direction === 'Short' &&
      smc.lastBearishBos != null &&
      (!smc.lastBullishBos || smc.lastBearishBos.time >= smc.lastBullishBos.time) &&
      last.t - smc.lastBearishBos.time <= lookbackMs

    if (bos || chochIntoShort) {
      return {
        ok: true,
        reason: bos
          ? `15M bearish BOS/CHoCH ${bos.label}`
          : '15M structure bias Short with recent bearish break',
      }
    }

    // Fresh unused bearish FVG retest also counts as Entry-zone style structure
    const fvgs = findFvgs(bars).filter((z) => z.kind === 'bearish' && !z.mitigated)
    const z = fvgs.length ? fvgs[fvgs.length - 1] : null
    if (z && last.l <= z.top && last.h >= z.bottom && last.c <= z.top) {
      return {
        ok: true,
        reason: `15M Entry-zone retest of unused bearish FVG ${z.bottom.toFixed(3)}–${z.top.toFixed(3)}`,
      }
    }

    return {
      ok: false,
      reason: 'no recent 15M bearish BOS/CHoCH or Entry-zone retest',
    }
  }

  const bos =
    smc.lastBullishBos && last.t - smc.lastBullishBos.time <= lookbackMs
      ? smc.lastBullishBos
      : null
  const chochIntoLong =
    smc.direction === 'Long' &&
    smc.lastBullishBos != null &&
    (!smc.lastBearishBos || smc.lastBullishBos.time >= smc.lastBearishBos.time) &&
    last.t - smc.lastBullishBos.time <= lookbackMs

  if (bos || chochIntoLong) {
    return {
      ok: true,
      reason: bos
        ? `15M bullish BOS/CHoCH ${bos.label}`
        : '15M structure bias Long with recent bullish break',
    }
  }

  const fvgs = findFvgs(bars).filter((z) => z.kind === 'bullish' && !z.mitigated)
  const z = fvgs.length ? fvgs[fvgs.length - 1] : null
  if (z && last.l <= z.top && last.h >= z.bottom && last.c >= z.bottom) {
    return {
      ok: true,
      reason: `15M Entry-zone retest of unused bullish FVG ${z.bottom.toFixed(3)}–${z.top.toFixed(3)}`,
    }
  }

  return {
    ok: false,
    reason: 'no recent 15M bullish BOS/CHoCH or Entry-zone retest',
  }
}

/**
 * Deterministic 15M confirm gate. Returns ok only when structure + RSI + EMA + volume align.
 */
export function confirm15m(input: Confirm15mInput): Confirm15mResult {
  const nowMs = input.nowMs ?? Date.now()
  const closed = dropOpenBar(input.candles, nowMs)
  const reasons: string[] = []

  if (closed.length < 40) {
    return {
      ok: false,
      closedBars: closed.length,
      lastCloseMs: null,
      structureOk: false,
      structureReason: 'need ≥40 closed 15M bars',
      rsiOk: false,
      rsi14: null,
      emaOk: false,
      ema9: null,
      ema21: null,
      emaReason: 'insufficient bars',
      volumeOk: false,
      volVsSma20: null,
      reasons: ['insufficient closed 15M series'],
      summary: '15M confirm WAIT — insufficient closed bars',
    }
  }

  const i = closed.length - 1
  const closes = closed.map((b) => b.c)
  const volumes = closed.map((b) => b.v)
  const rsiSeries = rsi(closes, 14)
  const ema9Series = ema(closes, 9)
  const ema21Series = ema(closes, 21)
  const volSma = sma(volumes, 20)

  const rsi14 = rsiSeries[i]
  const e9 = ema9Series[i]
  const e21 = ema21Series[i]
  const e9Prev = ema9Series[i - 1]
  const e21Prev = ema21Series[i - 1]
  const volSma20 = volSma[i]
  const vol = volumes[i]
  const volRatio = volSma20 && volSma20 > 0 ? vol / volSma20 : null

  // Structure: BOS/CHoCH OR Entry-zone retest of official 30M Entry / FVG
  const structurePack = recentBosOrChochInDirection(closed, input.direction)
  const zoneRetest = entryZoneRetest(closed, input.direction, input.entry)
  const structureOk = structurePack.ok || zoneRetest
  const structureReason = structurePack.ok
    ? structurePack.reason
    : zoneRetest
      ? `15M Entry-zone retest of official Entry ${input.entry.toFixed(4)}`
      : structurePack.reason
  if (!structureOk) reasons.push(structureReason)

  // RSI(14) vs 50 in trade direction
  let rsiOk = false
  if (rsi14 != null) {
    rsiOk =
      input.direction === 'Short' ? rsi14 < 50 : rsi14 > 50
    if (!rsiOk) {
      reasons.push(
        `RSI(14) ${rsi14.toFixed(1)} not ${input.direction === 'Short' ? '<50' : '>50'}`,
      )
    }
  } else {
    reasons.push('RSI(14) unavailable')
  }

  // EMA9 / EMA21 alignment or cross in direction
  let emaOk = false
  let emaReason = 'EMA9/EMA21 unavailable'
  if (e9 != null && e21 != null) {
    if (input.direction === 'Short') {
      const aligned = e9 < e21
      const crossed =
        e9Prev != null &&
        e21Prev != null &&
        e9Prev >= e21Prev &&
        e9 < e21
      emaOk = aligned || crossed
      emaReason = crossed
        ? 'EMA9 crossed below EMA21'
        : aligned
          ? 'EMA9 < EMA21 (bearish stack)'
          : 'EMA9 still above EMA21 — no bearish cross'
    } else {
      const aligned = e9 > e21
      const crossed =
        e9Prev != null &&
        e21Prev != null &&
        e9Prev <= e21Prev &&
        e9 > e21
      emaOk = aligned || crossed
      emaReason = crossed
        ? 'EMA9 crossed above EMA21'
        : aligned
          ? 'EMA9 > EMA21 (bullish stack)'
          : 'EMA9 still below EMA21 — no bullish cross'
    }
    if (!emaOk) reasons.push(emaReason)
  } else {
    reasons.push(emaReason)
  }

  // Volume > SMA20 — no ADX/MACD
  const volumeOk = volRatio != null && volRatio > 1
  if (!volumeOk) {
    reasons.push(
      volRatio == null
        ? 'volume SMA20 unavailable'
        : `volume ${volRatio.toFixed(2)}× ≤ SMA20`,
    )
  }

  const ok = structureOk && rsiOk && emaOk && volumeOk
  const summary = ok
    ? `15M confirm READY — ${structureReason}; RSI ${rsi14?.toFixed(1)}; ${emaReason}; vol ${volRatio?.toFixed(2)}× SMA20`
    : `15M confirm WAIT — ${reasons.join('; ')}`

  return {
    ok,
    closedBars: closed.length,
    lastCloseMs: closed[i].t + TF_MS,
    structureOk,
    structureReason,
    rsiOk,
    rsi14,
    emaOk,
    ema9: e9,
    ema21: e21,
    emaReason,
    volumeOk,
    volVsSma20: volRatio,
    reasons,
    summary,
  }
}
