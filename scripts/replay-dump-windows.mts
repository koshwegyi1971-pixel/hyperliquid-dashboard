/**
 * Replay the diagnosis dump windows (04:30–05:30 and 18:30–19:30 MMT on
 * 5 Dec 2026) through computeOfficialPack and report Trade Setup / model.
 * Times are Asia/Rangoon; open times are UTC hour starts.
 */
import { computeOfficialPack } from '../src/lib/deskEngine.ts'
import {
  fetchSol1hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
} from '../src/lib/hyperliquid.ts'
import { analyzeSmc, classifyEntryModel, bosAgeBars } from '../src/lib/smc.ts'
import { atr, sma } from '../src/lib/indicators.ts'

/** 1H open times (UTC) for the closed windows named in the diagnosis. */
const WINDOWS = [
  {
    label: '04:30–05:30 MMT',
    openUtc: Date.UTC(2026, 11, 4, 22, 0, 0), // 5 Dec 04:30 MMT = 4 Dec 22:00 UTC
  },
  {
    label: '18:30–19:30 MMT',
    openUtc: Date.UTC(2026, 11, 5, 12, 0, 0), // 5 Dec 18:30 MMT = 5 Dec 12:00 UTC
  },
]

const rows = await fetchSol1hCandles(920)
const funding = await fetchSolFundingHistory(48)
const live = await fetchSolLiveContext()

const out = []
for (const w of WINDOWS) {
  const idx = rows.findIndex((r) => r.t === w.openUtc)
  if (idx < 0) {
    out.push({ label: w.label, error: 'bar missing', openUtc: w.openUtc })
    continue
  }
  const upto = rows.slice(0, idx + 1)
  const pack = computeOfficialPack({
    candles: upto,
    nowMs: w.openUtc + 3600_000 + 5 * 60_000,
    fundingHistory: funding,
    openInterest: live.openInterest,
    httpSkewSeconds: live.httpSkewSeconds ?? 5,
  })
  const series = upto.map((c) => ({
    t: c.t,
    o: c.o,
    h: c.h,
    l: c.l,
    c: c.c,
    v: c.v,
  }))
  const smc = analyzeSmc(series)
  const volumes = series.map((b) => b.v)
  const volSma = sma(volumes, 20)[series.length - 1]
  const volRatio = volSma && volSma > 0 ? volumes[series.length - 1] / volSma : 0
  const model = classifyEntryModel(series, smc, volRatio)
  const bar = series[series.length - 1]
  const a = atr(series, 14)[series.length - 1]
  const body = Math.abs(bar.c - bar.o)
  const range = bar.h - bar.l
  out.push({
    label: w.label,
    openUtc: w.openUtc,
    ohlc: { o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: bar.v },
    body,
    range,
    bodyRange: range > 0 ? body / range : null,
    atr14: a,
    rangeOverAtr: a && a > 0 ? range / a : null,
    bodyOverAtr: a && a > 0 ? body / a : null,
    volRatio,
    displacement: smc.displacement
      ? {
          age: series.length - 1 - smc.displacement.index,
          time: smc.displacement.time,
          range: smc.displacement.range,
          body: smc.displacement.body,
          direction: smc.displacement.direction,
        }
      : null,
    lastBearishBosAge: bosAgeBars(series, smc.lastBearishBos),
    location: smc.location,
    entryModel: {
      tradeSetup: model.tradeSetup,
      entryMode: model.entryMode,
      modelComplete: model.gates.modelComplete,
      modelLabel: model.gates.modelLabel,
      forbidRetracementShort: model.forbidRetracementShort,
      reason: model.reason,
    },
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
      gates: pack.official.gates,
      waitReasons: pack.official.gates?.waitReasons ?? null,
    },
  })
}

const readyOfficial = out.filter((r) => r.official?.tradeSetup === 'READY').length
const readyModel = out.filter((r) => r.entryModel?.tradeSetup === 'READY').length

console.log(
  JSON.stringify(
    {
      timezone: 'Asia/Rangoon',
      windows: out,
      summary: {
        dumpWindows: out.length,
        entryModelReady: readyModel,
        officialTradeSetupReady: readyOfficial,
        note: 'Official Trade Setup READY still requires model + net R:R ≥ 1:2 + structure/chase gates. Confirmation CONFIRMED ≠ Execution READY.',
      },
    },
    null,
    2,
  ),
)
