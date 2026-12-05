import type { LiveCandle } from '../lib/hyperliquid'

interface Props {
  candles: LiveCandle[]
}

/** Minimal closed-candle path for hero atmosphere — not a trading chart. */
export function Sparkline({ candles }: Props) {
  if (candles.length < 2) return null
  const closed = candles.slice(0, -1)
  const slice = closed.slice(-36)
  if (slice.length < 2) return null

  const highs = slice.map((c) => c.h)
  const lows = slice.map((c) => c.l)
  const max = Math.max(...highs)
  const min = Math.min(...lows)
  const span = max - min || 1
  const w = 640
  const h = 220
  const pts = slice
    .map((c, i) => {
      const x = (i / (slice.length - 1)) * w
      const y = h - ((c.c - min) / span) * h
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(232, 168, 74, 0.28)" />
          <stop offset="100%" stopColor="rgba(232, 168, 74, 0)" />
        </linearGradient>
      </defs>
      <polygon
        points={`0,${h} ${pts} ${w},${h}`}
        fill="url(#sparkFill)"
      />
      <polyline
        points={pts}
        fill="none"
        stroke="rgba(232, 168, 74, 0.85)"
        strokeWidth="2.2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
