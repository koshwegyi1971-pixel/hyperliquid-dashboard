import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const target = Date.UTC(2026, 11, 5, 5, 0, 0)
const rows = await fetchSol1hCandles(920)
const idx = rows.findIndex((r) => r.t === target)
if (idx < 0) throw new Error('sample bar missing')
const upto = rows.slice(0, idx + 1)
const funding = await fetchSolFundingHistory(48)
const live = await fetchSolLiveContext()
const pack = computeOfficialPack({
  candles: upto,
  nowMs: target + 3600_000 + 5 * 60_000,
  fundingHistory: funding,
  openInterest: live.openInterest,
  httpSkewSeconds: 5,
})

const expected = {
  entry: 57.006,
  sl: 58.7349,
  tp: 51.969,
  inv: 58.243,
  setup: 'WAIT',
  conf: 'CONFIRMED',
  exec: 'WAIT',
  dir: 'Short',
  conviction: 32,
}

const checks: string[] = []
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps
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
if (pack.official.gates?.modelComplete)
  checks.push('gates.modelComplete should be false on WAIT sample')
if (pack.official.confirmation === 'CONFIRMED' && pack.official.execution === 'READY')
  checks.push('CONFIRMED must not imply READY')
if (!String(pack.smc.unusedFvg).includes('58.243'))
  checks.push('unused FVG missing 58.243')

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
      deltas: {
        entry: pack.official.entry - expected.entry,
        sl: pack.official.stopLoss - expected.sl,
        tp: pack.official.takeProfit - expected.tp,
        inv: pack.smc.invalidationExtreme - expected.inv,
        conviction: pack.official.conviction - expected.conviction,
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
