/**
 * SOL 15M Desk closed-candle engine (30M SMC + 1H TA + optional 4H bias).
 * Official Entry / SL / TP / Direction from closed 30M SMC only.
 * Trade Setup / Execution READY requires 1H TA confirming 30M direction
 * (1H conflict → no trade / not READY), optional 4H bias alignment,
 * and net R:R ≥ 1:2 vs those 30M levels. 15M confirm is separate (notify).
 */

import type { OfficialReport } from '../data/types'
import { confirm1hTa } from './confirm1hTa'
import {
  adx,
  atr,
  bollinger,
  cci,
  ema,
  macd,
  roundN,
  roundToTick,
  rsi,
  sma,
  stochastic,
  type Bar,
} from './indicators'
import { pickOfficialLevels } from './officialLevels'
import { analyzeSmc, classifyEntryModel } from './smc'

export const TICK = 0.0001
export const TAKER_FEE = 0.00045 // 0.045% each side
export const BOT_URL = 'https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz'
export const VENUE = 'Hyperliquid USDC perps only (SOL)'
export const TF_30M_MS = 30 * 60 * 1000
export const TF_1H_MS = 60 * 60 * 1000
export const TF_4H_MS = 4 * 60 * 60 * 1000

export interface EngineInput {
  /** Closed + optional open 30M bars — official SMC Entry/SL/TP source. */
  candles30m: Bar[]
  /** Closed + optional open 1H bars — TA confirmation only (not Entry). */
  candles1h: Bar[]
  /** Closed + optional open 4H bars — optional bias gate (not Entry). */
  candles4h?: Bar[]
  /** @deprecated Use candles30m. Kept for transitional callers. */
  candles?: Bar[]
  nowMs?: number
  fundingHistory?: { time: number; fundingRate: number }[]
  openInterest?: number | null
  httpSkewSeconds?: number | null
  /**
   * Prior published Official Stop Loss for the same direction (session).
   * Desk never widens SL — only allows a tighter structural+ATR SL.
   */
  priorStopLoss?: number | null
  priorDirection?: 'Short' | 'Long' | null
}

function dropOpenBar(
  candles: Bar[],
  nowMs: number,
  tfMs: number,
): { closed: Bar[]; openDropped: Bar | null } {
  if (candles.length === 0) return { closed: [], openDropped: null }
  const last = candles[candles.length - 1]
  const closesAt = last.t + tfMs
  if (nowMs < closesAt) {
    return { closed: candles.slice(0, -1), openDropped: last }
  }
  return { closed: candles, openDropped: null }
}

function validateSeries(
  bars: Bar[],
  stepMs: number,
): { gaps: number; invalidOhlc: number } {
  let gaps = 0
  let invalidOhlc = 0
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    if (!(b.h >= b.l && b.h >= b.o && b.h >= b.c && b.l <= b.o && b.l <= b.c)) {
      invalidOhlc++
    }
    if (i > 0) {
      const expected = bars[i - 1].t + stepMs
      if (b.t !== expected) gaps++
    }
  }
  return { gaps, invalidOhlc }
}

function formatWindow(
  openMs: number,
  durationMs: number,
): OfficialReport['closeWindow'] {
  const closeMs = openMs + durationMs
  const mmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Rangoon',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const utc = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Rangoon',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  return {
    mmtLabel: `${mmt.format(openMs)}–${mmt.format(closeMs)} MMT`,
    utcLabel: `${utc.format(openMs)}–${utc.format(closeMs)} UTC`,
    dateLabel: date.format(openMs),
    openTimeMs: openMs,
  }
}

function formatMmtStamp(ms: number): string {
  return (
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Rangoon',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms)) + ' MMT'
  )
}

function formatMmtShort(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Rangoon',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms))
}

function netRR(
  entry: number,
  sl: number,
  tp: number,
  direction: 'Short' | 'Long',
): {
  grossRisk: number
  grossReward: number
  grossRR: number
  netRR: number
} {
  const feeEntry = entry * TAKER_FEE
  const feeExitTp = tp * TAKER_FEE
  const feeExitSl = sl * TAKER_FEE
  if (direction === 'Short') {
    const grossRisk = sl - entry
    const grossReward = entry - tp
    const netRisk = grossRisk + feeEntry + feeExitSl
    const netReward = grossReward - feeEntry - feeExitTp
    return {
      grossRisk,
      grossReward,
      grossRR: grossRisk > 0 ? grossReward / grossRisk : 0,
      netRR: netRisk > 0 ? netReward / netRisk : 0,
    }
  }
  const grossRisk = entry - sl
  const grossReward = tp - entry
  const netRisk = grossRisk + feeEntry + feeExitSl
  const netReward = grossReward - feeEntry - feeExitTp
  return {
    grossRisk,
    grossReward,
    grossRR: grossRisk > 0 ? grossReward / grossRisk : 0,
    netRR: netRisk > 0 ? netReward / netRisk : 0,
  }
}

/**
 * Prefer structural 30M Entry above/below spot (pullback) so mid is not glued
 * to Entry. Falls back to last closed 30M close for continuation.
 */
export function pickStructural30mEntry(args: {
  direction: 'Short' | 'Long'
  close: number
  smc: ReturnType<typeof analyzeSmc>
}): { entry: number; reason: string } {
  const { direction, close, smc } = args
  if (direction === 'Short') {
    const fvg = smc.unusedBearishFvg
    if (fvg && fvg.bottom > close * 1.001) {
      const mid = (fvg.top + fvg.bottom) / 2
      return {
        entry: roundN(mid, 4),
        reason: `30M unused bearish FVG mid ${fvg.bottom.toFixed(3)}–${fvg.top.toFixed(3)}`,
      }
    }
    const bos = smc.lastBearishBos
    if (bos && bos.level > close * 1.002) {
      return {
        entry: roundN(bos.level, 4),
        reason: `30M bearish BOS retest ${bos.level.toFixed(3)}`,
      }
    }
    if (smc.dealingRange.mid > close * 1.002) {
      return {
        entry: roundN(smc.dealingRange.mid, 4),
        reason: '30M dealing-range equilibrium (pullback Short)',
      }
    }
    return {
      entry: roundN(close, 4),
      reason: '30M closed-structure close (no higher PD/BOS/FVG pullback)',
    }
  }

  const fvg = smc.unusedBullishFvg
  if (fvg && fvg.top < close * 0.999) {
    const mid = (fvg.top + fvg.bottom) / 2
    return {
      entry: roundN(mid, 4),
      reason: `30M unused bullish FVG mid ${fvg.bottom.toFixed(3)}–${fvg.top.toFixed(3)}`,
    }
  }
  const bos = smc.lastBullishBos
  if (bos && bos.level < close * 0.998) {
    return {
      entry: roundN(bos.level, 4),
      reason: `30M bullish BOS retest ${bos.level.toFixed(3)}`,
    }
  }
  if (smc.dealingRange.mid < close * 0.998) {
    return {
      entry: roundN(smc.dealingRange.mid, 4),
      reason: '30M dealing-range equilibrium (pullback Long)',
    }
  }
  return {
    entry: roundN(close, 4),
    reason: '30M closed-structure close (no lower PD/BOS/FVG pullback)',
  }
}

/** @deprecated Alias — prefer pickStructural30mEntry. */
export const pickStructural4hEntry = pickStructural30mEntry

function convictionScore(args: {
  taAgrees: boolean
  biasAgrees: boolean
  adx: number
  diLead: boolean
  setupReady: boolean
  netRR: number
  locationPenalty: boolean
  weakBar: boolean
  wickRejection: boolean
  rsiExtremeAgainstEntry: boolean
}): number {
  // Heuristic completeness score — not a calibrated win probability.
  let score = 30
  if (args.taAgrees) score += 14
  if (args.biasAgrees) score += 4
  if (args.adx >= 25) score += 6
  if (args.adx >= 40) score += 3
  if (args.diLead) score += 5
  if (args.netRR >= 2) score += 6
  if (args.wickRejection && args.setupReady) score += 2
  if (args.setupReady) score += 16
  else score -= 6
  if (args.locationPenalty) score -= 8
  if (args.weakBar) score -= 7
  if (args.rsiExtremeAgainstEntry && args.setupReady) score -= 3
  return Math.max(5, Math.min(95, Math.round(score)))
}

export function computeOfficialPack(input: EngineInput): OfficialReport {
  const nowMs = input.nowMs ?? Date.now()
  const candles30m = input.candles30m ?? input.candles
  const candles1h = input.candles1h ?? input.candles
  if (!candles30m?.length) {
    throw new Error('Need 30M candles for official SMC Entry/SL/TP')
  }
  if (!candles1h?.length) {
    throw new Error('Need 1H candles for TA confirmation')
  }

  const { closed: closed30m, openDropped: open30m } = dropOpenBar(
    candles30m,
    nowMs,
    TF_30M_MS,
  )
  const { closed: closed1h, openDropped: open1h } = dropOpenBar(
    candles1h,
    nowMs,
    TF_1H_MS,
  )

  if (closed30m.length < 220) {
    throw new Error(`Need ≥220 closed 30M bars, got ${closed30m.length}`)
  }
  if (closed1h.length < 220) {
    throw new Error(`Need ≥220 closed 1H bars, got ${closed1h.length}`)
  }

  const series30m = closed30m.length > 560 ? closed30m.slice(-560) : closed30m
  const series1h = closed1h.length > 840 ? closed1h.slice(-840) : closed1h
  const quality30m = validateSeries(series30m, TF_30M_MS)
  const quality1h = validateSeries(series1h, TF_1H_MS)

  const i30 = series30m.length - 1
  const bar30 = series30m[i30]
  const i1 = series1h.length - 1
  const closes1h = series1h.map((b) => b.c)
  const volumes1h = series1h.map((b) => b.v)

  const atrSeries30 = atr(series30m, 14)
  const atr14 = atrSeries30[i30]
  if (atr14 == null) throw new Error('30M ATR unavailable')

  // ——— 1H classic TA (confirm only; never Entry) ———
  const e9 = ema(closes1h, 9)[i1]!
  const e21 = ema(closes1h, 21)[i1]!
  const e50 = ema(closes1h, 50)[i1]!
  const e200 = ema(closes1h, 200)[i1]!
  const s50 = sma(closes1h, 50)[i1]!
  const s200 = sma(closes1h, 200)[i1]!
  const alignment =
    e9 < e21 && e21 < e50 && e50 < e200
      ? 'bearish-stack'
      : e9 > e21 && e21 > e50 && e50 > e200
        ? 'bullish-stack'
        : 'mixed'

  const adxPack = adx(series1h, 14)
  const rsi14 = rsi(closes1h, 14)[i1]!
  const macdPack = macd(closes1h)
  const stoch = stochastic(series1h)
  const cci20 = cci(series1h, 20)[i1]!
  const bb = bollinger(closes1h, 20)
  const volSma20 = sma(volumes1h, 20)[i1]!
  const volRatio = volSma20 > 0 ? volumes1h[i1] / volSma20 : 0

  const macdBias =
    macdPack.line[i1]! < 0 && macdPack.hist[i1]! <= 0
      ? 'bearish'
      : macdPack.line[i1]! > 0 && macdPack.hist[i1]! >= 0
        ? 'bullish'
        : 'mixed'

  // ——— 30M SMC — sole official levels source ———
  const smc = analyzeSmc(series30m, '30M')
  const volSma30 = sma(
    series30m.map((b) => b.v),
    20,
  )[i30]
  const volRatio30 =
    volSma30 != null && volSma30 > 0 ? series30m[i30].v / volSma30 : 0
  const entryModel = classifyEntryModel(series30m, smc, volRatio30, '30M')

  const ta1h = confirm1hTa({
    candles: series1h,
    direction: smc.direction,
    nowMs: series1h[i1].t + TF_1H_MS + 60_000,
  })

  const body = bar30.c - bar30.o
  const range = bar30.h - bar30.l
  const upperWick = bar30.h - Math.max(bar30.o, bar30.c)
  const lowerWick = Math.min(bar30.o, bar30.c) - bar30.l
  const weakBar =
    (range > 0 && Math.abs(body) / range < 0.25) || volRatio30 < 0.5

  // Direction from 30M SMC; 1H TA does not flip without 30M CHoCH
  let direction = smc.direction
  if (!ta1h.ok && smc.chochAgainstBias) {
    direction = direction === 'Short' ? 'Long' : 'Short'
  }

  // ——— Optional 4H bias (not Entry) ———
  let bias4hOk = true
  let bias4hAvailable = false
  let bias4hDirection: 'Short' | 'Long' | null = null
  let bias4hSummary = '4H bias not evaluated'
  let open4h: Bar | null = null
  let fourHWindowLabel = ''

  if (input.candles4h?.length) {
    const dropped = dropOpenBar(input.candles4h, nowMs, TF_4H_MS)
    open4h = dropped.openDropped
    const closed4h = dropped.closed
    if (closed4h.length >= 50) {
      const series4h = closed4h.length > 280 ? closed4h.slice(-280) : closed4h
      const smc4h = analyzeSmc(series4h, '4H')
      bias4hAvailable = true
      bias4hDirection = smc4h.direction
      bias4hOk = smc4h.direction === direction
      const win = formatWindow(series4h[series4h.length - 1].t, TF_4H_MS)
      fourHWindowLabel = `${win.mmtLabel} · ${win.dateLabel}`
      bias4hSummary = bias4hOk
        ? `4H bias PASS — aligns with 30M ${direction}`
        : `4H bias WAIT — 4H ${smc4h.direction} conflicts with 30M ${direction}`
    } else {
      bias4hSummary = `4H bias skipped — need ≥50 closed 4H bars, got ${closed4h.length}`
    }
  }

  const structural = pickStructural30mEntry({
    direction,
    close: bar30.c,
    smc,
  })
  let entry = structural.entry

  // Retracement Short in 30M discount: do not pin Entry inside unused bearish FVG at the close
  if (
    direction === 'Short' &&
    entryModel.forbidRetracementShort &&
    structural.reason.includes('FVG') &&
    smc.unusedBearishFvg &&
    bar30.c >= smc.unusedBearishFvg.bottom &&
    bar30.c <= smc.unusedBearishFvg.top
  ) {
    entry = roundN(bar30.c, 4)
  }

  const atrBuffer = 0.25 * atr14
  const levelPick = pickOfficialLevels({
    direction,
    entry,
    atr14,
    atrBuffer,
    defaultInv: smc.invalidationExtreme,
    defaultTp: smc.takeProfitSwing,
    series: series30m,
    displacement: smc.displacement,
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  let stopLoss = levelPick.stopLoss
  let takeProfit = levelPick.takeProfit
  if (direction === 'Short') {
    if (stopLoss <= entry) stopLoss = roundToTick(entry + atrBuffer, TICK, 'up')
    if (takeProfit >= entry) {
      takeProfit = roundToTick(
        Math.min(...series30m.map((b) => b.l)),
        TICK,
        'nearest',
      )
    }
  } else {
    if (stopLoss >= entry) stopLoss = roundToTick(entry - atrBuffer, TICK, 'down')
    if (takeProfit <= entry) {
      takeProfit = roundToTick(
        Math.max(...series30m.map((b) => b.h)),
        TICK,
        'nearest',
      )
    }
  }

  // Never widen Official Stop Loss vs prior published SL for the same direction
  if (input.priorStopLoss != null && input.priorDirection === direction) {
    if (direction === 'Short' && stopLoss > input.priorStopLoss) {
      stopLoss = roundToTick(input.priorStopLoss, TICK, 'up')
    }
    if (direction === 'Long' && stopLoss < input.priorStopLoss) {
      stopLoss = roundToTick(input.priorStopLoss, TICK, 'down')
    }
  }

  const rr = netRR(entry, stopLoss, takeProfit, direction)
  const rrOk = rr.netRR >= 2
  const structureOk = entryModel.gates.structureOk
  const notChasing = entryModel.gates.notChasing
  const ta1hOk = ta1h.ok

  // READY: 30M structure intact + 1H TA confirms + optional 4H bias + R:R
  // (CONFIRMED ≠ READY). 1H conflict → not READY.
  const setupReady =
    structureOk && ta1hOk && rrOk && notChasing && bias4hOk
  const tradeSetup = setupReady ? 'READY' : 'WAIT'
  const confirmation: OfficialReport['official']['confirmation'] =
    quality30m.gaps === 0 && quality30m.invalidOhlc === 0 ? 'CONFIRMED' : 'NONE'
  const safeExecution: OfficialReport['official']['execution'] =
    confirmation === 'CONFIRMED' && tradeSetup === 'READY'
      ? 'READY'
      : confirmation === 'NONE'
        ? 'NONE'
        : 'WAIT'

  const rsiExtremeAgainstEntry =
    (direction === 'Short' && rsi14 < 32) ||
    (direction === 'Long' && rsi14 > 68)

  const conviction = convictionScore({
    taAgrees: ta1hOk,
    biasAgrees: bias4hOk,
    adx: adxPack.adx[i1] ?? 0,
    diLead: ta1h.diLead,
    setupReady: tradeSetup === 'READY',
    netRR: rr.netRR,
    locationPenalty: direction === 'Short' && smc.location === 'discount',
    weakBar,
    wickRejection: smc.wickThroughCeiling,
    rsiExtremeAgainstEntry: rsiExtremeAgainstEntry && tradeSetup === 'WAIT',
  })

  const crossCheckDecision = ta1hOk
    ? `1H TA confirms 30M SMC ${direction}; Entry/SL/TP are 30M SMC (${structural.reason}). ${bias4hSummary}. Trade Setup ${tradeSetup}. Net R:R ${rrOk ? 'meets' : 'misses'} preferred 1:2 after fees — that alone does not upgrade WAIT→READY.`
    : `1H TA does not confirm 30M SMC ${smc.direction} (${ta1h.summary}); keep Direction ${direction} absent confirmed 30M CHoCH; Trade Setup ${tradeSetup} (1H conflict → no trade). Official levels remain 30M SMC — 1H is not a second Entry.`

  const closeMs = bar30.t + TF_30M_MS
  const fundingSorted = [...(input.fundingHistory ?? [])].sort(
    (a, b) => a.time - b.time,
  )
  const nearClose = [...fundingSorted]
    .reverse()
    .find((f) => Math.abs(f.time - closeMs) < 20 * 60_000)
  const recentFunding = fundingSorted
    .filter((f) => f.time <= closeMs + 60_000)
    .slice(-4)
    .reverse()
    .slice(0, 3)
    .map((f) => ({
      label: `${formatMmtShort(f.time)} MMT`,
      value: f.fundingRate,
    }))

  const unusedFvg =
    direction === 'Short' && smc.unusedBearishFvg
      ? `${smc.unusedBearishFvg.bottom.toFixed(3)}–${smc.unusedBearishFvg.top.toFixed(3)} (unused bearish FVG${
          entryModel.forbidRetracementShort
            ? '; not official Entry when 30M close sits in discount retracement'
            : ''
        })`
      : direction === 'Long' && smc.unusedBullishFvg
        ? `${smc.unusedBullishFvg.bottom.toFixed(3)}–${smc.unusedBullishFvg.top.toFixed(3)} (unused bullish FVG)`
        : 'none noted on this close'

  const discountNote = smc.secondaryRange
    ? `30M close ${bar30.c.toFixed(3)} at position ${smc.dealingRange.position.toFixed(3)} of ${smc.dealingRange.low.toFixed(3)}–${smc.dealingRange.high.toFixed(3)} and ${smc.secondaryRange.position.toFixed(3)} of ${smc.secondaryRange.low.toFixed(3)}–${smc.secondaryRange.high.toFixed(3)} (${smc.location}).`
    : `30M close ${bar30.c.toFixed(3)} at position ${smc.dealingRange.position.toFixed(3)} of ${smc.dealingRange.low.toFixed(3)}–${smc.dealingRange.high.toFixed(3)} (${smc.location}).`

  const verified = quality30m.gaps === 0 && quality30m.invalidOhlc === 0

  const waitReasonBits: string[] = []
  if (tradeSetup === 'WAIT') {
    if (!structureOk) waitReasonBits.push('30M CHoCH risk')
    if (!ta1hOk) waitReasonBits.push('1H TA not confirming')
    if (!bias4hOk) waitReasonBits.push('4H bias conflict')
    if (!rrOk) waitReasonBits.push('net R:R below 1:2')
    if (!notChasing) waitReasonBits.push('30M mid-range chase')
  }

  const tradeSetupReason = setupReady
    ? `30M SMC ${direction} levels + 1H TA confirm + 4H bias + net R:R ${rr.netRR.toFixed(2)} — Trade Setup READY (${structural.reason})`
    : [
        entryModel.reason,
        ta1h.summary,
        bias4hSummary,
        `Entry source: ${structural.reason}`,
        rrOk ? 'net R:R ≥ 1:2' : `net R:R ${rr.netRR.toFixed(2)} < 1:2`,
      ].join('; ')

  const openDroppedLabel = [
    open30m ? `30M ${formatWindow(open30m.t, TF_30M_MS).mmtLabel}` : null,
    open1h ? `1H ${formatWindow(open1h.t, TF_1H_MS).mmtLabel}` : null,
    open4h ? `4H ${formatWindow(open4h.t, TF_4H_MS).mmtLabel}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return {
    asset: 'SOL',
    venue: VENUE,
    botUrl: BOT_URL,
    source: 'computed',
    engineNote:
      'Official Entry/SL/TP from closed Hyperliquid USDC SOL 30M SMC. 1H TA confirms direction only. 4H is optional bias (not Entry). Live mid is not confirmation. No orders placed.',
    closeWindow: formatWindow(bar30.t, TF_30M_MS),
    generatedAtMmt: formatMmtStamp(nowMs),
    generatedAtMs: nowMs,
    candle: {
      open: bar30.o,
      high: bar30.h,
      low: bar30.l,
      close: bar30.c,
      volume: bar30.v,
      body: roundN(body, 4),
      range: roundN(range, 4),
      upperWick: roundN(upperWick, 4),
      lowerWick: roundN(lowerWick, 4),
      atr14,
      atrBuffer025: atrBuffer,
      tick: TICK,
      verified,
    },
    dataQuality: {
      verified,
      bars: series30m.length,
      gaps: quality30m.gaps,
      invalidOhlc: quality30m.invalidOhlc,
      openBarDropped: openDroppedLabel || 'none',
      indicatorCrossCheck:
        quality1h.gaps === 0 && quality1h.invalidOhlc === 0
          ? '1H TA series passed'
          : `1H TA series gaps=${quality1h.gaps} invalid=${quality1h.invalidOhlc}`,
      httpSkewSeconds: input.httpSkewSeconds ?? null,
    },
    official: {
      direction,
      entry,
      stopLoss: roundN(stopLoss, 4),
      takeProfit: roundN(takeProfit, 4),
      conviction,
      confirmation,
      execution: safeExecution,
      tradeSetup,
      tradeSetupReason,
      entryMode: entryModel.entryMode,
      grossRisk: roundN(rr.grossRisk, 4),
      grossReward: roundN(rr.grossReward, 4),
      grossRR: roundN(rr.grossRR, 2),
      netRR: roundN(rr.netRR, 2),
      feeNote: 'tier-0 taker-taker 0.045% each side',
      gates: {
        confirmation,
        structureOk,
        modelComplete: ta1hOk && structureOk && bias4hOk,
        modelLabel: ta1hOk
          ? bias4hOk
            ? '30M SMC + 1H TA + 4H bias'
            : '4H bias WAIT'
          : '1H TA WAIT',
        notChasing,
        netRrOk: rrOk,
        ta1hOk,
        ta1h: {
          rsiOk: ta1h.rsiOk,
          emaOk: ta1h.emaOk,
          volumeOk: ta1h.volumeOk,
          stackOk: ta1h.stackOk,
          summary: ta1h.summary,
          rsi14: ta1h.rsi14,
          emaReason: ta1h.emaReason,
          volVsSma20: ta1h.volVsSma20,
        },
        bias4hOk,
        bias4h: {
          available: bias4hAvailable,
          direction: bias4hDirection,
          summary: bias4hSummary,
        },
        entrySource: '30M SMC',
        entrySourceReason: structural.reason,
        levelPickReason: levelPick.reason,
        execution: safeExecution,
        waitReasons: waitReasonBits,
      },
    },
    smc: {
      structureSummary: smc.structureSummary,
      unusedFvg,
      invalidationExtreme: smc.invalidationExtreme,
      swingLowTp: smc.takeProfitSwing,
      discountNote,
      location: smc.location,
      lastBosLabel:
        direction === 'Short'
          ? smc.lastBearishBos?.label ?? null
          : smc.lastBullishBos?.label ?? null,
      choch: smc.chochAgainstBias,
    },
    classicTa: {
      ema9: roundN(e9, 3),
      ema21: roundN(e21, 3),
      ema50: roundN(e50, 3),
      ema200: roundN(e200, 3),
      sma50: roundN(s50, 3),
      sma200: roundN(s200, 3),
      alignment,
      adx14: roundN(adxPack.adx[i1] ?? 0, 2),
      plusDi: roundN(adxPack.plusDi[i1] ?? 0, 2),
      minusDi: roundN(adxPack.minusDi[i1] ?? 0, 2),
      rsi14: roundN(rsi14, 2),
      macdLine: roundN(macdPack.line[i1] ?? 0, 5),
      macdSignal: roundN(macdPack.signal[i1] ?? 0, 5),
      macdHist: roundN(macdPack.hist[i1] ?? 0, 5),
      macdBias,
      stochK: roundN(stoch.k[i1] ?? 0, 2),
      stochD: roundN(stoch.d[i1] ?? 0, 2),
      cci20: roundN(cci20, 2),
      bbMid: roundN(bb.mid[i1] ?? 0, 3),
      bbUpper: roundN(bb.upper[i1] ?? 0, 3),
      bbLower: roundN(bb.lower[i1] ?? 0, 3),
      pctB: roundN(bb.pctB[i1] ?? 0, 3),
      volVsSma20: `${volRatio.toFixed(2)}×`,
      crossCheckDecision,
    },
    fourH: {
      available: bias4hAvailable,
      unavailableNote: bias4hAvailable
        ? ''
        : bias4hSummary || '4H bias unavailable — not gating READY',
      pack: bias4hAvailable
        ? {
            windowLabel: fourHWindowLabel,
            direction: bias4hDirection ?? direction,
            entry: 0,
            stopLoss: 0,
            takeProfit: 0,
            conviction: 0,
            tradeSetup: bias4hOk ? 'ALIGNED' : 'CONFLICT',
            execution: 'n/a',
            confirmation: bias4hOk ? 'PASS' : 'WAIT',
            notes: `${bias4hSummary}. 4H is optional bias only — never Official Entry/SL/TP.`,
          }
        : undefined,
    },
    funding: {
      closePrint: nearClose?.fundingRate ?? null,
      closePrintLabel: nearClose
        ? `${formatMmtShort(nearClose.time)} MMT near 30M close`
        : 'unavailable at 30M close print',
      recent: recentFunding,
      note: 'Funding is confluence only — cannot veto Short/Long or upgrade WAIT→READY.',
    },
    openInterest: {
      observed: input.openInterest ?? null,
      observedLabel:
        input.openInterest != null
          ? 'live observation (not invented close-print)'
          : 'unavailable',
      prior: [],
      note: 'Open interest is confluence only. This desk does not invent a close-print OI that was not observed at that close.',
    },
    plan: {
      entry: null,
      stopLoss: null,
      takeProfit: null,
      conviction: null,
      note: 'Plan levels are none when they would break desk rules or would not improve on official 30M levels. Final Action follows official Entry only.',
    },
    rules: {
      implemented: [
        'Official Entry / SL / TP from closed 30M SMC only (structure, dealing range / PD, BOS/CHoCH, FVG, sweeps)',
        '1H closed candles — Technical Indicators confirm 30M direction (RSI, EMA9/21, volume, stack/MACD/DI) — not a second Entry; 1H conflict → no trade / not READY',
        '4H closed candles — optional bias gate only (align with 30M); never Entry/SL/TP',
        'Trade Setup READY = 30M structure intact + not mid-range chase + 1H TA PASS + 4H bias PASS + net R:R ≥ 1:2 vs 30M levels',
        'Confirmation vs Execution locked separately (CONFIRMED ≠ READY)',
        '15M confirm before notify: structure BOS/CHoCH or Entry-zone retest, RSI(14) vs 50, EMA9/EMA21, vol > SMA20 (unchanged)',
        'SL = 30M structural invalidation ± 0.25×ATR(14), tick-rounded; never widen vs prior',
        'Retracement Short in 30M discount forbidden when close sits inside unused FVG',
        'No live order placement',
        'Live mid labeled live mid only',
        'Entry READY notify requires Trade Setup + Execution READY + 15M ok (CONFIRMED alone never notifies)',
      ],
      approximate: [
        'SMC BOS/CHoCH/FVG/displacement narrative vs full bot prompt dump',
        'Conviction heuristic (not calibrated win probability)',
        '30M structural Entry priority (FVG mid → BOS → EQ → close)',
        'Soft displacement ATR for continuation dumps on 30M',
        '15M Entry-zone pad / BOS lookback vs full Ko notify rubric',
      ],
    },
  }
}
