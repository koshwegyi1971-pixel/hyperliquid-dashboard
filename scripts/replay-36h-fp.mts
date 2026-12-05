/**
 * 36 closed-1H false-positive scan vs the diagnosis window ending at the
 * 18:30–19:30 MMT dump on 5 Dec 2026 (Asia/Rangoon).
 */
import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'
import { analyzeSmc, classifyEntryModel } from '../src/lib/smc.ts'
import { sma } from '../src/lib/indicators.ts'

const endOpen = Date.UTC(2026, 11, 5, 12, 0, 0) // 18:30–19:30 MMT
const rows = await fetchSol1hCandles(920)
const endIdx = rows.findIndex((r) => r.t === endOpen)
if (endIdx < 0) throw new Error('end bar missing')
const funding = await fetchSolFundingHistory(48)
const live = await fetchSolLiveContext()

const startIdx = endIdx - 35
const hits: unknown[] = []
let modelReady = 0
let officialReady = 0

for (let idx = startIdx; idx <= endIdx; idx++) {
  const upto = rows.slice(0, idx + 1)
  const series = upto.map((c) => ({
    t: c.t,
    o: c.o,
    h: c.h,
    l: c.l,
    c: c.c,
    v: c.v,
  }))
  const volSma = sma(
    series.map((b) => b.v),
    20,
  )[series.length - 1]
  const volRatio =
    volSma && volSma > 0 ? series[series.length - 1].v / volSma : 0
  const smc = analyzeSmc(series)
  const model = classifyEntryModel(series, smc, volRatio)
  const pack = computeOfficialPack({
    candles: upto,
    nowMs: rows[idx].t + 3600_000 + 5 * 60_000,
    fundingHistory: funding,
    openInterest: live.openInterest,
    httpSkewSeconds: 5,
  })
  if (model.tradeSetup === 'READY') modelReady += 1
  if (pack.official.tradeSetup === 'READY') officialReady += 1
  if (model.tradeSetup === 'READY' || pack.official.tradeSetup === 'READY') {
    hits.push({
      window: pack.closeWindow.mmtLabel,
      entryMode: model.entryMode,
      modelReady: model.tradeSetup === 'READY',
      officialReady: pack.official.tradeSetup === 'READY',
      netRR: pack.official.netRR,
      location: smc.location,
      waitReasons: pack.official.gates?.waitReasons ?? [],
    })
  }
}

console.log(
  JSON.stringify(
    {
      timezone: 'Asia/Rangoon',
      bars: 36,
      entryModelReady: modelReady,
      officialTradeSetupReady: officialReady,
      hits,
    },
    null,
    2,
  ),
)
