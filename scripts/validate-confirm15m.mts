/**
 * Smoke-check 15M confirm helpers: reject ADX/MACD coupling and enforce gate shape.
 */
import assert from 'node:assert/strict'
import { confirm15m } from '../src/lib/confirm15m.ts'
import type { Bar } from '../src/lib/indicators.ts'

function synthBars(n: number, start = 1_700_000_000_000): Bar[] {
  const out: Bar[] = []
  let px = 100
  for (let i = 0; i < n; i++) {
    // Mild downtrend with volume expansion late
    const drift = i > n - 8 ? -0.45 : -0.05
    const o = px
    const c = px + drift
    const h = Math.max(o, c) + 0.2
    const l = Math.min(o, c) - 0.2
    const v = i > n - 5 ? 2000 : 800
    out.push({ t: start + i * 15 * 60_000, o, h, l, c, v })
    px = c
  }
  return out
}

const bars = synthBars(80)
const now = bars[bars.length - 1].t + 15 * 60_000 + 1
const result = confirm15m({
  candles: bars,
  direction: 'Short',
  entry: bars[bars.length - 1].c,
  nowMs: now,
})

assert.equal(typeof result.ok, 'boolean')
assert.ok(result.closedBars >= 40)
assert.ok('structureOk' in result && 'rsiOk' in result && 'emaOk' in result)
assert.ok('volumeOk' in result)
assert.ok(!('adx' in result) && !('macd' in result))
assert.match(result.summary, /15M confirm/)

// Open bar must be dropped
const withOpen = [
  ...bars,
  {
    t: bars[bars.length - 1].t + 15 * 60_000,
    o: 90,
    h: 91,
    l: 89,
    c: 90.5,
    v: 9999,
  },
]
const dropped = confirm15m({
  candles: withOpen,
  direction: 'Short',
  entry: 90,
  nowMs: withOpen[withOpen.length - 1].t + 60_000, // still inside open 15M
})
assert.equal(dropped.closedBars, bars.length)

console.log('validate-confirm15m: ok')
console.log(result.summary)
