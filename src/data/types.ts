/** Shared official closed-candle pack schema */

export type Direction = 'Short' | 'Long'
export type LockedStatus = 'CONFIRMED' | 'WAIT' | 'READY' | 'NONE'
export type TradeSetupStatus = 'WAIT' | 'READY' | 'NONE'

export interface OfficialReport {
  asset: 'SOL'
  venue: string
  botUrl: string
  source: 'computed' | 'seed'
  engineNote?: string
  closeWindow: {
    mmtLabel: string
    utcLabel: string
    dateLabel: string
    openTimeMs: number
  }
  generatedAtMmt: string
  generatedAtMs: number
  candle: {
    open: number
    high: number
    low: number
    close: number
    volume: number
    body: number
    range: number
    upperWick: number
    lowerWick: number
    atr14: number
    atrBuffer025: number
    tick: number
    verified: boolean
  }
  dataQuality: {
    verified: boolean
    bars: number
    gaps: number
    invalidOhlc: number
    openBarDropped: string
    indicatorCrossCheck: string
    httpSkewSeconds: number | null
  }
  official: {
    direction: Direction
    entry: number
    stopLoss: number
    takeProfit: number
    conviction: number
    confirmation: LockedStatus
    execution: LockedStatus
    tradeSetup: TradeSetupStatus
    tradeSetupReason: string
    entryMode?:
      | 'momentum'
      | 'breakout-retest'
      | 'retracement'
      | 'closed-structure'
      | 'none'
    grossRisk: number
    grossReward: number
    grossRR: number
    netRR: number
    feeNote: string
    gates?: {
      confirmation: LockedStatus
      structureOk: boolean
      modelComplete: boolean
      modelLabel: string
      notChasing: boolean
      netRrOk: boolean
      /** 1H TA confirms 30M SMC direction (not a second Entry). */
      ta1hOk?: boolean
      ta1h?: {
        rsiOk: boolean
        emaOk: boolean
        volumeOk: boolean
        stackOk: boolean
        summary: string
        rsi14: number | null
        emaReason: string
        volVsSma20: number | null
      }
      /** Optional 4H bias gate — never Entry/SL/TP. */
      bias4hOk?: boolean
      bias4h?: {
        available: boolean
        direction: Direction | null
        summary: string
      }
      entrySource?: '30M SMC' | '4H SMC' | '1H SMC'
      entrySourceReason?: string
      levelPickReason?: string
      execution: LockedStatus
      waitReasons: string[]
    }
  }
  smc: {
    structureSummary: string
    unusedFvg: string
    invalidationExtreme: number
    swingLowTp: number
    discountNote: string
    location: 'discount' | 'premium' | 'equilibrium'
    lastBosLabel: string | null
    choch: boolean
  }
  classicTa: {
    ema9: number
    ema21: number
    ema50: number
    ema200: number
    sma50: number
    sma200: number
    alignment: string
    adx14: number
    plusDi: number
    minusDi: number
    rsi14: number
    macdLine: number
    macdSignal: number
    macdHist: number
    macdBias: string
    stochK: number
    stochD: number
    cci20: number
    bbMid: number
    bbUpper: number
    bbLower: number
    pctB: number
    volVsSma20: string
    crossCheckDecision: string
  }
  fourH: {
    available: boolean
    unavailableNote: string
    pack?: {
      windowLabel: string
      direction: Direction
      entry: number
      stopLoss: number
      takeProfit: number
      conviction: number
      tradeSetup: string
      execution: string
      confirmation: string
      notes: string
    }
  }
  funding: {
    closePrint: number | null
    closePrintLabel: string
    recent: { label: string; value: number }[]
    note: string
  }
  openInterest: {
    observed: number | null
    observedLabel: string
    prior: { label: string; value: number }[]
    note: string
  }
  plan: {
    entry: number | null
    stopLoss: number | null
    takeProfit: number | null
    conviction: number | null
    note: string
  }
  rules: {
    implemented: string[]
    approximate: string[]
  }
}
