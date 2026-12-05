/**
 * Entry READY Telegram notify — server-only.
 * Reads TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID from bound app secrets.
 * Never expose these to the Vite client bundle (no VITE_ prefix).
 */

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

const recentKeys = new Map<string, number>()
const RATE_WINDOW_MS = 60 * 60 * 1000
const RATE_MAX = 20
const recentSends: number[] = []

function secretsConfigured(): { token: string; chatId: string } | null {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim()
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? '').trim()
  if (!token || !chatId) return null
  return { token, chatId }
}

function pruneDedupe(now: number) {
  for (const [k, t] of recentKeys) {
    if (now - t > 48 * 60 * 60 * 1000) recentKeys.delete(k)
  }
}

function withinRateLimit(now: number): boolean {
  while (recentSends.length && now - recentSends[0] > RATE_WINDOW_MS) {
    recentSends.shift()
  }
  return recentSends.length < RATE_MAX
}

export async function GET() {
  const configured = secretsConfigured() != null
  return Response.json(
    {
      ok: true,
      channel: 'telegram',
      telegramConfigured: configured,
      secrets: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
      note: configured
        ? 'Telegram notify ready'
        : 'Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Apps secrets, then republish',
    },
    { headers: { 'cache-control': 'no-store' } },
  )
}

export async function POST(request: Request) {
  const configured = secretsConfigured()
  if (!configured) {
    return Response.json(
      {
        ok: false,
        reason: 'not-configured',
        error:
          'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not bound. In-app alert log still works.',
      },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    )
  }

  let body: NotifyBody
  try {
    body = (await request.json()) as NotifyBody
  } catch {
    return Response.json(
      { ok: false, error: 'invalid JSON body' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  // Only Entry READY payloads — CONFIRMED alone must never reach here from the client,
  // but reject non-READY execution for defense in depth.
  if (body.kind !== 'entry-ready') {
    return Response.json(
      { ok: false, error: 'kind must be entry-ready' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }
  if (body.execution !== 'READY' || body.tradeSetup !== 'READY') {
    return Response.json(
      {
        ok: false,
        error: 'notify requires Trade Setup READY and Execution READY',
      },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text || text.length > 3500) {
    return Response.json(
      { ok: false, error: 'text required (max 3500 chars)' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  const now = Date.now()
  pruneDedupe(now)

  const dedupeKey =
    typeof body.dedupeKey === 'string' && body.dedupeKey.length > 0
      ? body.dedupeKey.slice(0, 200)
      : null
  if (dedupeKey && recentKeys.has(dedupeKey)) {
    return Response.json(
      { ok: false, reason: 'deduped', channel: 'telegram' },
      { status: 409, headers: { 'cache-control': 'no-store' } },
    )
  }

  if (!withinRateLimit(now)) {
    return Response.json(
      { ok: false, error: 'rate limit — try again later' },
      { status: 429, headers: { 'cache-control': 'no-store' } },
    )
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
    return Response.json(
      {
        ok: false,
        error: tgJson.description ?? `Telegram HTTP ${tgRes.status}`,
      },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    )
  }

  recentSends.push(now)
  if (dedupeKey) recentKeys.set(dedupeKey, now)

  return Response.json(
    { ok: true, channel: 'telegram' },
    { headers: { 'cache-control': 'no-store' } },
  )
}
