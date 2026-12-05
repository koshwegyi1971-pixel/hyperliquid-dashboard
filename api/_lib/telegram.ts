/**
 * Server-only Telegram send + in-memory dedupe / rate limit.
 * Never log TELEGRAM_* or CRON_* secret values.
 */

export type TelegramSecrets = { token: string; chatId: string }

const recentKeys = new Map<string, number>()
const RATE_WINDOW_MS = 60 * 60 * 1000
const RATE_MAX = 20
const recentSends: number[] = []

export function secretsConfigured(): TelegramSecrets | null {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim()
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? '').trim()
  if (!token || !chatId) return null
  return { token, chatId }
}

export function pruneDedupe(now: number) {
  for (const [k, t] of recentKeys) {
    if (now - t > 48 * 60 * 60 * 1000) recentKeys.delete(k)
  }
}

export function withinRateLimit(now: number): boolean {
  while (recentSends.length && now - recentSends[0]! > RATE_WINDOW_MS) {
    recentSends.shift()
  }
  return recentSends.length < RATE_MAX
}

export function isDeduped(dedupeKey: string | null, now: number): boolean {
  pruneDedupe(now)
  return Boolean(dedupeKey && recentKeys.has(dedupeKey))
}

export function markSent(dedupeKey: string | null, now: number) {
  recentSends.push(now)
  if (dedupeKey) recentKeys.set(dedupeKey, now)
}

export type SendTelegramResult =
  | { ok: true }
  | { ok: false; reason: 'not-configured' | 'deduped' | 'rate-limit' | 'telegram-error'; error?: string }

/**
 * Send a Telegram message with shared server dedupe + rate limit.
 * Returns structured result; never throws Telegram secret material.
 */
export async function sendTelegramMessage(args: {
  text: string
  dedupeKey?: string | null
}): Promise<SendTelegramResult> {
  const configured = secretsConfigured()
  if (!configured) {
    return { ok: false, reason: 'not-configured' }
  }

  const text = args.text.trim()
  if (!text || text.length > 3500) {
    return { ok: false, reason: 'telegram-error', error: 'text required (max 3500 chars)' }
  }

  const now = Date.now()
  const dedupeKey =
    typeof args.dedupeKey === 'string' && args.dedupeKey.length > 0
      ? args.dedupeKey.slice(0, 200)
      : null

  if (isDeduped(dedupeKey, now)) {
    return { ok: false, reason: 'deduped' }
  }

  if (!withinRateLimit(now)) {
    return { ok: false, reason: 'rate-limit', error: 'rate limit — try again later' }
  }

  const tgUrl = `https://api.telegram.org/bot${configured.token}/sendMessage`
  const tgRes = await fetch(tgUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: configured.chatId,
      text,
      disable_web_page_preview: true,
    }),
  })

  const tgJson = (await tgRes.json().catch(() => ({}))) as {
    ok?: boolean
    description?: string
  }

  if (!tgRes.ok || tgJson.ok !== true) {
    return {
      ok: false,
      reason: 'telegram-error',
      error: tgJson.description ?? `Telegram HTTP ${tgRes.status}`,
    }
  }

  markSent(dedupeKey, now)
  return { ok: true }
}
