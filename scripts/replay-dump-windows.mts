/**
 * Replay recent wall-clocks through the 30M SMC + 1H TA + 4H bias stack.
 */
import { analyzeSmc } from '../src/lib/smc.ts'
import { computeOfficialPack, TF_30M_MS } from '../src/lib/deskEngine.ts'
import { roundN } from '../src/lib/indicators.ts'
import {
  fetchSol1hCandles,
  fetchSol30mCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const now = Date.now()
const windows = [
  { label: 'now', nowMs: now },
  { label: '−1H', nowMs: now - 3600_000 },
  { label: '−2H', nowMs: now - 2 * 3600_000 },
]

const [rows30m, rows1h, rows4h, funding, live] = await Promise.all([
  fetchSol30mCandles(),
  fetchSol1hCandles(920),
  fetchSol4hCandles(),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

for (const w of windows) {
  const upto30 = rows30m.filter((r) => r.t + TF_30M_MS <= w.nowMs)
  const upto1 = rows1h.filter((r) => r.t + 3600_000 <= w.nowMs)
  const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= w.nowMs)
  if (upto30.length < 220 || upto1.length < 220) {
    console.log(JSON.stringify({ label: w.label, skip: 'insufficient bars' }))
    continue
  }

  const pack = computeOfficialPack({
    candles30m: upto30,
    candles1h: upto1,
    candles4h: upto4,
    nowMs: w.nowMs,
    fundingHistory: funding,
    openInterest: live.openInterest,
  })

  const series1h = upto1.length > 840 ? upto1.slice(-840) : upto1
  const smc1 = analyzeSmc(series1h)
  const refPx = series1h[series1h.length - 1].c
  const oldEntry = roundN(refPx, 4)

  console.log(
    JSON.stringify(
      {
        label: w.label,
        window: pack.closeWindow.mmtLabel,
        direction: pack.official.direction,
        entry: pack.official.entry,
        setup: pack.official.tradeSetup,
        ta1hOk: pack.official.gates?.ta1hOk,
        bias4hOk: pack.official.gates?.bias4hOk,
        entrySource: pack.official.gates?.entrySource,
        refClose1h: refPx,
        glued1hStyleEntry: oldEntry,
        new30mEntry: pack.official.entry,
        distFrom1hClose: Math.abs(pack.official.entry - refPx),
        distFrom30mClose: Math.abs(pack.official.entry - pack.candle.close),
        old1hDirection: smc1.direction,
        stack: '30M SMC Entry/SL/TP + 1H TA confirm + 4H bias (+ 15M at notify)',
        note: 'CONFIRMED ≠ READY. READY needs 30M structure + 1H TA PASS + 4H bias + net R:R ≥ 1:2 + not mid-range chase.',
      },
      null,
      2,
    ),
  )
}
