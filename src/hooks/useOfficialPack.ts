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

/** Live mid / funding / OI — cheap, frequent. */
const MARKET_POLL_MS = 12_000
/** Mid-bar identity check — avoid full candle churn every few seconds. */
const MID_BAR_CANDLE_POLL_MS = 5 * 60_000
/** Near the hour boundary, poll candles more often until the new closed bar lands. */
const NEAR_CLOSE_POLL_MS = 20_000
/** Window around each UTC hour when we expect a new 1H close. */
const NEAR_CLOSE_PAD_MS = 3 * 60_000

const PACK_STORAGE_KEY = 'sol1h-desk:last-pack-v1'

function msToNextHourBoundary(now = Date.now()): number {
  const hourMs = 3600_000
  return hourMs - (now % hourMs)
}

function isNearHourClose(now = Date.now()): boolean {
  const intoHour = now % 3600_000
  return intoHour < NEAR_CLOSE_PAD_MS || intoHour > 3600_000 - NEAR_CLOSE_PAD_MS
}

function loadStoredPack(): OfficialReport | null {
  try {
    const raw = sessionStorage.getItem(PACK_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as OfficialReport
    if (parsed?.asset === 'SOL' && parsed.official?.entry != null) return parsed
  } catch {
    /* ignore */
  }
  return null
}

function storePack(pack: OfficialReport) {
  try {
    sessionStorage.setItem(PACK_STORAGE_KEY, JSON.stringify(pack))
  } catch {
    /* ignore quota */
  }
}

/**
 * Recompute official pack only when the latest closed 1H bar identity changes.
 * Live mid / funding / OI refresh independently and never rewrite official fields mid-bar.
 *
 * Credit path: deterministic client TA/SMC (no LLM). Full candle fetch is hour-aligned —
 * aggressive only near close; mid-bar uses a slow identity check. No server cron on static
 * publish host, so this lean client scheduler is the feasible scheduled path.
 */
export function useOfficialPack() {
  const stored = typeof window !== 'undefined' ? loadStoredPack() : null
  const [market, setMarket] = useState<LiveMarket | null>(null)
  const [candles, setCandles] = useState<LiveCandle[]>([])
  const [pack, setPack] = useState<OfficialReport>(stored ?? sampleReport)
  const [packError, setPackError] = useState<string | null>(null)
  const [candleError, setCandleError] = useState<string | null>(null)
  const [computing, setComputing] = useState(false)
  const lastClosedOpenMs = useRef<number | null>(
    stored?.closeWindow.openTimeMs ?? null,
  )
  const priorSl = useRef<{
    direction: 'Short' | 'Long'
    stopLoss: number
  } | null>(
    stored
      ? {
          direction: stored.official.direction,
          stopLoss: stored.official.stopLoss,
        }
      : null,
  )
  const candleTimer = useRef<number | null>(null)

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
          priorStopLoss: priorSl.current?.stopLoss ?? null,
          priorDirection: priorSl.current?.direction ?? null,
        })
        lastClosedOpenMs.current = nextPack.closeWindow.openTimeMs
        priorSl.current = {
          direction: nextPack.official.direction,
          stopLoss: nextPack.official.stopLoss,
        }
        storePack(nextPack)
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

    const scheduleCandleLoop = () => {
      if (candleTimer.current != null) {
        window.clearTimeout(candleTimer.current)
      }
      const delay = isNearHourClose()
        ? NEAR_CLOSE_POLL_MS
        : Math.min(MID_BAR_CANDLE_POLL_MS, msToNextHourBoundary() + 5_000)
      candleTimer.current = window.setTimeout(() => {
        void recompute(false).finally(() => {
          if (!cancelled) scheduleCandleLoop()
        })
      }, delay)
    }

    void pullMarket()
    void recompute(true).finally(() => {
      if (!cancelled) scheduleCandleLoop()
    })

    const marketId = window.setInterval(() => void pullMarket(), MARKET_POLL_MS)

    return () => {
      cancelled = true
      window.clearInterval(marketId)
      if (candleTimer.current != null) window.clearTimeout(candleTimer.current)
    }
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
