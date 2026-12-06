/**
 * 36 closed-1H false-positive scan using the 30M SMC + 1H TA + 4H bias stack
 * (recomputed at each 1H close wall-clock).
 */
import { computeOfficialPack, TF_30M_MS } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSol30mCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const [rows30m, rows1h, rows4h, funding, live] = await Promise.all([
  fetchSol30mCandles(21 * 24),
  fetchSol1hCandles(920),
  fetchSol4hCandles(),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

const endIdx = rows1h.length - 2 // last closed-ish
const startIdx = Math.max(220, endIdx - 36)
const rows: unknown[] = []

for (let i = startIdx; i <= endIdx; i++) {
  const nowMs = rows1h[i].t + 3600_000 + 60_000
  const upto30 = rows30m.filter((r) => r.t + TF_30M_MS <= nowMs)
  const upto1 = rows1h.slice(0, i + 1)
  const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= nowMs)
  if (upto30.length < 220 || upto1.length < 220) continue

  const pack = computeOfficialPack({
    candles30m: upto30,
    candles1h: upto1,
    candles4h: upto4,
    nowMs,
    fundingHistory: funding,
    openInterest: live.openInterest,
  })

  rows.push({
    openTimeMs: rows1h[i].t,
    close: rows1h[i].c,
    direction: pack.official.direction,
    entry: pack.official.entry,
    tradeSetup: pack.official.tradeSetup,
    execution: pack.official.execution,
    ta1hOk: pack.official.gates?.ta1hOk ?? false,
    bias4hOk: pack.official.gates?.bias4hOk ?? false,
    netRR: pack.official.netRR,
    waitReasons: pack.official.gates?.waitReasons ?? [],
  })
}

const readyCount = rows.filter(
  (r) =>
    (r as { tradeSetup: string }).tradeSetup === 'READY' &&
    (r as { execution: string }).execution === 'READY',
).length

console.log(
  JSON.stringify(
    {
      scanned: rows.length,
      readyBoth: readyCount,
      note: '30M SMC stack — READY requires 1H TA PASS + 4H bias + R:R + 30M structure (not 1H Entry Model).',
      sample: rows.slice(-5),
    },
    null,
    2,
  ),
)
