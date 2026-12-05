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
}

console.log(
  JSON.stringify(
    {
      window: pack.closeWindow,
      official: pack.official,
      inv: pack.smc.invalidationExtreme,
      tpSwing: pack.smc.swingLowTp,
      fvg: pack.smc.unusedFvg,
      location: pack.smc.location,
      ta: {
        alignment: pack.classicTa.alignment,
        ema9: pack.classicTa.ema9,
        atr: pack.candle.atr14,
        buffer: pack.candle.atrBuffer025,
        stoch: [pack.classicTa.stochK, pack.classicTa.stochD],
        bb: [
          pack.classicTa.bbMid,
          pack.classicTa.bbUpper,
          pack.classicTa.bbLower,
          pack.classicTa.pctB,
        ],
      },
      expected,
      deltas: {
        entry: pack.official.entry - expected.entry,
        sl: pack.official.stopLoss - expected.sl,
        tp: pack.official.takeProfit - expected.tp,
        inv: pack.smc.invalidationExtreme - expected.inv,
      },
    },
    null,
    2,
  ),
)
