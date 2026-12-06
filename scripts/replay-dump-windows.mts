/**
 * Replay diagnosis dump wall-clocks through the 4H SMC + 1H TA stack.
 * Also prints a distance comparison vs retired 1H-close Entry style.
 * Times are Asia/Rangoon.
 */
import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'
import { analyzeSmc } from '../src/lib/smc.ts'
import { roundN } from '../src/lib/indicators.ts'

const WINDOWS = [
  {
    label: 'after 04:30–05:30 MMT dump (05:35 MMT)',
    nowMs: Date.UTC(2026, 11, 4, 23, 5, 0), // 5 Dec 05:35 MMT
  },
  {
    label: 'old 1H sample wall (~12:35 MMT)',
    nowMs: Date.UTC(2026, 11, 5, 6, 5, 0),
  },
  {
    label: 'after 18:30–19:30 MMT dump (19:35 MMT)',
    nowMs: Date.UTC(2026, 11, 5, 13, 5, 0),
  },
]

const [rows4h, rows1h, funding, live] = await Promise.all([
  fetchSol4hCandles(),
  fetchSol1hCandles(920),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

const out = []
for (const w of WINDOWS) {
  const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= w.nowMs)
  const upto1 = rows1h.filter((r) => r.t + 3600_000 <= w.nowMs)
  if (upto4.length < 220 || upto1.length < 220) {
    out.push({ label: w.label, error: 'insufficient history', nowMs: w.nowMs })
    continue
  }
  const pack = computeOfficialPack({
    candles4h: upto4,
    candles1h: upto1,
    nowMs: w.nowMs,
    fundingHistory: funding,
    openInterest: live.openInterest,
    httpSkewSeconds: 5,
  })

  // Retired 1H-close Entry style for distance compare
  const series1h = upto1.length > 840 ? upto1.slice(-840) : upto1
  const smc1 = analyzeSmc(series1h)
  const oldEntry = roundN(series1h[series1h.length - 1].c, 4)
  const refPx = series1h[series1h.length - 1].c

  out.push({
    label: w.label,
    nowMs: w.nowMs,
    fourHWindow: pack.closeWindow,
    fourHClose: pack.candle.close,
    official: {
      direction: pack.official.direction,
      entry: pack.official.entry,
      stopLoss: pack.official.stopLoss,
      takeProfit: pack.official.takeProfit,
      tradeSetup: pack.official.tradeSetup,
      execution: pack.official.execution,
      confirmation: pack.official.confirmation,
      conviction: pack.official.conviction,
      netRR: pack.official.netRR,
      entrySource: pack.official.gates?.entrySourceReason,
      ta1hOk: pack.official.gates?.ta1hOk,
      waitReasons: pack.official.gates?.waitReasons ?? [],
    },
    distance: {
      refClose1h: refPx,
      old1hStyleEntry: oldEntry,
      oldDistFromClose: Math.abs(oldEntry - refPx),
      new4hEntry: pack.official.entry,
      newDistFrom1hClose: Math.abs(pack.official.entry - refPx),
      newDistFrom4hClose: Math.abs(pack.official.entry - pack.candle.close),
      old1hDirection: smc1.direction,
    },
  })
}

console.log(
  JSON.stringify(
    {
      timezone: 'Asia/Rangoon',
      stack: '4H SMC Entry/SL/TP + 1H TA confirm (+ 15M unchanged at notify)',
      windows: out,
      summary: {
        note: 'CONFIRMED ≠ READY. READY needs 4H structure + 1H TA PASS + net R:R ≥ 1:2 + not mid-range chase.',
      },
    },
    null,
    2,
  ),
)
