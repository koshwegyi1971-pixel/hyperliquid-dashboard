/** Classic TA on closed bars only (Wilder where standard). */

export interface Bar {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
}

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = Array(values.length).fill(null)
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = Array(values.length).fill(null)
  const k = 2 / (period + 1)
  let prev: number | null = null
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) continue
    if (prev == null) {
      let s = 0
      for (let j = i - period + 1; j <= i; j++) s += values[j]
      prev = s / period
      out[i] = prev
    } else {
      prev = values[i] * k + prev * (1 - k)
      out[i] = prev
    }
  }
  return out
}

export function atr(bars: Bar[], period = 14): (number | null)[] {
  const tr = bars.map((b, i) => {
    if (i === 0) return b.h - b.l
    const prev = bars[i - 1].c
    return Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev))
  })
  const out: (number | null)[] = Array(tr.length).fill(null)
  let prev: number | null = null
  for (let i = 0; i < tr.length; i++) {
    if (i < period - 1) continue
    if (prev == null) {
      let s = 0
      for (let j = i - period + 1; j <= i; j++) s += tr[j]
      prev = s / period
      out[i] = prev
    } else {
      prev = (prev * (period - 1) + tr[i]) / period
      out[i] = prev
    }
  }
  return out
}

export function rsi(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = Array(closes.length).fill(null)
  let avgG = 0
  let avgL = 0
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1]
    const g = Math.max(d, 0)
    const l = Math.max(-d, 0)
    if (i < period) {
      avgG += g
      avgL += l
      continue
    }
    if (i === period) {
      avgG = (avgG + g) / period
      avgL = (avgL + l) / period
    } else {
      avgG = (avgG * (period - 1) + g) / period
      avgL = (avgL * (period - 1) + l) / period
    }
    const rs = avgL === 0 ? 100 : avgG / avgL
    out[i] = 100 - 100 / (1 + rs)
  }
  return out
}

export function macd(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): {
  line: (number | null)[]
  signal: (number | null)[]
  hist: (number | null)[]
} {
  const eFast = ema(closes, fast)
  const eSlow = ema(closes, slow)
  const line: (number | null)[] = closes.map((_, i) =>
    eFast[i] != null && eSlow[i] != null ? eFast[i]! - eSlow[i]! : null,
  )
  const signal: (number | null)[] = Array(closes.length).fill(null)
  const first = line.findIndex((v) => v != null)
  if (first >= 0) {
    const k = 2 / (signalPeriod + 1)
    let prev: number | null = null
    for (let i = first; i < line.length; i++) {
      if (i - first < signalPeriod - 1) continue
      if (prev == null) {
        let s = 0
        for (let j = i - signalPeriod + 1; j <= i; j++) s += line[j]!
        prev = s / signalPeriod
        signal[i] = prev
      } else {
        prev = line[i]! * k + prev * (1 - k)
        signal[i] = prev
      }
    }
  }
  const hist = line.map((v, i) =>
    v != null && signal[i] != null ? v - signal[i]! : null,
  )
  return { line, signal, hist }
}

export function adx(bars: Bar[], period = 14): {
  adx: (number | null)[]
  plusDi: (number | null)[]
  minusDi: (number | null)[]
} {
  const len = bars.length
  const plusDM = Array(len).fill(0)
  const minusDM = Array(len).fill(0)
  const tr = Array(len).fill(0)
  for (let i = 1; i < len; i++) {
    const up = bars[i].h - bars[i - 1].h
    const down = bars[i - 1].l - bars[i].l
    plusDM[i] = up > down && up > 0 ? up : 0
    minusDM[i] = down > up && down > 0 ? down : 0
    tr[i] = Math.max(
      bars[i].h - bars[i].l,
      Math.abs(bars[i].h - bars[i - 1].c),
      Math.abs(bars[i].l - bars[i - 1].c),
    )
  }

  function wilderSum(arr: number[]): (number | null)[] {
    const out: (number | null)[] = Array(len).fill(null)
    let prev: number | null = null
    for (let i = 1; i < len; i++) {
      if (i < period) continue
      if (prev == null) {
        let s = 0
        for (let j = i - period + 1; j <= i; j++) s += arr[j]
        prev = s
        out[i] = prev
      } else {
        prev = prev - prev / period + arr[i]
        out[i] = prev
      }
    }
    return out
  }

  const str = wilderSum(tr)
  const sp = wilderSum(plusDM)
  const sm = wilderSum(minusDM)
  const plusDi: (number | null)[] = Array(len).fill(null)
  const minusDi: (number | null)[] = Array(len).fill(null)
  const dx: (number | null)[] = Array(len).fill(null)
  for (let i = 0; i < len; i++) {
    if (str[i] == null || str[i] === 0) continue
    plusDi[i] = (100 * sp[i]!) / str[i]!
    minusDi[i] = (100 * sm[i]!) / str[i]!
    const den = plusDi[i]! + minusDi[i]!
    dx[i] = den === 0 ? 0 : (100 * Math.abs(plusDi[i]! - minusDi[i]!)) / den
  }

  const adxOut: (number | null)[] = Array(len).fill(null)
  let prev: number | null = null
  let dxCount = 0
  for (let i = 0; i < len; i++) {
    if (dx[i] == null) continue
    dxCount++
    if (dxCount < period) continue
    if (prev == null) {
      let s = 0
      let c = 0
      for (let j = i; j >= 0 && c < period; j--) {
        if (dx[j] != null) {
          s += dx[j]!
          c++
        }
      }
      prev = s / period
      adxOut[i] = prev
    } else {
      prev = (prev * (period - 1) + dx[i]!) / period
      adxOut[i] = prev
    }
  }
  return { adx: adxOut, plusDi, minusDi }
}

/** Slow stochastic: %K = SMA(raw, smooth), %D = SMA(%K, dPeriod). */
export function stochastic(
  bars: Bar[],
  period = 14,
  smooth = 3,
  dPeriod = 3,
): { k: (number | null)[]; d: (number | null)[] } {
  const raw: (number | null)[] = Array(bars.length).fill(null)
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) continue
    let hh = -Infinity
    let ll = Infinity
    for (let j = i - period + 1; j <= i; j++) {
      hh = Math.max(hh, bars[j].h)
      ll = Math.min(ll, bars[j].l)
    }
    raw[i] = hh === ll ? 50 : (100 * (bars[i].c - ll)) / (hh - ll)
  }
  const k: (number | null)[] = Array(bars.length).fill(null)
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1 + smooth - 1) continue
    let s = 0
    for (let j = i - smooth + 1; j <= i; j++) s += raw[j]!
    k[i] = s / smooth
  }
  const d: (number | null)[] = Array(bars.length).fill(null)
  for (let i = 0; i < bars.length; i++) {
    if (k[i] == null || i < period - 1 + smooth - 1 + dPeriod - 1) continue
    let s = 0
    for (let j = i - dPeriod + 1; j <= i; j++) s += k[j]!
    d[i] = s / dPeriod
  }
  return { k, d }
}

export function cci(bars: Bar[], period = 20): (number | null)[] {
  const tp = bars.map((b) => (b.h + b.l + b.c) / 3)
  const out: (number | null)[] = Array(bars.length).fill(null)
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) continue
    let s = 0
    for (let j = i - period + 1; j <= i; j++) s += tp[j]
    const m = s / period
    let md = 0
    for (let j = i - period + 1; j <= i; j++) md += Math.abs(tp[j] - m)
    md /= period
    out[i] = md === 0 ? 0 : (tp[i] - m) / (0.015 * md)
  }
  return out
}

/** Bollinger with sample standard deviation (n−1). */
export function bollinger(
  closes: number[],
  period = 20,
  mult = 2,
): {
  mid: (number | null)[]
  upper: (number | null)[]
  lower: (number | null)[]
  pctB: (number | null)[]
} {
  const mid = sma(closes, period)
  const upper: (number | null)[] = Array(closes.length).fill(null)
  const lower: (number | null)[] = Array(closes.length).fill(null)
  const pctB: (number | null)[] = Array(closes.length).fill(null)
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] == null) continue
    let v = 0
    for (let j = i - period + 1; j <= i; j++) v += (closes[j] - mid[i]!) ** 2
    const sd = Math.sqrt(v / (period - 1))
    upper[i] = mid[i]! + mult * sd
    lower[i] = mid[i]! - mult * sd
    const span = upper[i]! - lower[i]!
    pctB[i] = span === 0 ? 0.5 : (closes[i] - lower[i]!) / span
  }
  return { mid, upper, lower, pctB }
}

export function roundToTick(price: number, tick: number, mode: 'up' | 'down' | 'nearest'): number {
  const n = price / tick
  if (mode === 'up') return Math.ceil(n - 1e-12) * tick
  if (mode === 'down') return Math.floor(n + 1e-12) * tick
  return Math.round(n) * tick
}

export function roundN(n: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}
