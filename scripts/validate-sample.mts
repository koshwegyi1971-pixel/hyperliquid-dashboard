/**
 * Lock the 4H SMC + 1H TA stack against the 5 Dec 2026 morning fixture.
 *
 * Justification: the prior lock (1H closed 11:30–12:30 MMT Entry 57.006 /
 * SL 58.7349 / TP 51.969 / Conv 32) treated 1H close as Official Entry, which
 * glued spot to Entry. Ko Shwe approved redesign — Official Entry/SL/TP from
 * closed 4H SMC; 1H TA confirms only. This fixture freezes the 06:30–10:30 MMT
 * 4H pack as of ~12:35 MMT 5 Dec (after the old 1H sample bar closed).
 */
import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const nowMs = Date.UTC(2026, 11, 5, 6, 5, 0) // ~12:35 MMT 5 Dec
const [rows4h, rows1h, funding, live] = await Promise.all([
  fetchSol4hCandles(),
  fetchSol1hCandles(920),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= nowMs)
const upto1 = rows1h.filter((r) => r.t + 3600_000 <= nowMs)
if (upto4.length < 220) throw new Error('4H series too short for fixture')
if (upto1.length < 220) throw new Error('1H series too short for fixture')

const pack = computeOfficialPack({
  candles4h: upto4,
  candles1h: upto1,
  nowMs,
  fundingHistory: funding,
  openInterest: live.openInterest,
  httpSkewSeconds: 5,
})

const expected = {
  entry: 59.932,
  sl: 62.8627,
  tp: 51.969,
  inv: 62.509,
  setup: 'WAIT',
  conf: 'CONFIRMED',
  exec: 'WAIT',
  dir: 'Short',
  conviction: 36,
  openTimeMs: Date.UTC(2026, 11, 5, 0, 0, 0),
  fourHClose: 56.238,
}

const checks: string[] = []
const near = (a: number, b: number, eps = 1e-4) => Math.abs(a - b) <= eps
if (!near(pack.official.entry, expected.entry))
  checks.push(`entry ${pack.official.entry} ≠ ${expected.entry}`)
if (!near(pack.official.stopLoss, expected.sl))
  checks.push(`sl ${pack.official.stopLoss} ≠ ${expected.sl}`)
if (!near(pack.official.takeProfit, expected.tp))
  checks.push(`tp ${pack.official.takeProfit} ≠ ${expected.tp}`)
if (!near(pack.smc.invalidationExtreme, expected.inv))
  checks.push(`inv ${pack.smc.invalidationExtreme} ≠ ${expected.inv}`)
if (pack.official.tradeSetup !== expected.setup)
  checks.push(`setup ${pack.official.tradeSetup}`)
if (pack.official.confirmation !== expected.conf)
  checks.push(`conf ${pack.official.confirmation}`)
if (pack.official.execution !== expected.exec)
  checks.push(`exec ${pack.official.execution}`)
if (pack.official.direction !== expected.dir)
  checks.push(`dir ${pack.official.direction}`)
if (pack.official.conviction !== expected.conviction)
  checks.push(`conviction ${pack.official.conviction} ≠ ${expected.conviction}`)
if (pack.closeWindow.openTimeMs !== expected.openTimeMs)
  checks.push(`openTimeMs ${pack.closeWindow.openTimeMs}`)
if (!near(pack.candle.close, expected.fourHClose))
  checks.push(`4H close ${pack.candle.close} ≠ ${expected.fourHClose}`)
if (pack.official.gates?.ta1hOk)
  checks.push('gates.ta1hOk should be false on WAIT sample (vol)')
if (pack.official.gates?.entrySource !== '4H SMC')
  checks.push('entrySource must be 4H SMC')
if (pack.official.confirmation === 'CONFIRMED' && pack.official.execution === 'READY')
  checks.push('CONFIRMED must not imply READY')
if (!pack.fourH.available)
  checks.push('fourH.available should be true')
if (!String(pack.official.gates?.entrySourceReason ?? '').includes('FVG'))
  checks.push('expected structural FVG Entry source')

// Distance justification vs retired 1H Entry 57.006 at same wall clock
const old1hEntry = 57.006
const distNew = Math.abs(pack.official.entry - pack.candle.close)
const distOldStyle = Math.abs(old1hEntry - 57.006) // glued to close
if (!(distNew > 2))
  checks.push(`expected 4H Entry farther from 4H close than ~2 (got ${distNew})`)

console.log(
  JSON.stringify(
    {
      window: pack.closeWindow,
      official: pack.official,
      inv: pack.smc.invalidationExtreme,
      fvg: pack.smc.unusedFvg,
      location: pack.smc.location,
      gates: pack.official.gates,
      expected,
      distanceNote: {
        fourHClose: pack.candle.close,
        fourHEntry: pack.official.entry,
        entryMinusClose: pack.official.entry - pack.candle.close,
        retired1hEntry: old1hEntry,
        retiredGluedDistance: distOldStyle,
      },
      ok: checks.length === 0,
      failures: checks,
    },
    null,
    2,
  ),
)

if (checks.length) {
  process.exitCode = 1
}
