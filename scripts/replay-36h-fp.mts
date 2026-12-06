/**
 * 36 closed-1H false-positive scan vs the diagnosis window, using the
 * 4H SMC + 1H TA stack (recomputed at each 1H close wall-clock).
 */
import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const endOpen = Date.UTC(2026, 11, 5, 12, 0, 0) // 18:30 MMT 5 Dec 1H open
const [rows4h, rows1h, funding, live] = await Promise.all([
  fetchSol4hCandles(),
  fetchSol1hCandles(920),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

const endIdx = rows1h.findIndex((r) => r.t === endOpen)
if (endIdx < 0) throw new Error('end bar missing')

const startIdx = Math.max(0, endIdx - 35)
const rows = []
let readyCount = 0
for (let i = startIdx; i <= endIdx; i++) {
  const nowMs = rows1h[i].t + 3600_000 + 60_000
  const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= nowMs)
  const upto1 = rows1h.slice(0, i + 1)
  if (upto4.length < 220 || upto1.length < 220) continue
  const pack = computeOfficialPack({
    candles4h: upto4,
    candles1h: upto1,
    nowMs,
    fundingHistory: funding,
    openInterest: live.openInterest,
    httpSkewSeconds: 5,
  })
  if (pack.official.tradeSetup === 'READY') readyCount++
  rows.push({
    openTimeMs: rows1h[i].t,
    close: rows1h[i].c,
    fourHWindow: pack.closeWindow.mmtLabel,
    direction: pack.official.direction,
    entry: pack.official.entry,
    tradeSetup: pack.official.tradeSetup,
    execution: pack.official.execution,
    ta1hOk: pack.official.gates?.ta1hOk ?? false,
    netRR: pack.official.netRR,
    waitReasons: pack.official.gates?.waitReasons ?? [],
  })
}

console.log(
  JSON.stringify(
    {
      timezone: 'Asia/Rangoon',
      bars: rows.length,
      tradeSetupReady: readyCount,
      sample: rows.slice(-8),
      note: '4H SMC stack — READY requires 1H TA PASS + R:R + 4H structure (not 1H Entry Model).',
    },
    null,
    2,
  ),
)
