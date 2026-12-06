/**
 * Background Entry READY cron — evaluates 30M SMC + 1H TA + 4H bias + 15M gates
 * server-side and sends Telegram without a browser tab open.
 *
 * Trigger: vercel.json crons (every 2 minutes) OR any scheduler that POSTs/GETs
 * this path with Authorization: Bearer $CRON_SECRET.
 * Private apps behind the Cursor gate also need x-cursor-app-token for external callers.
 */

import { authorizeCron, cronSecretConfigured } from '../../_lib/cronAuth'
import { sendTelegramMessage, secretsConfigured } from '../../_lib/telegram'
import { runEntryReadyJob } from '../../../src/lib/entryReadyJob'

const NO_STORE = { 'cache-control': 'no-store' } as const

async function handleCron(request: Request): Promise<Response> {
  if (!cronSecretConfigured()) {
    return Response.json(
      {
        ok: false,
        error:
          'CRON_SECRET not bound. Add it in Apps secrets, then republish. Platform cron and external schedulers must send Authorization: Bearer <CRON_SECRET>.',
      },
      { status: 503, headers: NO_STORE },
    )
  }

  if (!authorizeCron(request)) {
    return Response.json(
      { ok: false, error: 'unauthorized' },
      { status: 401, headers: NO_STORE },
    )
  }

  const telegramReady = secretsConfigured() != null
  const result = await runEntryReadyJob({
    send: telegramReady ? sendTelegramMessage : undefined,
  })

  const status =
    result.reason === 'compute-error' || result.reason === 'telegram-error'
      ? 502
      : result.reason === 'rate-limit'
        ? 429
        : result.reason === 'not-configured' && !telegramReady
          ? 503
          : 200

  return Response.json(
    {
      ok: result.ok,
      source: 'cron',
      notified: result.notified,
      reason: result.reason,
      tradeSetup: result.tradeSetup,
      execution: result.execution,
      confirmation: result.confirmation,
      confirmOk: result.confirmOk,
      confirmSummary: result.confirmSummary,
      dedupeKey: result.dedupeKey,
      openTimeMs: result.openTimeMs,
      direction: result.direction,
      entry: result.entry,
      detail: result.detail,
      telegramConfigured: telegramReady,
      // Never echo secret names' values — only whether bound.
      secrets: {
        telegram: telegramReady,
        cron: true,
      },
    },
    { status, headers: NO_STORE },
  )
}

export async function GET(request: Request) {
  return handleCron(request)
}

export async function POST(request: Request) {
  return handleCron(request)
}
