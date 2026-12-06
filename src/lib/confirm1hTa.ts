/**
 * 1H Technical Indicators confirmation for the 30M SMC setup.
 * Does NOT publish Entry/SL/TP — only PASS/WAIT gates that 1H TA agrees
 * with the official 30M direction. RSI, EMA9/21, volume, plus existing
 * desk stack (EMA alignment, MACD bias, DI lead). 1H conflict → WAIT / no trade.
 */

import type { Direction } from '../data/types'
import {
  adx,
  ema,
  macd,
  rsi,
  sma,
  type Bar,
} from './indicators'

const TF_MS = 60 * 60 * 1000

export interface Confirm1hTaInput {
  candles: Bar[]
  direction: Direction
  nowMs?: number
}

export interface Confirm1hTaResult {
  ok: boolean
  closedBars: number
  lastCloseMs: number | null
  rsiOk: boolean
  rsi14: number | null
  emaOk: boolean
  ema9: number | null
  ema21: number | null
  emaReason: string
  volumeOk: boolean
  volVsSma20: number | null
  stackOk: boolean
  alignment: string | null
  macdBias: string | null
  diLead: boolean
  reasons: string[]
  summary: string
}

function dropOpenBar(candles: Bar[], nowMs: number): Bar[] {
  if (candles.length === 0) return []
  const last = candles[candles.length - 1]
  if (nowMs < last.t + TF_MS) return candles.slice(0, -1)
  return candles
}

/**
 * Evaluate closed 1H TA gates against an official 30M SMC direction.
 * All listed gates must PASS for ok=true. Conflict → no trade / not READY.
 */
export function confirm1hTa(input: Confirm1hTaInput): Confirm1hTaResult {
  const nowMs = input.nowMs ?? Date.now()
  const closed = dropOpenBar(input.candles, nowMs)
  const fail = (summary: string, partial?: Partial<Confirm1hTaResult>): Confirm1hTaResult => ({
    ok: false,
    closedBars: closed.length,
    lastCloseMs: closed.length ? closed[closed.length - 1].t : null,
    rsiOk: false,
    rsi14: null,
    emaOk: false,
    ema9: null,
    ema21: null,
    emaReason: 'unavailable',
    volumeOk: false,
    volVsSma20: null,
    stackOk: false,
    alignment: null,
    macdBias: null,
    diLead: false,
    reasons: [summary],
    summary,
    ...partial,
  })

  if (closed.length < 220) {
    return fail(`1H TA WAIT — need ≥220 closed 1H bars, got ${closed.length}`)
  }

  const i = closed.length - 1
  const closes = closed.map((b) => b.c)
  const volumes = closed.map((b) => b.v)
  const e9 = ema(closes, 9)[i]
  const e21 = ema(closes, 21)[i]
  const e50 = ema(closes, 50)[i]
  const e200 = ema(closes, 200)[i]
  const rsi14 = rsi(closes, 14)[i]
  const macdPack = macd(closes)
  const adxPack = adx(closed, 14)
  const volSma20 = sma(volumes, 20)[i]
  const volRatio =
    volSma20 != null && volSma20 > 0 ? volumes[i] / volSma20 : null

  if (
    e9 == null ||
    e21 == null ||
    e50 == null ||
    e200 == null ||
    rsi14 == null ||
    macdPack.line[i] == null ||
    volRatio == null
  ) {
    return fail('1H TA WAIT — indicators unavailable')
  }

  const alignment =
    e9 < e21 && e21 < e50 && e50 < e200
      ? 'bearish-stack'
      : e9 > e21 && e21 > e50 && e50 > e200
        ? 'bullish-stack'
        : 'mixed'

  const macdBias =
    macdPack.line[i]! < 0 && (macdPack.hist[i] ?? 0) <= 0
      ? 'bearish'
      : macdPack.line[i]! > 0 && (macdPack.hist[i] ?? 0) >= 0
        ? 'bullish'
        : 'mixed'

  const plusDi = adxPack.plusDi[i] ?? 0
  const minusDi = adxPack.minusDi[i] ?? 0
  const short = input.direction === 'Short'

  const emaOk = short ? e9 < e21 : e9 > e21
  const emaReason = emaOk
    ? short
      ? `EMA9 ${e9.toFixed(3)} < EMA21 ${e21.toFixed(3)}`
      : `EMA9 ${e9.toFixed(3)} > EMA21 ${e21.toFixed(3)}`
    : short
      ? `EMA9 ${e9.toFixed(3)} ≥ EMA21 ${e21.toFixed(3)}`
      : `EMA9 ${e9.toFixed(3)} ≤ EMA21 ${e21.toFixed(3)}`

  const rsiOk = short ? rsi14 < 50 : rsi14 > 50
  const volumeOk = volRatio > 1
  const diLead = short ? minusDi > plusDi : plusDi > minusDi
  const stackOk =
    short
      ? alignment === 'bearish-stack' && macdBias === 'bearish' && diLead
      : alignment === 'bullish-stack' && macdBias === 'bullish' && diLead

  const reasons: string[] = []
  if (!emaOk) reasons.push('EMA9/21 against 30M direction')
  if (!rsiOk) reasons.push(short ? 'RSI ≥ 50' : 'RSI ≤ 50')
  if (!volumeOk) reasons.push(`vol ${volRatio.toFixed(2)}× ≤ SMA20`)
  if (!stackOk) {
    reasons.push(
      `stack/MACD/DI not confirming (${alignment}, MACD ${macdBias}, DI ${diLead ? 'lead' : 'lag'})`,
    )
  }

  const ok = emaOk && rsiOk && volumeOk && stackOk
  const summary = ok
    ? `1H TA PASS — confirms 30M ${input.direction} (RSI ${rsi14.toFixed(1)}, EMA9/21, vol ${volRatio.toFixed(2)}×, ${alignment})`
    : `1H TA WAIT — ${reasons.join('; ')}`

  return {
    ok,
    closedBars: closed.length,
    lastCloseMs: closed[i].t,
    rsiOk,
    rsi14,
    emaOk,
    ema9: e9,
    ema21: e21,
    emaReason,
    volumeOk,
    volVsSma20: volRatio,
    stackOk,
    alignment,
    macdBias,
    diLead,
    reasons,
    summary,
  }
}
