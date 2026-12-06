import { useEffect, useRef, useState } from 'react'
import { sampleReport } from '../data/sampleReport'
import type { OfficialReport } from '../data/types'
import {
  confirm15m,
  type Confirm15mResult,
} from '../lib/confirm15m'
import {
  computeOfficialPack,
  TF_1H_MS,
  TF_30M_MS,
  TF_4H_MS,
} from '../lib/deskEngine'
import {
  fetchSol15mCandles,
  fetchSol1hCandles,
  fetchSol30mCandles,
  fetchSol4hCandles,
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
/** Near TF boundaries, poll candles more often until the new closed bar lands. */
const NEAR_CLOSE_POLL_MS = 20_000
const NEAR_CLOSE_PAD_MS = 3 * 60_000
/** Poll 15M confirm gates for the checklist (and notify when pack is READY+READY). */
const CONFIRM_15M_POLL_MS = 45_000

const PACK_STORAGE_KEY = 'sol15m-desk:last-pack-v1-30m'

function msToNextBoundary(stepMs: number, now = Date.now()): number {
  return stepMs - (now % stepMs)
}

function isNearBoundary(stepMs: number, now = Date.now()): boolean {
  const into = now % stepMs
  return into < NEAR_CLOSE_PAD_MS || into > stepMs - NEAR_CLOSE_PAD_MS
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
 * Recompute official pack when the latest closed 30M or 1H bar identity changes
 * (30M owns Entry/SL/TP; 1H TA can flip READY between 30M closes; 4H is bias).
 *
 * 15M confirm checklist always shown. Notify only when Trade Setup + Execution
 * READY and confirm.ok. Server cron at /api/cron/entry-ready uses the same stack.
 */
export function useOfficialPack() {
  const stored = typeof window !== 'undefined' ? loadStoredPack() : null
  const [market, setMarket] = useState<LiveMarket | null>(null)
  const [candles, setCandles] = useState<LiveCandle[]>([])
  const [candles30m, setCandles30m] = useState<LiveCandle[]>([])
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
  const lastClosed30mOpenMs = useRef<number | null>(
    stored?.closeWindow.openTimeMs ?? null,
  )
  const lastClosed1hOpenMs = useRef<number | null>(null)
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
      const ready =
        official.official.tradeSetup === 'READY' &&
        official.official.execution === 'READY'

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

        if (ready && result.ok) {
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

    const closedOpenMs = (
      rows: LiveCandle[],
      tfMs: number,
      now: number,
    ): number | undefined => {
      const last = rows[rows.length - 1]
      if (!last) return undefined
      const openIncomplete = now < last.t + tfMs
      return openIncomplete ? rows[rows.length - 2]?.t : last.t
    }

    const recompute = async (force = false) => {
      try {
        setComputing(true)
        const [rows30m, rows1h, rows4h, funding, live] = await Promise.all([
          fetchSol30mCandles(),
          fetchSol1hCandles(920),
          fetchSol4hCandles(),
          fetchSolFundingHistory(36),
          fetchSolLiveContext(),
        ])
        if (cancelled) return

        setCandles30m(rows30m)
        setCandles(rows1h)
        setMarket(live)
        setCandleError(null)

        const now = Date.now()
        const closed30m = closedOpenMs(rows30m, TF_30M_MS, now)
        const closed1h = closedOpenMs(rows1h, TF_1H_MS, now)

        if (
          !force &&
          closed30m != null &&
          closed1h != null &&
          lastClosed30mOpenMs.current === closed30m &&
          lastClosed1hOpenMs.current === closed1h
        ) {
          await runConfirmAndMaybeNotify(packRef.current)
          return
        }

        const nextPack = computeOfficialPack({
          candles30m: rows30m,
          candles1h: rows1h,
          candles4h: rows4h,
          nowMs: now,
          fundingHistory: funding,
          openInterest: live.openInterest,
          httpSkewSeconds: live.httpSkewSeconds ?? null,
          priorStopLoss: priorSl.current?.stopLoss ?? null,
          priorDirection: priorSl.current?.direction ?? null,
        })
        lastClosed30mOpenMs.current = nextPack.closeWindow.openTimeMs
        lastClosed1hOpenMs.current = closed1h ?? null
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
        }
      } finally {
        if (!cancelled) setComputing(false)
      }
    }

    const scheduleCandleLoop = () => {
      if (candleTimer.current != null) {
        window.clearTimeout(candleTimer.current)
      }
      const near =
        isNearBoundary(TF_30M_MS) ||
        isNearBoundary(TF_1H_MS) ||
        isNearBoundary(TF_4H_MS)
      const delay = near
        ? NEAR_CLOSE_POLL_MS
        : Math.min(
            MID_BAR_CANDLE_POLL_MS,
            msToNextBoundary(TF_30M_MS) + 5_000,
            msToNextBoundary(TF_1H_MS) + 5_000,
          )
      candleTimer.current = window.setTimeout(() => {
        void recompute(false).finally(() => {
          if (!cancelled) scheduleCandleLoop()
        })
      }, delay)
    }

    const scheduleConfirm15mLoop = () => {
      if (confirm15mTimer.current != null) {
        window.clearTimeout(confirm15mTimer.current)
      }
      confirm15mTimer.current = window.setTimeout(() => {
        const current = packRef.current
        void runConfirmAndMaybeNotify(current).finally(() => {
          if (!cancelled) scheduleConfirm15mLoop()
        })
      }, CONFIRM_15M_POLL_MS)
    }

    void pullMarket()
    void fetchNotifyStatus().then((s) => {
      if (!cancelled) setTelegramConfigured(s.telegramConfigured)
    })
    void recompute(true).finally(() => {
      if (!cancelled) {
        scheduleCandleLoop()
        scheduleConfirm15mLoop()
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
    candles30m,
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
