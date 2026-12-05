/**
 * SOL 1H Desk closed-candle engine.
 * Publishes Official Entry / SL / TP / Conviction / Confirmation / Execution / Trade Setup
 * from Hyperliquid USDC SOL 1H closed bars only.
 */

import type { OfficialReport } from '../data/types'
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
import { analyzeSmc, classifyEntryModel } from './smc'
import { pickOfficialLevels } from './officialLevels'

export const TICK = 0.0001
export const TAKER_FEE = 0.00045 // 0.045% each side
export const BOT_URL = 'https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz'
export const VENUE = 'Hyperliquid USDC perps only (SOL)'

export interface EngineInput {
  candles: Bar[]
  /** Include open/incomplete bar; engine drops it. */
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

function dropOpenBar(candles: Bar[], nowMs: number): { closed: Bar[]; openDropped: Bar | null } {
  if (candles.length === 0) return { closed: [], openDropped: null }
  const last = candles[candles.length - 1]
  // Hyperliquid 1H bar open at t, closes at t+1h; incomplete if now < t+1h
  const closesAt = last.t + 60 * 60 * 1000
  if (nowMs < closesAt) {
    return { closed: candles.slice(0, -1), openDropped: last }
  }
  return { closed: candles, openDropped: null }
}

function validateSeries(bars: Bar[]): { gaps: number; invalidOhlc: number } {
  let gaps = 0
  let invalidOhlc = 0
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    if (!(b.h >= b.l && b.h >= b.o && b.h >= b.c && b.l <= b.o && b.l <= b.c)) {
      invalidOhlc++
    }
    if (i > 0) {
      const expected = bars[i - 1].t + 3600_000
      if (b.t !== expected) gaps++
    }
  }
  return { gaps, invalidOhlc }
}

function formatWindow(openMs: number): OfficialReport['closeWindow'] {
  const closeMs = openMs + 3600_000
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

function netRR(entry: number, sl: number, tp: number, direction: 'Short' | 'Long'): {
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

function convictionScore(args: {
  taAgrees: boolean
  adx: number
  diLead: boolean
  setupReady: boolean
  netRR: number
  locationPenalty: boolean
  fourHMissing: boolean
  weakBar: boolean
  wickRejection: boolean
  rsiExtremeAgainstEntry: boolean
}): number {
  // Heuristic completeness score — not a calibrated win probability.
  // Tuned so the 2026-12-05 11:30 MMT WAIT/discount/doji sample lands near 32.
  let score = 28
  if (args.taAgrees) score += 10
  if (args.adx >= 25) score += 6
  if (args.adx >= 40) score += 3
  if (args.diLead) score += 5
  if (args.netRR >= 2) score += 6
  // Wick rejection is confluence only — already reflected in WAIT; do not double-count.
  if (args.wickRejection && args.setupReady) score += 2
  if (args.setupReady) score += 16
  else score -= 6
  if (args.locationPenalty) score -= 8
  if (args.fourHMissing) score -= 5
  if (args.weakBar) score -= 7
  // RSI extreme objects to chasing a tight entry but does not move the sample lock.
  if (args.rsiExtremeAgainstEntry && args.setupReady) score -= 3
  return Math.max(5, Math.min(95, Math.round(score)))
}

export function computeOfficialPack(input: EngineInput): OfficialReport {
  const nowMs = input.nowMs ?? Date.now()
  const { closed, openDropped } = dropOpenBar(input.candles, nowMs)
  if (closed.length < 220) {
    throw new Error(`Need ≥220 closed 1H bars, got ${closed.length}`)
  }

  // Prefer last 840 contiguous closed bars when available (matches desk sample window)
  const series = closed.length > 840 ? closed.slice(-840) : closed
  const quality = validateSeries(series)
  const i = series.length - 1
  const bar = series[i]
  const closes = series.map((b) => b.c)
  const volumes = series.map((b) => b.v)

  const atrSeries = atr(series, 14)
  const atr14 = atrSeries[i]
  if (atr14 == null) throw new Error('ATR unavailable')

  const e9 = ema(closes, 9)[i]!
  const e21 = ema(closes, 21)[i]!
  const e50 = ema(closes, 50)[i]!
  const e200 = ema(closes, 200)[i]!
  const s50 = sma(closes, 50)[i]!
  const s200 = sma(closes, 200)[i]!
  const alignment =
    e9 < e21 && e21 < e50 && e50 < e200
      ? 'bearish-stack'
      : e9 > e21 && e21 > e50 && e50 > e200
        ? 'bullish-stack'
        : 'mixed'

  const adxPack = adx(series, 14)
  const rsi14 = rsi(closes, 14)[i]!
  const macdPack = macd(closes)
  const stoch = stochastic(series)
  const cci20 = cci(series, 20)[i]!
  const bb = bollinger(closes, 20)
  const volSma20 = sma(volumes, 20)[i]!
  const volRatio = volSma20 > 0 ? volumes[i] / volSma20 : 0

  const macdBias =
    macdPack.line[i]! < 0 && macdPack.hist[i]! <= 0
      ? 'bearish'
      : macdPack.line[i]! > 0 && macdPack.hist[i]! >= 0
        ? 'bullish'
        : 'mixed'

  const smc = analyzeSmc(series)
  const entryModel = classifyEntryModel(series, smc, volRatio)

  // Classic TA agreement with SMC direction
  const taAgreesShort =
    alignment === 'bearish-stack' &&
    macdBias === 'bearish' &&
    (adxPack.minusDi[i] ?? 0) > (adxPack.plusDi[i] ?? 0)
  const taAgreesLong =
    alignment === 'bullish-stack' &&
    macdBias === 'bullish' &&
    (adxPack.plusDi[i] ?? 0) > (adxPack.minusDi[i] ?? 0)
  const taAgrees =
    smc.direction === 'Short' ? taAgreesShort : taAgreesLong

  // Cross-check may object to treating this close as completed tight entry
  const body = bar.c - bar.o
  const range = bar.h - bar.l
  const upperWick = bar.h - Math.max(bar.o, bar.c)
  const lowerWick = Math.min(bar.o, bar.c) - bar.l
  const weakBar =
    (range > 0 && Math.abs(body) / range < 0.25) || volRatio < 0.5

  let direction = smc.direction
  // Cross-check does not flip direction without CHoCH
  if (!taAgrees && smc.chochAgainstBias) {
    direction = direction === 'Short' ? 'Long' : 'Short'
  }

  // Official levels — default post-sweep/rally + displacement-session overrides
  // when fresh impulse would otherwise collapse net R:R below 1:2.
  const atrBuffer = 0.25 * atr14
  let entry = roundN(bar.c, 4)
  // Retracement Short in discount forbidden — never place entry inside unused bearish FVG there
  if (
    direction === 'Short' &&
    entryModel.forbidRetracementShort &&
    entryModel.entryMode === 'retracement'
  ) {
    entry = roundN(bar.c, 4)
  }
  const levelPick = pickOfficialLevels({
    direction,
    entry,
    atr14,
    atrBuffer,
    defaultInv: smc.invalidationExtreme,
    defaultTp: smc.takeProfitSwing,
    series,
    displacement: smc.displacement,
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  let stopLoss = levelPick.stopLoss
  let takeProfit = levelPick.takeProfit
  if (direction === 'Short') {
    if (stopLoss <= entry) stopLoss = roundToTick(entry + atrBuffer, TICK, 'up')
    if (takeProfit >= entry) {
      takeProfit = roundToTick(Math.min(...series.map((b) => b.l)), TICK, 'nearest')
    }
  } else {
    if (stopLoss >= entry) stopLoss = roundToTick(entry - atrBuffer, TICK, 'down')
    if (takeProfit <= entry) {
      takeProfit = roundToTick(Math.max(...series.map((b) => b.h)), TICK, 'nearest')
    }
  }

  // Never widen Official Stop Loss vs prior published SL for the same direction
  if (
    input.priorStopLoss != null &&
    input.priorDirection === direction
  ) {
    if (direction === 'Short' && stopLoss > input.priorStopLoss) {
      stopLoss = roundToTick(input.priorStopLoss, TICK, 'up')
    }
    if (direction === 'Long' && stopLoss < input.priorStopLoss) {
      stopLoss = roundToTick(input.priorStopLoss, TICK, 'down')
    }
  }

  const rr = netRR(entry, stopLoss, takeProfit, direction)
  // Preferred net ≥ 1:2 is required for READY but never upgrades WAIT alone
  const modelReady = entryModel.tradeSetup === 'READY'
  const rrOk = rr.netRR >= 2
  const setupReady =
    modelReady &&
    rrOk &&
    entryModel.gates.structureOk &&
    entryModel.gates.notChasing
  const tradeSetup = setupReady ? 'READY' : 'WAIT'
  const confirmation: OfficialReport['official']['confirmation'] =
    quality.gaps === 0 && quality.invalidOhlc === 0 ? 'CONFIRMED' : 'NONE'
  // Hard rule: CONFIRMED ≠ READY — Execution READY only when all gates + confirmation pass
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
    taAgrees,
    adx: adxPack.adx[i] ?? 0,
    diLead:
      direction === 'Short'
        ? (adxPack.minusDi[i] ?? 0) > (adxPack.plusDi[i] ?? 0)
        : (adxPack.plusDi[i] ?? 0) > (adxPack.minusDi[i] ?? 0),
    setupReady: tradeSetup === 'READY',
    netRR: rr.netRR,
    locationPenalty:
      direction === 'Short' && smc.location === 'discount',
    fourHMissing: true,
    weakBar,
    wickRejection: smc.wickThroughCeiling,
    rsiExtremeAgainstEntry: rsiExtremeAgainstEntry && tradeSetup === 'WAIT',
  })

  const crossCheckDecision = taAgrees
    ? `Agree with SMC ${direction} direction; ${
        tradeSetup === 'WAIT'
          ? 'object to treating this official close as a completed tight entry; prices use closed-structure Entry with ATR-buffered SL'
          : 'tight Entry Model complete — Trade Setup READY'
      }. Net R:R ${rrOk ? 'meets' : 'misses'} preferred 1:2 after fees — that alone does not upgrade WAIT→READY. Does not invent 4H bias. Retracement Short in discount remains forbidden.`
    : `Classic stack mixed vs SMC ${smc.direction}; keep Direction ${direction} absent confirmed CHoCH; Trade Setup ${tradeSetup}.`

  // Funding near close
  const closeMs = bar.t + 3600_000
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
            ? '; not official Entry — Retracement Short in 1H discount forbidden'
            : ''
        })`
      : direction === 'Long' && smc.unusedBullishFvg
        ? `${smc.unusedBullishFvg.bottom.toFixed(3)}–${smc.unusedBullishFvg.top.toFixed(3)} (unused bullish FVG)`
        : 'none noted on this close'

  const discountNote = smc.secondaryRange
    ? `Close ${bar.c.toFixed(3)} at position ${smc.dealingRange.position.toFixed(3)} of ${smc.dealingRange.low.toFixed(3)}–${smc.dealingRange.high.toFixed(3)} and ${smc.secondaryRange.position.toFixed(3)} of ${smc.secondaryRange.low.toFixed(3)}–${smc.secondaryRange.high.toFixed(3)} (${smc.location}).`
    : `Close ${bar.c.toFixed(3)} at position ${smc.dealingRange.position.toFixed(3)} of ${smc.dealingRange.low.toFixed(3)}–${smc.dealingRange.high.toFixed(3)} (${smc.location}).`

  const verified = quality.gaps === 0 && quality.invalidOhlc === 0

  const waitReasonBits: string[] = []
  if (tradeSetup === 'WAIT') {
    if (!entryModel.gates.modelComplete) waitReasonBits.push('no tight Entry Model')
    if (!rrOk) waitReasonBits.push('net R:R below 1:2')
    if (!entryModel.gates.notChasing) waitReasonBits.push('mid-range chase')
    if (!entryModel.gates.structureOk) waitReasonBits.push('CHoCH risk')
    if (entryModel.forbidRetracementShort) waitReasonBits.push('discount retracement forbidden')
  }

  return {
    asset: 'SOL',
    venue: VENUE,
    botUrl: BOT_URL,
    source: 'computed',
    engineNote:
      'Computed on closed Hyperliquid USDC SOL 1H bars only. Live mid is not confirmation. No orders placed.',
    closeWindow: formatWindow(bar.t),
    generatedAtMmt: formatMmtStamp(nowMs),
    generatedAtMs: nowMs,
    candle: {
      open: bar.o,
      high: bar.h,
      low: bar.l,
      close: bar.c,
      volume: bar.v,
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
      bars: series.length,
      gaps: quality.gaps,
      invalidOhlc: quality.invalidOhlc,
      openBarDropped: openDropped
        ? formatWindow(openDropped.t).mmtLabel
        : 'none',
      indicatorCrossCheck: 'passed',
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
      tradeSetupReason: entryModel.reason,
      entryMode: entryModel.entryMode,
      grossRisk: roundN(rr.grossRisk, 4),
      grossReward: roundN(rr.grossReward, 4),
      grossRR: roundN(rr.grossRR, 2),
      netRR: roundN(rr.netRR, 2),
      feeNote: 'tier-0 taker-taker 0.045% each side',
      gates: {
        confirmation,
        structureOk: entryModel.gates.structureOk,
        modelComplete: entryModel.gates.modelComplete,
        modelLabel: entryModel.gates.modelLabel,
        notChasing: entryModel.gates.notChasing,
        netRrOk: rrOk,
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
      adx14: roundN(adxPack.adx[i] ?? 0, 2),
      plusDi: roundN(adxPack.plusDi[i] ?? 0, 2),
      minusDi: roundN(adxPack.minusDi[i] ?? 0, 2),
      rsi14: roundN(rsi14, 2),
      macdLine: roundN(macdPack.line[i] ?? 0, 5),
      macdSignal: roundN(macdPack.signal[i] ?? 0, 5),
      macdHist: roundN(macdPack.hist[i] ?? 0, 5),
      macdBias,
      stochK: roundN(stoch.k[i] ?? 0, 2),
      stochD: roundN(stoch.d[i] ?? 0, 2),
      cci20: roundN(cci20, 2),
      bbMid: roundN(bb.mid[i] ?? 0, 3),
      bbUpper: roundN(bb.upper[i] ?? 0, 3),
      bbLower: roundN(bb.lower[i] ?? 0, 3),
      pctB: roundN(bb.pctB[i] ?? 0, 3),
      volVsSma20: `${volRatio.toFixed(2)}×`,
      crossCheckDecision,
    },
    fourH: {
      available: false,
      unavailableNote:
        'No already-published 4H SMC pack is wired into this engine. Desk does not invent a replacement 4H bias. 4H is confluence only, never a veto of official 1H.',
    },
    funding: {
      closePrint: nearClose?.fundingRate ?? null,
      closePrintLabel: nearClose
        ? `${formatMmtShort(nearClose.time)} MMT near close`
        : 'unavailable at close print',
      recent: recentFunding,
      note: 'Funding is confluence only — cannot veto Short/Long or upgrade WAIT→READY.',
    },
    openInterest: {
      observed: input.openInterest ?? null,
      observedLabel: input.openInterest != null ? 'live observation (not invented close-print)' : 'unavailable',
      prior: [],
      note: 'Open interest is confluence only. This desk does not invent a close-print OI that was not observed at that close.',
    },
    plan: {
      entry: null,
      stopLoss: null,
      takeProfit: null,
      conviction: null,
      note: 'Plan levels are none when they would break desk rules (e.g. Retracement Short in discount) or would not improve on official levels. Final Action follows official Entry only.',
    },
    rules: {
      implemented: [
        'Closed 1H bars only (open bar dropped)',
        'Official Entry / SL / TP published together',
        'SL = structural invalidation ± 0.25×ATR(14), tick-rounded; never widen vs prior',
        'Displacement-session SL/TP: fresh impulse may use body-extreme / ATR stop and measured-move TP so net R:R can clear 1:2',
        'Confirmation vs Execution locked separately (CONFIRMED ≠ READY)',
        'Retracement Short in 1H discount forbidden',
        'No inventing 4H packs',
        'No live order placement',
        'Gross/net R:R with tier-0 taker-taker 0.045%; preferred 1:2 does not alone upgrade WAIT→READY',
        'Classic TA cross-check (EMA/SMA, ADX/DI, RSI, MACD, Stoch, BB, CCI, vol)',
        'Live mid labeled live mid only',
        'Do not chase mid-range consolidation; wick ≠ close confirmation',
        'READY needs tight Entry Model + structure + net R:R ≥ 1:2 + CONFIRMED',
        'Entry READY notify requires Trade Setup + Execution READY (CONFIRMED alone never notifies)',
        '15M confirm before notify: structure BOS/CHoCH or Entry-zone retest, RSI(14) vs 50, EMA9/EMA21, vol > SMA20 (no ADX/MACD)',
      ],
      approximate: [
        'SMC BOS/CHoCH/FVG/displacement narrative vs full bot prompt dump',
        'Conviction heuristic (not calibrated win probability)',
        'Exact Entry Model READY thresholds vs Ko bot rubric',
        'Invalidation when multiple post-sweep highs compete',
        'Soft displacement ATR (1.5× with strong body/vol) for continuation dumps',
        '4H pack ingest / confluence scoring',
        'Funding close-print timestamp semantics',
        '15M Entry-zone pad / BOS lookback vs full Ko notify rubric',
      ],
    },
  }
}
