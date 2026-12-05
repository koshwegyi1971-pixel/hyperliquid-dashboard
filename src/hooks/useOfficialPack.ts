import { useEffect, useRef, useState } from 'react'
import { sampleReport } from '../data/sampleReport'
import type { OfficialReport } from '../data/types'
import { computeOfficialPack } from '../lib/deskEngine'
import {
  fetchSol1hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
  type LiveCandle,
  type LiveMarket,
} from '../lib/hyperliquid'

const MARKET_POLL_MS = 8_000
const CANDLE_POLL_MS = 30_000

/**
 * Recompute official pack only when the latest closed 1H bar identity changes.
 * Live mid / funding / OI refresh independently and never rewrite official fields mid-bar.
 */
export function useOfficialPack() {
  const [market, setMarket] = useState<LiveMarket | null>(null)
  const [candles, setCandles] = useState<LiveCandle[]>([])
  const [pack, setPack] = useState<OfficialReport>(sampleReport)
  const [packError, setPackError] = useState<string | null>(null)
  const [candleError, setCandleError] = useState<string | null>(null)
  const [computing, setComputing] = useState(false)
  const lastClosedOpenMs = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false

    const pullMarket = async () => {
      const next = await fetchSolLiveContext()
      if (!cancelled) setMarket(next)
    }

    const recompute = async (force = false) => {
      try {
        setComputing(true)
        const [rows, funding, live] = await Promise.all([
          fetchSol1hCandles(920),
          fetchSolFundingHistory(36),
          fetchSolLiveContext(),
        ])
        if (cancelled) return

        setCandles(rows)
        setMarket(live)
        setCandleError(null)

        const now = Date.now()
        const last = rows[rows.length - 1]
        const openIncomplete = last && now < last.t + 3600_000
        const closedOpenMs = openIncomplete
          ? rows[rows.length - 2]?.t
          : last?.t

        if (
          !force &&
          closedOpenMs != null &&
          lastClosedOpenMs.current === closedOpenMs
        ) {
          // Same closed bar — keep official pack; market already refreshed
          return
        }

        const nextPack = computeOfficialPack({
          candles: rows,
          nowMs: now,
          fundingHistory: funding,
          openInterest: live.openInterest,
          httpSkewSeconds: live.httpSkewSeconds ?? null,
        })
        lastClosedOpenMs.current = nextPack.closeWindow.openTimeMs
        setPack(nextPack)
        setPackError(null)
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Pack compute failed'
          setPackError(msg)
          setCandleError(msg)
          // Keep prior pack (seed or last good compute)
        }
      } finally {
        if (!cancelled) setComputing(false)
      }
    }

    void pullMarket()
    void recompute(true)

    const marketId = window.setInterval(() => void pullMarket(), MARKET_POLL_MS)
    const candleId = window.setInterval(() => void recompute(false), CANDLE_POLL_MS)

    return () => {
      cancelled = true
      window.clearInterval(marketId)
      window.clearInterval(candleId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only scheduler
  }, [])

  return {
    pack,
    market,
    candles,
    packError,
    candleError,
    computing,
  }
}
