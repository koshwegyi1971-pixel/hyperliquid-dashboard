/**
 * Entry READY notify channel.
 * Prefer Telegram via /api/notify (server reads TELEGRAM_* secrets).
 * Always append to the in-app alert log (sessionStorage) as fallback / audit trail.
 * Live-only — never places orders.
 */

import type { Direction } from '../data/types'
import type { Confirm15mResult } from './confirm15m'

export interface ReadyAlert {
  id: string
  atMs: number
  kind: 'entry-ready'
  direction: Direction
  entry: number
  stopLoss: number
  takeProfit: number
  conviction: number
  closeWindowLabel: string
  openTimeMs: number
  confirm15m: string
  channel: 'telegram' | 'in-app' | 'both' | 'skipped'
  telegramStatus: 'sent' | 'not-configured' | 'error' | 'deduped' | 'skipped'
  detail: string
}

const ALERT_LOG_KEY = 'sol1h-desk:alert-log-v1'
const NOTIFIED_KEY = 'sol1h-desk:ready-notified-v1'
const MAX_LOG = 40

export function loadAlertLog(): ReadyAlert[] {
  try {
    const raw = sessionStorage.getItem(ALERT_LOG_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ReadyAlert[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function storeAlertLog(rows: ReadyAlert[]) {
  try {
    sessionStorage.setItem(ALERT_LOG_KEY, JSON.stringify(rows.slice(0, MAX_LOG)))
  } catch {
    /* ignore quota */
  }
}

export function appendAlert(alert: ReadyAlert): ReadyAlert[] {
  const next = [alert, ...loadAlertLog()].slice(0, MAX_LOG)
  storeAlertLog(next)
  return next
}

/** Dedup key: one notify per official closed 1H window + direction + entry. */
export function readyNotifyKey(args: {
  openTimeMs: number
  direction: Direction
  entry: number
}): string {
  return `${args.openTimeMs}:${args.direction}:${args.entry.toFixed(4)}`
}

export function wasNotified(key: string): boolean {
  try {
    const raw = sessionStorage.getItem(NOTIFIED_KEY)
    if (!raw) return false
    const map = JSON.parse(raw) as Record<string, number>
    return Boolean(map[key])
  } catch {
    return false
  }
}

export function markNotified(key: string) {
  try {
    const raw = sessionStorage.getItem(NOTIFIED_KEY)
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, number>
    map[key] = Date.now()
    // Cap map size
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 30)
    sessionStorage.setItem(NOTIFIED_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    /* ignore */
  }
}

export interface NotifyReadyArgs {
  direction: Direction
  entry: number
  stopLoss: number
  takeProfit: number
  conviction: number
  closeWindowLabel: string
  openTimeMs: number
  confirm: Confirm15mResult
  tradeSetup: string
  execution: string
}

function formatTelegramText(args: NotifyReadyArgs): string {
  const lines = [
    'SOL 1H Desk — Entry READY',
    `Direction: ${args.direction}`,
    `Window: ${args.closeWindowLabel}`,
    `Entry: ${args.entry}`,
    `SL: ${args.stopLoss}`,
    `TP: ${args.takeProfit}`,
    `Conviction: ${args.conviction}/100`,
    `Trade Setup: ${args.tradeSetup} · Execution: ${args.execution}`,
    `15M confirm: ${args.confirm.summary}`,
    'Live-only · no orders placed',
  ]
  return lines.join('\n')
}

export interface NotifyReadyResult {
  alert: ReadyAlert
  log: ReadyAlert[]
}

/**
 * Fire Entry READY notification once per official pack identity.
 * Always writes the in-app alert log. Attempts Telegram when /api/notify is configured.
 */
export async function notifyEntryReady(
  args: NotifyReadyArgs,
): Promise<NotifyReadyResult> {
  const key = readyNotifyKey(args)
  if (wasNotified(key)) {
    const alert: ReadyAlert = {
      id: key,
      atMs: Date.now(),
      kind: 'entry-ready',
      direction: args.direction,
      entry: args.entry,
      stopLoss: args.stopLoss,
      takeProfit: args.takeProfit,
      conviction: args.conviction,
      closeWindowLabel: args.closeWindowLabel,
      openTimeMs: args.openTimeMs,
      confirm15m: args.confirm.summary,
      channel: 'skipped',
      telegramStatus: 'deduped',
      detail: 'Already notified for this official READY pack',
    }
    return { alert, log: loadAlertLog() }
  }

  let telegramStatus: ReadyAlert['telegramStatus'] = 'skipped'
  let detail = 'In-app alert only'
  let channel: ReadyAlert['channel'] = 'in-app'

  try {
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'entry-ready',
        text: formatTelegramText(args),
        dedupeKey: key,
        direction: args.direction,
        entry: args.entry,
        stopLoss: args.stopLoss,
        takeProfit: args.takeProfit,
        openTimeMs: args.openTimeMs,
        execution: args.execution,
        tradeSetup: args.tradeSetup,
      }),
    })
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      channel?: string
      reason?: string
      error?: string
    }

    if (res.status === 503 || body.reason === 'not-configured') {
      telegramStatus = 'not-configured'
      detail =
        body.reason === 'not-configured' || res.status === 503
          ? 'Telegram secrets not set — in-app alert logged. Add TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID in Apps secrets.'
          : (body.error ?? 'Telegram not configured')
      channel = 'in-app'
    } else if (res.ok && body.ok) {
      telegramStatus = 'sent'
      detail = 'Telegram sent + in-app alert logged'
      channel = 'both'
    } else if (res.status === 409 || body.reason === 'deduped') {
      telegramStatus = 'deduped'
      detail = 'Server deduped Telegram; in-app already holds this READY'
      channel = 'in-app'
    } else {
      telegramStatus = 'error'
      detail = body.error ?? `Telegram notify HTTP ${res.status}`
      channel = 'in-app'
    }
  } catch (err) {
    // Local Vite has no /api/notify — fall back silently to in-app log
    telegramStatus = 'not-configured'
    detail =
      err instanceof Error
        ? `Telegram endpoint unreachable (${err.message}) — in-app alert logged`
        : 'Telegram endpoint unreachable — in-app alert logged'
    channel = 'in-app'
  }

  markNotified(key)
  const alert: ReadyAlert = {
    id: key,
    atMs: Date.now(),
    kind: 'entry-ready',
    direction: args.direction,
    entry: args.entry,
    stopLoss: args.stopLoss,
    takeProfit: args.takeProfit,
    conviction: args.conviction,
    closeWindowLabel: args.closeWindowLabel,
    openTimeMs: args.openTimeMs,
    confirm15m: args.confirm.summary,
    channel,
    telegramStatus,
    detail,
  }
  const log = appendAlert(alert)
  return { alert, log }
}

export async function fetchNotifyStatus(): Promise<{
  telegramConfigured: boolean
}> {
  try {
    const res = await fetch('/api/notify')
    if (!res.ok) return { telegramConfigured: false }
    const body = (await res.json()) as { telegramConfigured?: boolean }
    return { telegramConfigured: Boolean(body.telegramConfigured) }
  } catch {
    return { telegramConfigured: false }
  }
}
