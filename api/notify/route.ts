/**
 * Entry READY Telegram notify — server-only.
 * Reads TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID from bound app secrets.
 * Never expose these to the Vite client bundle (no VITE_ prefix).
 *
 * Hardened: require verified Cursor app identity (private/team gate) +
 * same-origin Origin check when Origin is present (CSRF).
 * Background cron does NOT use this route — see /api/cron/entry-ready.
 */

import { requireIdentity } from '../../cursor/identity'
import { sendTelegramMessage, secretsConfigured } from '../_lib/telegram'

type NotifyBody = {
  kind?: string
  text?: string
  dedupeKey?: string
  direction?: string
  entry?: number
  stopLoss?: number
  takeProfit?: number
  openTimeMs?: number
  execution?: string
  tradeSetup?: string
}

const NO_STORE = { 'cache-control': 'no-store' } as const

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) {
    // Same-origin navigations / some clients omit Origin — identity already required.
    return true
  }
  const host = request.headers.get('host')
  if (!host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function GET() {
  const configured = secretsConfigured() != null
  return Response.json(
    {
      ok: true,
      channel: 'telegram',
      telegramConfigured: configured,
      secrets: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
      cronPath: '/api/cron/entry-ready',
      note: configured
        ? 'Telegram notify ready'
        : 'Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Apps secrets, then republish',
    },
    { headers: NO_STORE },
  )
}

export async function POST(request: Request) {
  const identity = await requireIdentity(request)
  if (identity instanceof Response) {
    return identity
  }

  if (!sameOrigin(request)) {
    return Response.json(
      { ok: false, error: 'origin mismatch' },
      { status: 403, headers: NO_STORE },
    )
  }

  const configured = secretsConfigured()
  if (!configured) {
    return Response.json(
      {
        ok: false,
        reason: 'not-configured',
        error:
          'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not bound. In-app alert log still works.',
      },
      { status: 503, headers: NO_STORE },
    )
  }

  let body: NotifyBody
  try {
    body = (await request.json()) as NotifyBody
  } catch {
    return Response.json(
      { ok: false, error: 'invalid JSON body' },
      { status: 400, headers: NO_STORE },
    )
  }

  // Only Entry READY payloads — CONFIRMED alone must never reach here from the client,
  // but reject non-READY execution for defense in depth.
  if (body.kind !== 'entry-ready') {
    return Response.json(
      { ok: false, error: 'kind must be entry-ready' },
      { status: 400, headers: NO_STORE },
    )
  }
  if (body.execution !== 'READY' || body.tradeSetup !== 'READY') {
    return Response.json(
      {
        ok: false,
        error: 'notify requires Trade Setup READY and Execution READY',
      },
      { status: 400, headers: NO_STORE },
    )
  }

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text || text.length > 3500) {
    return Response.json(
      { ok: false, error: 'text required (max 3500 chars)' },
      { status: 400, headers: NO_STORE },
    )
  }

  const dedupeKey =
    typeof body.dedupeKey === 'string' && body.dedupeKey.length > 0
      ? body.dedupeKey.slice(0, 200)
      : null

  const sent = await sendTelegramMessage({ text, dedupeKey })

  if (sent.ok) {
    return Response.json(
      { ok: true, channel: 'telegram' },
      { headers: NO_STORE },
    )
  }

  if (sent.reason === 'not-configured') {
    return Response.json(
      {
        ok: false,
        reason: 'not-configured',
        error:
          'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not bound. In-app alert log still works.',
      },
      { status: 503, headers: NO_STORE },
    )
  }

  if (sent.reason === 'deduped') {
    return Response.json(
      { ok: false, reason: 'deduped', channel: 'telegram' },
      { status: 409, headers: NO_STORE },
    )
  }

  if (sent.reason === 'rate-limit') {
    return Response.json(
      { ok: false, error: sent.error ?? 'rate limit — try again later' },
      { status: 429, headers: NO_STORE },
    )
  }

  return Response.json(
    { ok: false, error: sent.error ?? 'Telegram send failed' },
    { status: 502, headers: NO_STORE },
  )
}
