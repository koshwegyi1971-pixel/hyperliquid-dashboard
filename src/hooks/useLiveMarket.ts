import { useEffect, useState } from 'react'
import {
  fetchSol1hCandles,
  fetchSolLiveContext,
  type LiveCandle,
  type LiveMarket,
} from '../lib/hyperliquid'

const POLL_MS = 8_000

export function useLiveMarket() {
  const [market, setMarket] = useState<LiveMarket | null>(null)
  const [candles, setCandles] = useState<LiveCandle[]>([])
  const [candleError, setCandleError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const pull = async () => {
      const next = await fetchSolLiveContext()
      if (!cancelled) setMarket(next)
    }

    const pullCandles = async () => {
      try {
        const rows = await fetchSol1hCandles(72)
        if (!cancelled) {
          setCandles(rows)
          setCandleError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setCandleError(err instanceof Error ? err.message : 'Candle fetch failed')
        }
      }
    }

    void pull()
    void pullCandles()
    const id = window.setInterval(() => void pull(), POLL_MS)
    const candleId = window.setInterval(() => void pullCandles(), 60_000)

    return () => {
      cancelled = true
      window.clearInterval(id)
      window.clearInterval(candleId)
    }
  }, [])

  return { market, candles, candleError }
}
