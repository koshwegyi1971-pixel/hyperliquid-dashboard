/**
 * Shared Entry READY notify helpers (safe for client + server).
 * Dedup key + Telegram body — no sessionStorage, no secrets.
 */

import type { Direction } from '../data/types'
import type { Confirm15mResult } from './confirm15m'

/** Dedup key: one notify per official closed 1H window + direction + entry. */
export function readyNotifyKey(args: {
  openTimeMs: number
  direction: Direction
  entry: number
}): string {
  return `${args.openTimeMs}:${args.direction}:${args.entry.toFixed(4)}`
}

export interface EntryReadyTelegramArgs {
  direction: Direction
  entry: number
  stopLoss: number
  takeProfit: number
  conviction: number
  closeWindowLabel: string
  tradeSetup: string
  execution: string
  confirmSummary: string
}

export function formatEntryReadyTelegramText(
  args: EntryReadyTelegramArgs,
): string {
  const lines = [
    'SOL 1H Desk — Entry READY',
    `Direction: ${args.direction}`,
    `Window: ${args.closeWindowLabel}`,
    `Entry: ${args.entry}`,
    `SL: ${args.stopLoss}`,
    `TP: ${args.takeProfit}`,
    `Conviction: ${args.conviction}/100`,
    `Trade Setup: ${args.tradeSetup} · Execution: ${args.execution}`,
    `15M confirm: ${args.confirmSummary}`,
    'Live-only · no orders placed',
  ]
  return lines.join('\n')
}

/** Convenience when a full Confirm15mResult is on hand. */
export function formatEntryReadyFromConfirm(
  args: Omit<EntryReadyTelegramArgs, 'confirmSummary'> & {
    confirm: Confirm15mResult
  },
): string {
  return formatEntryReadyTelegramText({
    ...args,
    confirmSummary: args.confirm.summary,
  })
}
