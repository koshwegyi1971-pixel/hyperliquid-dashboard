/**
 * Unit checks for Entry Model loosenings (Momentum soften, most-recent
 * displacement, Breakout Retest Short in discount with fresh BOS).
 * Keeps FVG Retracement Short banned in discount; CONFIRMED ≠ READY is
 * enforced by deskEngine / validate-sample.
 */
import assert from 'node:assert/strict'
import type { Bar } from '../src/lib/indicators.ts'
import {
  analyzeSmc,
  bosAgeBars,
  classifyEntryModel,
  detectDisplacement,
  type SmcSnapshot,
} from '../src/lib/smc.ts'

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

/** Build a quiet baseline then append scenario bars (1H ms spacing). */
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

function stubSmc(partial: Partial<SmcSnapshot>): SmcSnapshot {
  return {
    direction: 'Short',
    swings: [],
    lastSwingHigh: null,
    lastSwingLow: null,
    invalidationExtreme: 62,
    takeProfitSwing: 50,
    dealingRange: { low: 50, high: 75, mid: 62.5, position: 0.2 },
    secondaryRange: null,
    location: 'discount',
    unusedBearishFvg: null,
    unusedBullishFvg: null,
    lastBearishBos: null,
    lastBullishBos: null,
    recentBearishBos: [],
    chochAgainstBias: false,
    wickThroughCeiling: false,
    displacement: null,
    consolidation: null,
    midRangeChase: false,
    structureSummary: 'stub',
    ...partial,
  }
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

// --- 1) detectDisplacement prefers most recent qualifying, not max range ---
check('detectDisplacement: most recent wins over larger stale bar', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 0)
  // Quiet pad → mega dump → smaller but still qualifying later dump
  const mega = bar(t0, 60, 61, 52, 56, 2_000_000) // huge range
  // Later dump still clears range≥2.2×ATR and body≥0.9×ATR after ATR expands
  const later = bar(t0 + HOUR * 3, 57, 57.5, 50.5, 51.2, 1_500_000)
  const bars = seriesFrom(
    [
      bar(t0 - HOUR, 60.5, 60.8, 60.2, 60.0, 100_000),
      mega,
      bar(t0 + HOUR, 56.1, 57.5, 55.8, 57.0, 200_000),
      bar(t0 + HOUR * 2, 57.0, 57.4, 56.5, 56.8, 150_000),
      later,
    ],
    40,
  )
  const d = detectDisplacement(bars)
  assert.ok(d, 'expected a displacement')
  assert.equal(d!.time, later.t, 'must pick later qualifying bar, not mega')
  assert.ok(d!.range < mega.h - mega.l, 'later range is smaller than mega')
})

// --- 2) Momentum soft body/range on extreme dump ---
check('Momentum: soft body/range when range≥3×ATR and vol≥2×', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 4)
  // Body/range ≈ 0.49 (<0.55) but extreme range + high vol
  const dump = bar(t0, 60.684, 61.15, 52.615, 56.493, 5_000_000)
  const bars = seriesFrom(
    [
      ...Array.from({ length: 20 }, (_, i) =>
        bar(t0 - (20 - i) * HOUR, 61 + i * 0.01, 61.4, 60.6, 61.1, 80_000),
      ),
      dump,
    ],
    60,
  )
  const smc = stubSmc({
    direction: 'Short',
    location: 'discount',
    displacement: {
      index: bars.length - 1,
      time: dump.t,
      direction: 'Short',
      range: dump.h - dump.l,
      body: Math.abs(dump.c - dump.o),
    },
    midRangeChase: false,
    chochAgainstBias: false,
  })
  // volVsSma20 high enough for extreme soften
  const result = classifyEntryModel(bars, smc, 3.5)
  assert.equal(result.entryMode, 'momentum')
  assert.equal(result.tradeSetup, 'READY')
  assert.equal(result.gates.modelComplete, true)
})

check('Momentum: weak candle still blocked (no extreme soften)', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 6)
  // Small range, body/range 0.5 — must stay WAIT
  const weak = bar(t0, 57.0, 57.4, 56.6, 56.8, 90_000)
  const bars = seriesFrom([weak], 60)
  const smc = stubSmc({
    direction: 'Short',
    location: 'equilibrium',
    dealingRange: { low: 50, high: 75, mid: 62.5, position: 0.5 },
    displacement: {
      index: bars.length - 1,
      time: weak.t,
      direction: 'Short',
      range: weak.h - weak.l,
      body: Math.abs(weak.c - weak.o),
    },
    midRangeChase: false,
    chochAgainstBias: false,
  })
  const result = classifyEntryModel(bars, smc, 1.2)
  assert.notEqual(result.entryMode, 'momentum')
  assert.equal(result.tradeSetup, 'WAIT')
})

// --- 3) Breakout Retest Short in discount only with fresh BOS ---
check('Breakout Retest Short: allowed in discount with fresh BOS', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 10)
  const bosTime = t0 - 2 * HOUR
  const bosLevel = 55.0
  const retest = bar(t0, 55.2, 55.4, 54.2, 54.4, 300_000)
  const bars = seriesFrom(
    [
      bar(bosTime, 56.0, 56.1, 54.8, 54.9, 200_000), // BOS close through 55
      bar(t0 - HOUR, 54.95, 55.1, 54.7, 54.85, 120_000),
      retest,
    ],
    60,
  )
  const bos = {
    level: bosLevel,
    time: bosTime,
    swingTime: bosTime - HOUR,
    label: 'bearish BOS through 55',
  }
  assert.equal(bosAgeBars(bars, bos), 2)
  assert.ok((bosAgeBars(bars, bos) ?? 0) >= 1)
  const smc = stubSmc({
    direction: 'Short',
    location: 'discount',
    lastBearishBos: bos,
    recentBearishBos: [bos],
    midRangeChase: false,
    chochAgainstBias: false,
    displacement: {
      index: bars.length - 4,
      time: bosTime - HOUR,
      direction: 'Short',
      range: 4,
      body: 3,
    },
  })
  const result = classifyEntryModel(bars, smc, 1.5)
  assert.equal(result.entryMode, 'breakout-retest')
  assert.equal(result.tradeSetup, 'READY')
  assert.equal(result.forbidRetracementShort, true)
})

check('Breakout Retest Short: same-bar BOS close-through is not a retest', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 18)
  const bosLevel = 55.0
  // Dump that first closes through 55 on this bar (BOS age 0) — breakout, not retest
  const dump = bar(t0, 56.4, 56.4, 53.5, 53.9, 500_000)
  const bars = seriesFrom([dump], 60)
  const bos = {
    level: bosLevel,
    time: dump.t,
    swingTime: dump.t - 4 * HOUR,
    label: 'bearish BOS through 55',
  }
  assert.equal(bosAgeBars(bars, bos), 0)
  const smc = stubSmc({
    direction: 'Short',
    location: 'discount',
    lastBearishBos: bos,
    recentBearishBos: [bos],
    midRangeChase: false,
    chochAgainstBias: false,
  })
  const result = classifyEntryModel(bars, smc, 1.5)
  assert.notEqual(result.entryMode, 'breakout-retest')
  assert.equal(result.tradeSetup, 'WAIT')
})

check('Breakout Retest Short: still blocked in discount with stale BOS', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 18)
  const bosTime = t0 - 20 * HOUR // age 20 > 8
  const bosLevel = 55.0
  const retest = bar(t0, 55.2, 55.4, 54.2, 54.4, 300_000)
  const mid: Bar[] = []
  for (let i = 19; i >= 1; i--) {
    mid.push(bar(t0 - i * HOUR, 54.8, 55.0, 54.5, 54.7, 100_000))
  }
  const bars = seriesFrom(
    [bar(bosTime, 56.0, 56.1, 54.8, 54.9, 200_000), ...mid, retest],
    40,
  )
  const bos = {
    level: bosLevel,
    time: bosTime,
    swingTime: bosTime - HOUR,
    label: 'bearish BOS through 55',
  }
  assert.ok((bosAgeBars(bars, bos) ?? 0) > 8)
  const smc = stubSmc({
    direction: 'Short',
    location: 'discount',
    lastBearishBos: bos,
    recentBearishBos: [bos],
    midRangeChase: false,
    chochAgainstBias: false,
  })
  const result = classifyEntryModel(bars, smc, 1.5)
  assert.notEqual(result.entryMode, 'breakout-retest')
  assert.equal(result.tradeSetup, 'WAIT')
})

check('FVG Retracement Short remains forbidden in discount', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 12)
  const closeBar = bar(t0, 57.2, 58.0, 56.9, 57.1, 150_000)
  const bars = seriesFrom([closeBar], 60)
  const smc = stubSmc({
    direction: 'Short',
    location: 'discount',
    unusedBearishFvg: {
      index: bars.length - 3,
      time: t0 - 2 * HOUR,
      top: 60.5,
      bottom: 58.0,
      kind: 'bearish',
      mitigated: false,
    },
    lastBearishBos: {
      level: 62,
      time: t0 - 30 * HOUR,
      swingTime: t0 - 40 * HOUR,
      label: 'stale',
    },
    midRangeChase: false,
    chochAgainstBias: false,
  })
  const result = classifyEntryModel(bars, smc, 1.1)
  assert.equal(result.entryMode, 'retracement')
  assert.equal(result.tradeSetup, 'WAIT')
  assert.equal(result.forbidRetracementShort, true)
  assert.match(result.reason, /discount is forbidden/i)
})

check('analyzeSmc displacement age tracks most recent', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 4, 4)
  const mega = bar(t0, 60.684, 61.15, 52.615, 56.493, 5_000_000)
  const quiet = Array.from({ length: 10 }, (_, i) =>
    bar(t0 + (i + 1) * HOUR, 56.5, 57.0, 56.0, 56.4, 120_000),
  )
  // Continuation dump that still qualifies as displacement
  const cont = bar(t0 + 11 * HOUR, 56.4, 56.5, 52.0, 52.5, 2_000_000)
  const bars = seriesFrom([mega, ...quiet, cont], 50)
  const snap = analyzeSmc(bars)
  assert.ok(snap.displacement)
  assert.equal(snap.displacement!.time, cont.t)
  assert.equal(bars.length - 1 - snap.displacement!.index, 0)
})

check('soft displacement qualifies 1.5×ATR high body-ratio continuation dump', () => {
  const HOUR = 3_600_000
  const t0 = Date.UTC(2026, 11, 5, 12)
  // Build a quiet pad so ATR stays moderate, then a ~1.56×ATR dump with strong body
  const pad = Array.from({ length: 30 }, (_, i) =>
    bar(t0 - (30 - i) * HOUR, 56.2, 56.5, 55.9, 56.1, 100_000),
  )
  const dump = bar(t0, 56.394, 56.394, 53.578, 53.939, 500_000)
  const bars = seriesFrom([...pad, dump], 40)
  const d = detectDisplacement(bars)
  assert.ok(d, 'expected soft displacement on continuation dump')
  assert.equal(d!.time, dump.t)
  assert.ok(d!.range / 1.5 > 0) // sanity
})

console.log(failures === 0 ? '\nAll entry-model checks passed.' : `\n${failures} failed.`)
if (failures) process.exitCode = 1
