import { useEffect, useRef, useState } from 'react'
import { sampleReport } from '../data/sampleReport'
import type { OfficialReport } from '../data/types'
import {
  confirm15m,
  type Confirm15mResult,
} from '../lib/confirm15m'
import { computeOfficialPack } from '../lib/deskEngine'
import {
  fetchSol15mCandles,
  fetchSol1hCandles,
  fetchSolFundingHistory,
  fetchSolLiveContext,
  type LiveCandle,
  type LiveMarket,
} from '../lib/hyperliquid'
import {
  fetchNotifyStatus,
  loadAlertLog,
  notifyEntryReady,
  type ReadyAlert,
} from '../lib/notify'

/** Live mid / funding / OI — cheap, frequent. */
const MARKET_POLL_MS = 12_000
/** Mid-bar identity check — avoid full candle churn every few seconds. */
const MID_BAR_CANDLE_POLL_MS = 5 * 60_000
/** Near the hour boundary, poll candles more often until the new closed bar lands. */
const NEAR_CLOSE_POLL_MS = 20_000
/** Window around each UTC hour when we expect a new 1H close. */
const NEAR_CLOSE_PAD_MS = 3 * 60_000
/** While official Execution is READY, poll 15M more often for confirm+notify. */
const READY_15M_POLL_MS = 45_000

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
 * Entry READY notify: only when Trade Setup + Execution are READY (CONFIRMED alone is
 * not enough), then 15M confirm (structure / RSI / EMA / volume — no ADX/MACD). Telegram
 * via /api/notify when secrets bound; always append in-app alert log.
 *
 * Credit path: deterministic client TA/SMC (no LLM). Full candle fetch is hour-aligned —
 * aggressive only near close; mid-bar uses a slow identity check. No server cron on static
 * publish host, so this lean client scheduler is the feasible scheduled path.
 */
export function useOfficialPack() {
  const stored = typeof window !== 'undefined' ? loadStoredPack() : null
  const [market, setMarket] = useState<LiveMarket | null>(null)
  const [candles, setCandles] = useState<LiveCandle[]>([])
  const [candles15m, setCandles15m] = useState<LiveCandle[]>([])
  const [pack, setPack] = useState<OfficialReport>(stored ?? sampleReport)
  const [packError, setPackError] = useState<string | null>(null)
  const [candleError, setCandleError] = useState<string | null>(null)
  const [computing, setComputing] = useState(false)
  const [confirm, setConfirm] = useState<Confirm15mResult | null>(null)
  const [alerts, setAlerts] = useState<ReadyAlert[]>(() =>
    typeof window !== 'undefined' ? loadAlertLog() : [],
  )
  const [lastNotify, setLastNotify] = useState<ReadyAlert | null>(null)
  const [telegramConfigured, setTelegramConfigured] = useState(false)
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
  const confirm15mTimer = useRef<number | null>(null)
  const packRef = useRef(pack)

  useEffect(() => {
    packRef.current = pack
  }, [pack])

  useEffect(() => {
    let cancelled = false

    const pullMarket = async () => {
      const next = await fetchSolLiveContext()
      if (!cancelled) setMarket(next)
    }

    const runConfirmAndMaybeNotify = async (official: OfficialReport) => {
      // Hard rule: CONFIRMED alone is not enough — need Trade Setup + Execution READY
      const ready =
        official.official.tradeSetup === 'READY' &&
        official.official.execution === 'READY'
      if (!ready) {
        if (!cancelled) setConfirm(null)
        return
      }

      try {
        const rows15 = await fetchSol15mCandles(72)
        if (cancelled) return
        setCandles15m(rows15)
        const result = confirm15m({
          candles: rows15,
          direction: official.official.direction,
          entry: official.official.entry,
          nowMs: Date.now(),
        })
        if (!cancelled) setConfirm(result)

        if (result.ok) {
          const { alert, log } = await notifyEntryReady({
            direction: official.official.direction,
            entry: official.official.entry,
            stopLoss: official.official.stopLoss,
            takeProfit: official.official.takeProfit,
            conviction: official.official.conviction,
            closeWindowLabel: `${official.closeWindow.mmtLabel} · ${official.closeWindow.dateLabel}`,
            openTimeMs: official.closeWindow.openTimeMs,
            confirm: result,
            tradeSetup: official.official.tradeSetup,
            execution: official.official.execution,
          })
          if (!cancelled) {
            setAlerts(log)
            if (alert.telegramStatus !== 'deduped') setLastNotify(alert)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setConfirm({
            ok: false,
            closedBars: 0,
            lastCloseMs: null,
            structureOk: false,
            structureReason: '15M fetch failed',
            rsiOk: false,
            rsi14: null,
            emaOk: false,
            ema9: null,
            ema21: null,
            emaReason: 'unavailable',
            volumeOk: false,
            volVsSma20: null,
            reasons: [
              err instanceof Error ? err.message : '15M confirm failed',
            ],
            summary: '15M confirm WAIT — fetch/compute failed',
          })
        }
      }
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
          // Same closed bar — keep official pack; still refresh 15M confirm if READY
          await runConfirmAndMaybeNotify(packRef.current)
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
        await runConfirmAndMaybeNotify(nextPack)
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

    const scheduleReady15mLoop = () => {
      if (confirm15mTimer.current != null) {
        window.clearTimeout(confirm15mTimer.current)
      }
      confirm15mTimer.current = window.setTimeout(() => {
        const current = packRef.current
        const ready =
          current.official.tradeSetup === 'READY' &&
          current.official.execution === 'READY'
        const next = () => {
          if (!cancelled) scheduleReady15mLoop()
        }
        if (ready) {
          void runConfirmAndMaybeNotify(current).finally(next)
        } else {
          next()
        }
      }, READY_15M_POLL_MS)
    }

    void pullMarket()
    void fetchNotifyStatus().then((s) => {
      if (!cancelled) setTelegramConfigured(s.telegramConfigured)
    })
    void recompute(true).finally(() => {
      if (!cancelled) {
        scheduleCandleLoop()
        scheduleReady15mLoop()
      }
    })

    const marketId = window.setInterval(() => void pullMarket(), MARKET_POLL_MS)

    return () => {
      cancelled = true
      window.clearInterval(marketId)
      if (candleTimer.current != null) window.clearTimeout(candleTimer.current)
      if (confirm15mTimer.current != null) {
        window.clearTimeout(confirm15mTimer.current)
      }
    }
  }, [])

  return {
    pack,
    market,
    candles,
    candles15m,
    packError,
    candleError,
    computing,
    confirm,
    alerts,
    lastNotify,
    telegramConfigured,
  }
}
