const HL_INFO = 'https://api.hyperliquid.xyz/info'
const COIN = 'SOL'

export interface LiveMarket {
  mid: number | null
  mark: number | null
  funding: number | null
  openInterest: number | null
  updatedAt: number
  source: 'live' | 'error'
  error?: string
  httpSkewSeconds?: number | null
}

export interface LiveCandle {
  t: number
  T: number
  o: number
  h: number
  l: number
  c: number
  v: number
}

export interface FundingPrint {
  time: number
  fundingRate: number
}

async function postInfo<T>(body: unknown): Promise<{ data: T; dateHeader: string | null }> {
  const res = await fetch(HL_INFO, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error(`Hyperliquid info ${res.status}`)
  }
  const data = (await res.json()) as T
  return { data, dateHeader: res.headers.get('date') }
}

export async function fetchSolLiveContext(): Promise<LiveMarket> {
  const updatedAt = Date.now()
  try {
    const { data, dateHeader } = await postInfo<
      [
        { universe: { name: string }[] },
        {
          midPx?: string | null
          markPx?: string
          funding?: string
          openInterest?: string
        }[],
      ]
    >({ type: 'metaAndAssetCtxs' })

    const [meta, ctxs] = data
    const idx = meta.universe.findIndex((a) => a.name === COIN)
    if (idx < 0 || !ctxs[idx]) {
      throw new Error('SOL not found in Hyperliquid universe')
    }
    const ctx = ctxs[idx]
    let httpSkewSeconds: number | null = null
    if (dateHeader) {
      const server = Date.parse(dateHeader)
      if (!Number.isNaN(server)) {
        httpSkewSeconds = Math.round((updatedAt - server) / 1000)
      }
    }
    return {
      mid: ctx.midPx != null ? Number(ctx.midPx) : null,
      mark: ctx.markPx != null ? Number(ctx.markPx) : null,
      funding: ctx.funding != null ? Number(ctx.funding) : null,
      openInterest: ctx.openInterest != null ? Number(ctx.openInterest) : null,
      updatedAt,
      source: 'live',
      httpSkewSeconds,
    }
  } catch (err) {
    return {
      mid: null,
      mark: null,
      funding: null,
      openInterest: null,
      updatedAt,
      source: 'error',
      error: err instanceof Error ? err.message : 'Live fetch failed',
      httpSkewSeconds: null,
    }
  }
}

async function fetchSolCandles(
  interval: '1h' | '15m' | '30m' | '4h',
  lookbackMs: number,
): Promise<LiveCandle[]> {
  const endTime = Date.now()
  const startTime = endTime - lookbackMs
  const { data: rows } = await postInfo<
    {
      t: number
      T: number
      o: string
      h: string
      l: string
      c: string
      v: string
    }[]
  >({
    type: 'candleSnapshot',
    req: { coin: COIN, interval, startTime, endTime },
  })
  return rows.map((r) => ({
    t: r.t,
    T: r.T,
    o: Number(r.o),
    h: Number(r.h),
    l: Number(r.l),
    c: Number(r.c),
    v: Number(r.v),
  }))
}

/** Fetch ~hours of 1H candles (include a little headroom for the open bar). */
export async function fetchSol1hCandles(hours = 900): Promise<LiveCandle[]> {
  return fetchSolCandles('1h', hours * 60 * 60 * 1000)
}

/**
 * Fetch ~hours of 30M candles for official SMC Entry / SL / TP.
 * Default ~14 days (≥220 closed 30M bars with open-bar headroom).
 */
export async function fetchSol30mCandles(hours = 14 * 24): Promise<LiveCandle[]> {
  return fetchSolCandles('30m', hours * 60 * 60 * 1000)
}

/**
 * Fetch ~hours of 4H candles for optional bias only (never Entry/SL/TP).
 * Default ~45 days.
 */
export async function fetchSol4hCandles(hours = 45 * 24): Promise<LiveCandle[]> {
  return fetchSolCandles('4h', hours * 60 * 60 * 1000)
}

/** Fetch 15M candles for Entry READY confirmation (structure / RSI / EMA / volume). */
export async function fetchSol15mCandles(hours = 72): Promise<LiveCandle[]> {
  return fetchSolCandles('15m', hours * 60 * 60 * 1000)
}

export async function fetchSolFundingHistory(hours = 48): Promise<FundingPrint[]> {
  const startTime = Date.now() - hours * 60 * 60 * 1000
  const { data } = await postInfo<
    { coin: string; fundingRate: string; time: number }[]
  >({ type: 'fundingHistory', coin: COIN, startTime })
  return data.map((r) => ({
    time: r.time,
    fundingRate: Number(r.fundingRate),
  }))
}
