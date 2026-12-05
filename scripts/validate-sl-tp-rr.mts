/**
 * Unit checks for displacement-session Official SL/TP selection.
 * Keeps default post-sweep path for stale displacement (sample lock safe).
 */
import assert from 'node:assert/strict'
import type { Bar } from '../src/lib/indicators.ts'
import { pickOfficialShortLevels } from '../src/lib/officialLevels.ts'
import { TAKER_FEE, TICK } from '../src/lib/deskEngine.ts'

function bar(
  t: number,
  o: number,
  h: number,
  l: number,
  c: number,
  v = 1000,
): Bar {
  return { t, o, h, l, c, v }
}

function seriesFrom(tail: Bar[], pad = 80): Bar[] {
  const HOUR = 3_600_000
  const start = tail[0]?.t ?? Date.UTC(2026, 11, 1)
  const out: Bar[] = []
  let px = 70
  for (let i = 0; i < pad; i++) {
    const t = start - (pad - i) * HOUR
    const o = px
    const c = px + ((i % 5) - 2) * 0.05
    const h = Math.max(o, c) + 0.2
    const l = Math.min(o, c) - 0.2
    out.push(bar(t, o, h, l, c, 50_000 + i * 100))
    px = c
  }
  return [...out, ...tail]
}

function shortNetRR(entry: number, sl: number, tp: number): number {
  const feeE = entry * TAKER_FEE
  const feeSl = sl * TAKER_FEE
  const feeTp = tp * TAKER_FEE
  const risk = sl - entry + feeE + feeSl
  const reward = entry - tp - feeE - feeTp
  return risk > 0 ? reward / risk : 0
}

let failures = 0
function check(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok  ${name}`)
  } catch (err) {
    failures += 1
    console.error(`FAIL ${name}`)
    console.error(err)
  }
}

check('stale displacement keeps default post-sweep SL/TP', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 11)
  const closeBar = bar(t0, 57.0, 57.2, 56.8, 57.006, 80_000)
  const bars = seriesFrom([closeBar], 60)
  const pick = pickOfficialShortLevels({
    entry: 57.006,
    atr14: 1.85,
    atrBuffer: 0.25 * 1.85,
    defaultInv: 58.243,
    defaultTp: 51.969,
    series: bars,
    displacement: {
      index: bars.length - 8,
      time: t0 - 7 * HOUR,
      direction: 'Short',
      range: 8.5,
      body: 4.2,
    },
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  assert.ok(pick.reason.includes('default'))
  assert.ok(Math.abs(pick.takeProfit - 51.969) < 1e-6)
  assert.ok(pick.stopLoss > 58.243)
})

check('04:30-class extreme dump clears net R:R ≥ 2 with tighter SL or farther TP', () => {
  const t0 = Date.UTC(2026, 11, 4, 22)
  const dump = bar(t0, 60.684, 61.15, 52.615, 56.493, 2_600_000)
  const bars = seriesFrom([dump], 60)
  const atr14 = 1.867
  const pick = pickOfficialShortLevels({
    entry: 56.493,
    atr14,
    atrBuffer: 0.25 * atr14,
    defaultInv: 61.15,
    defaultTp: 52.615,
    series: bars,
    displacement: {
      index: bars.length - 1,
      time: dump.t,
      direction: 'Short',
      range: dump.h - dump.l,
      body: Math.abs(dump.c - dump.o),
    },
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  const rr = shortNetRR(56.493, pick.stopLoss, pick.takeProfit)
  assert.ok(rr >= 2, `expected RR≥2 got ${rr} via ${pick.reason}`)
  assert.ok(pick.stopLoss > 56.493)
  assert.ok(pick.takeProfit < 56.493)
  assert.ok(pick.reason.includes('disp-session'))
  // Should be tighter than raw post-sweep SL when possible
  const wideSl = 61.15 + 0.25 * atr14
  assert.ok(
    pick.stopLoss <= wideSl + 1e-6 || pick.takeProfit < 52.615 - 1e-6,
    'must tighten SL or extend TP vs collapsed defaults',
  )
})

check('18:30-class continuation dump clears net R:R ≥ 2 after soft displacement', () => {
  const t0 = Date.UTC(2026, 11, 5, 12)
  const dump = bar(t0, 56.394, 56.394, 53.578, 53.939, 570_000)
  const bars = seriesFrom([dump], 60)
  const atr14 = 1.799
  const pick = pickOfficialShortLevels({
    entry: 53.939,
    atr14,
    atrBuffer: 0.25 * atr14,
    defaultInv: 58.243,
    defaultTp: 51.969,
    series: bars,
    displacement: {
      index: bars.length - 1,
      time: dump.t,
      direction: 'Short',
      range: dump.h - dump.l,
      body: Math.abs(dump.c - dump.o),
    },
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  const rr = shortNetRR(53.939, pick.stopLoss, pick.takeProfit)
  assert.ok(rr >= 2, `expected RR≥2 got ${rr} via ${pick.reason}`)
  assert.ok(pick.reason.includes('disp-session'))
})

check('quiet bar without fresh displacement does not invent aggressive TP', () => {
  const t0 = Date.UTC(2026, 11, 5, 8)
  const quiet = bar(t0, 56.5, 56.7, 56.3, 56.4, 90_000)
  const bars = seriesFrom([quiet], 60)
  const pick = pickOfficialShortLevels({
    entry: 56.4,
    atr14: 1.8,
    atrBuffer: 0.45,
    defaultInv: 58.5,
    defaultTp: 52.0,
    series: bars,
    displacement: null,
    tick: TICK,
    takerFee: TAKER_FEE,
  })
  assert.ok(pick.reason.includes('default'))
  assert.ok(Math.abs(pick.takeProfit - 52.0) < 1e-4)
})

console.log(
  failures === 0 ? '\nAll SL/TP R:R checks passed.' : `\n${failures} failed.`,
)
if (failures) process.exitCode = 1
