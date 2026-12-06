/**
 * Server-side Entry READY evaluation (no browser required).
 * Mirrors client gates: Trade Setup READY + Execution READY + 15M confirm.ok.
 * Stack: 30M SMC Entry/SL/TP + 1H TA confirm + optional 4H bias + 15M confirm.
 * CONFIRMED alone never notifies. Live-only — no order placement.
 */

import { confirm15m, type Confirm15mResult } from './confirm15m'
import { computeOfficialPack } from './deskEngine'
import {
  formatEntryReadyFromConfirm,
  readyNotifyKey,
} from './entryReadyShared'
import {
  fetchSol15mCandles,
  fetchSol1hCandles,
  fetchSol30mCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from './hyperliquid'
import type { OfficialReport } from '../data/types'

export interface EntryReadyJobResult {
  ok: boolean
  notified: boolean
  reason:
    | 'sent'
    | 'not-ready'
    | 'confirm-wait'
    | 'deduped'
    | 'not-configured'
    | 'rate-limit'
    | 'telegram-error'
    | 'compute-error'
  tradeSetup: string | null
  execution: string | null
  confirmation: string | null
  confirmOk: boolean | null
  confirmSummary: string | null
  dedupeKey: string | null
  openTimeMs: number | null
  direction: string | null
  entry: number | null
  detail: string
  telegramError?: string
}

type SendFn = (args: {
  text: string
  dedupeKey?: string | null
}) => Promise<
  | { ok: true }
  | {
      ok: false
      reason: 'not-configured' | 'deduped' | 'rate-limit' | 'telegram-error'
      error?: string
    }
>

/** Best-effort prior SL across warm serverless invocations (resets on cold start). */
let priorSl: {
  direction: 'Short' | 'Long'
  stopLoss: number
} | null = null

export function resetEntryReadyJobStateForTests() {
  priorSl = null
}

/**
 * Fetch live Hyperliquid data, recompute official 30M SMC pack + 1H TA + 4H bias + 15M,
 * and optionally send Telegram via `send` when gates pass.
 */
export async function runEntryReadyJob(args?: {
  nowMs?: number
  send?: SendFn
}): Promise<EntryReadyJobResult> {
  const nowMs = args?.nowMs ?? Date.now()
  const send = args?.send

  let pack: OfficialReport
  let confirm: Confirm15mResult
  try {
    const [rows30m, rows1h, rows4h, rows15, funding, live] = await Promise.all([
      fetchSol30mCandles(),
      fetchSol1hCandles(920),
      fetchSol4hCandles(),
      fetchSol15mCandles(72),
      fetchSolFundingHistory(36),
      fetchSolLiveContext(),
    ])

    pack = computeOfficialPack({
      candles30m: rows30m,
      candles1h: rows1h,
      candles4h: rows4h,
      nowMs,
      fundingHistory: funding,
      openInterest: live.openInterest,
      httpSkewSeconds: live.httpSkewSeconds ?? null,
      priorStopLoss: priorSl?.stopLoss ?? null,
      priorDirection: priorSl?.direction ?? null,
    })

    priorSl = {
      direction: pack.official.direction,
      stopLoss: pack.official.stopLoss,
    }

    confirm = confirm15m({
      candles: rows15,
      direction: pack.official.direction,
      entry: pack.official.entry,
      nowMs,
    })
  } catch (err) {
    return {
      ok: false,
      notified: false,
      reason: 'compute-error',
      tradeSetup: null,
      execution: null,
      confirmation: null,
      confirmOk: null,
      confirmSummary: null,
      dedupeKey: null,
      openTimeMs: null,
      direction: null,
      entry: null,
      detail: err instanceof Error ? err.message : 'Pack/confirm compute failed',
    }
  }

  const tradeSetup = pack.official.tradeSetup
  const execution = pack.official.execution
  const ready = tradeSetup === 'READY' && execution === 'READY'
  const closeWindowLabel = `${pack.closeWindow.mmtLabel} · ${pack.closeWindow.dateLabel}`
  const dedupeKey = readyNotifyKey({
    openTimeMs: pack.closeWindow.openTimeMs,
    direction: pack.official.direction,
    entry: pack.official.entry,
  })

  const base = {
    tradeSetup,
    execution,
    confirmation: pack.official.confirmation,
    confirmOk: confirm.ok,
    confirmSummary: confirm.summary,
    dedupeKey,
    openTimeMs: pack.closeWindow.openTimeMs,
    direction: pack.official.direction,
    entry: pack.official.entry,
  }

  if (!ready) {
    return {
      ok: true,
      notified: false,
      reason: 'not-ready',
      ...base,
      detail: `Trade Setup ${tradeSetup} · Execution ${execution} — notify requires both READY (CONFIRMED alone never notifies)`,
    }
  }

  if (!confirm.ok) {
    return {
      ok: true,
      notified: false,
      reason: 'confirm-wait',
      ...base,
      detail: confirm.summary,
    }
  }

  if (!send) {
    return {
      ok: true,
      notified: false,
      reason: 'not-configured',
      ...base,
      detail: 'Evaluation dry-run — no Telegram send function provided',
    }
  }

  const text = formatEntryReadyFromConfirm({
    direction: pack.official.direction,
    entry: pack.official.entry,
    stopLoss: pack.official.stopLoss,
    takeProfit: pack.official.takeProfit,
    conviction: pack.official.conviction,
    closeWindowLabel,
    tradeSetup,
    execution,
    confirm,
  })

  const sent = await send({ text, dedupeKey })
  if (sent.ok) {
    return {
      ok: true,
      notified: true,
      reason: 'sent',
      ...base,
      detail: 'Telegram Entry READY sent from server cron',
    }
  }

  if (sent.reason === 'deduped') {
    return {
      ok: true,
      notified: false,
      reason: 'deduped',
      ...base,
      detail: 'Server deduped — same openTimeMs:direction:entry already notified',
    }
  }

  if (sent.reason === 'not-configured') {
    return {
      ok: false,
      notified: false,
      reason: 'not-configured',
      ...base,
      detail:
        'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not bound — cron evaluated but could not send',
    }
  }

  if (sent.reason === 'rate-limit') {
    return {
      ok: false,
      notified: false,
      reason: 'rate-limit',
      ...base,
      detail: sent.error ?? 'rate limit',
    }
  }

  return {
    ok: false,
    notified: false,
    reason: 'telegram-error',
    ...base,
    detail: sent.error ?? 'Telegram send failed',
    telegramError: sent.error,
  }
}
