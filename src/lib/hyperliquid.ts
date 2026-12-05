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

async function postInfo<T>(body: unknown): Promise<T> {
  const res = await fetch(HL_INFO, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error(`Hyperliquid info ${res.status}`)
  }
  return res.json() as Promise<T>
}

export async function fetchSolLiveContext(): Promise<LiveMarket> {
  const updatedAt = Date.now()
  try {
    const data = await postInfo<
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
    return {
      mid: ctx.midPx != null ? Number(ctx.midPx) : null,
      mark: ctx.markPx != null ? Number(ctx.markPx) : null,
      funding: ctx.funding != null ? Number(ctx.funding) : null,
      openInterest: ctx.openInterest != null ? Number(ctx.openInterest) : null,
      updatedAt,
      source: 'live',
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
    }
  }
}

export async function fetchSol1hCandles(hours = 48): Promise<LiveCandle[]> {
  const endTime = Date.now()
  const startTime = endTime - hours * 60 * 60 * 1000
  const rows = await postInfo<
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
    req: { coin: COIN, interval: '1h', startTime, endTime },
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
