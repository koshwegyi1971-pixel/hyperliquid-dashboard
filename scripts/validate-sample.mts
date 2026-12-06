/**
 * Smoke-lock the SOL 15M Desk stack: 30M SMC Entry/SL/TP + 1H TA confirm +
 * optional 4H bias. Does not freeze absolute prices (live market moves);
 * asserts hierarchy, gate shape, and CONFIRMED ≠ READY.
 */
import { computeOfficialPack, TF_30M_MS } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSol30mCandles,
  fetchSol4hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'

const nowMs = Date.now()
const [rows30m, rows1h, rows4h, funding, live] = await Promise.all([
  fetchSol30mCandles(),
  fetchSol1hCandles(920),
  fetchSol4hCandles(),
  fetchSolFundingHistory(72),
  fetchSolLiveContext(),
])

const upto30 = rows30m.filter((r) => r.t + TF_30M_MS <= nowMs)
const upto1 = rows1h.filter((r) => r.t + 3600_000 <= nowMs)
const upto4 = rows4h.filter((r) => r.t + 4 * 3600_000 <= nowMs)
if (upto30.length < 220) throw new Error('30M series too short')
if (upto1.length < 220) throw new Error('1H series too short')

const pack = computeOfficialPack({
  candles30m: upto30,
  candles1h: upto1,
  candles4h: upto4,
  nowMs,
  fundingHistory: funding,
  openInterest: live.openInterest,
  httpSkewSeconds: 5,
})

const checks: string[] = []
if (pack.official.gates?.entrySource !== '30M SMC') {
  checks.push(`entrySource must be 30M SMC (got ${pack.official.gates?.entrySource})`)
}
if (!pack.closeWindow.mmtLabel.includes('–')) {
  checks.push('close window label missing')
}
if (typeof pack.official.gates?.ta1hOk !== 'boolean') {
  checks.push('gates.ta1hOk required')
}
if (typeof pack.official.gates?.bias4hOk !== 'boolean') {
  checks.push('gates.bias4hOk required')
}
if (!pack.official.gates?.bias4h?.summary) {
  checks.push('gates.bias4h.summary required')
}
if (
  pack.official.confirmation === 'CONFIRMED' &&
  pack.official.execution === 'READY' &&
  pack.official.tradeSetup !== 'READY'
) {
  checks.push('Execution READY without Trade Setup READY')
}
if (
  pack.official.confirmation === 'CONFIRMED' &&
  pack.official.tradeSetup === 'WAIT' &&
  pack.official.execution === 'READY'
) {
  checks.push('CONFIRMED must not imply READY')
}
if (!pack.official.gates?.ta1hOk && pack.official.tradeSetup === 'READY') {
  checks.push('1H conflict must block READY')
}
if (pack.official.gates?.bias4hOk === false && pack.official.tradeSetup === 'READY') {
  checks.push('4H bias conflict must block READY')
}
if (!(pack.official.entry > 0 && pack.official.stopLoss > 0 && pack.official.takeProfit > 0)) {
  checks.push('Entry/SL/TP must be positive')
}
if (pack.dataQuality.bars < 220) {
  checks.push('need ≥220 closed 30M bars in pack')
}

console.log(
  JSON.stringify(
    {
      window: pack.closeWindow,
      direction: pack.official.direction,
      entry: pack.official.entry,
      stopLoss: pack.official.stopLoss,
      takeProfit: pack.official.takeProfit,
      tradeSetup: pack.official.tradeSetup,
      confirmation: pack.official.confirmation,
      execution: pack.official.execution,
      gates: {
        entrySource: pack.official.gates?.entrySource,
        ta1hOk: pack.official.gates?.ta1hOk,
        bias4hOk: pack.official.gates?.bias4hOk,
        bias4h: pack.official.gates?.bias4h,
        waitReasons: pack.official.gates?.waitReasons,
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
