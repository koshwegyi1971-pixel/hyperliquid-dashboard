/** Seed pack from official closed-candle report 2026-12-05 11:30–12:30 MMT */

export type Direction = 'Short' | 'Long'
export type LockedStatus = 'CONFIRMED' | 'WAIT' | 'READY' | 'NONE'
export type TradeSetupStatus = 'WAIT' | 'READY' | 'NONE'

export interface OfficialReport {
  asset: 'SOL'
  venue: string
  botUrl: string
  closeWindow: {
    mmtLabel: string
    utcLabel: string
    dateLabel: string
  }
  generatedAtMmt: string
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
    httpSkewSeconds: number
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
    grossRisk: number
    grossReward: number
    grossRR: number
    netRR: number
    feeNote: string
  }
  smc: {
    structureSummary: string
    unusedFvg: string
    invalidationExtreme: number
    swingLowTp: number
    discountNote: string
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
    closePrint: number
    closePrintLabel: string
    recent: { label: string; value: number }[]
    note: string
  }
  openInterest: {
    observed: number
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
}

export const sampleReport: OfficialReport = {
  asset: 'SOL',
  venue: 'Hyperliquid USDC perps only (SOL)',
  botUrl: 'https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz',
  closeWindow: {
    mmtLabel: '11:30–12:30 MMT',
    utcLabel: '05:00–06:00 UTC',
    dateLabel: '5 December 2026',
  },
  generatedAtMmt: '5 December 2026, 12:35 MMT',
  candle: {
    open: 56.931,
    high: 57.844,
    low: 56.845,
    close: 57.006,
    volume: 119142.63,
    body: 0.075,
    range: 0.999,
    upperWick: 0.838,
    lowerWick: 0.086,
    atr14: 1.96736753,
    atrBuffer025: 0.4918418825,
    tick: 0.0001,
    verified: true,
  },
  dataQuality: {
    verified: true,
    bars: 840,
    gaps: 0,
    invalidOhlc: 0,
    openBarDropped: '12:30–13:30 MMT',
    indicatorCrossCheck: 'passed',
    httpSkewSeconds: 5,
  },
  official: {
    direction: 'Short',
    entry: 57.006,
    stopLoss: 58.7349,
    takeProfit: 51.969,
    conviction: 32,
    confirmation: 'CONFIRMED',
    execution: 'WAIT',
    tradeSetup: 'WAIT',
    tradeSetupReason:
      '1H bias remains short after the still-in-force bearish BOS through 66.088 and then through 62.343, and after the 04:30–05:30 MMT bearish displacement; this official close 57.006 is official 1H discount of 51.969–70.913 and of 51.969–68.463, so this is not Retracement Entry; this is not a retest of 66.088, 62.343, or the fresh bearish FVG 58.243–60.572, so this is not Breakout Retest Entry; this bar is a low-volume doji with a bullish close inside 54.671–57.831, not bearish displacement, so this is not Momentum Entry',
    grossRisk: 1.7289,
    grossReward: 5.037,
    grossRR: 2.91,
    netRR: 2.8,
    feeNote: 'tier-0 taker-taker 0.045% each side',
  },
  smc: {
    structureSummary:
      '1H structure remains short. Last in-force bearish events: 19:30 MMT 4 Dec close-confirmed bearish BOS through 66.088, later close through 62.343, and 04:30–05:30 MMT bearish displacement. No bullish 1H CHoCH — post-sweep swing high 58.243 not traded through (high 57.844 / close 57.006 both below). Sweep low 51.969 remains confirmed 3-bar swing low; six later bars built tight consolidation under prior ceiling 57.831.',
    unusedFvg: '58.243–60.572 (unused bearish FVG; not official Entry — Retracement Short in 1H discount forbidden)',
    invalidationExtreme: 58.243,
    swingLowTp: 51.969,
    discountNote:
      'Close 57.006 at position 0.266 of 51.969–70.913 and 0.305 of 51.969–68.463 (1H discount).',
  },
  classicTa: {
    ema9: 57.652,
    ema21: 60.426,
    ema50: 64.108,
    ema200: 68.917,
    sma50: 64.849,
    sma200: 70.087,
    alignment: 'bearish-stack',
    adx14: 48.34,
    plusDi: 7.22,
    minusDi: 35.5,
    rsi14: 29.42,
    macdLine: -2.88326,
    macdSignal: -2.5615,
    macdHist: -0.32176,
    macdBias: 'bearish',
    stochK: 35.89,
    stochD: 31.64,
    cci20: -69.17,
    bbMid: 61.128,
    bbUpper: 69.571,
    bbLower: 52.684,
    pctB: 0.256,
    volVsSma20: '0.22×',
    crossCheckDecision:
      'Agree with SMC Short direction; object to treating this close as a completed Short entry; slight price adjustment only (Entry 57.0060, SL 58.7349), not Direction.',
  },
  fourH: {
    available: false,
    unavailableNote:
      'Published 4H SMC official levels and 4H TA confirmation for later 22:30–02:30, 02:30–06:30, and 06:30–10:30 MMT closes on 4–5 Dec 2026 are unavailable. Desk does not invent a replacement 4H bias.',
    pack: {
      windowLabel: '18:30–22:30 MMT close on 4 December 2026 (pack expired 02:30 MMT 5 Dec)',
      direction: 'Short',
      entry: 64.316,
      stopLoss: 68.868,
      takeProfit: 62.343,
      conviction: 52,
      tradeSetup: 'WAIT',
      execution: 'WAIT',
      confirmation: 'CONFIRMED',
      notes:
        'Last published 4H pack short after CHoCH/MSS through 70.138; later official 1H price already traded through 4H TP 62.343 and through 62.318 / 60.062. Confluence only — not a veto of official 1H.',
    },
  },
  funding: {
    closePrint: -0.0000016144,
    closePrintLabel: '12:30 MMT 5 December 2026',
    recent: [
      { label: '11:30 MMT', value: 0.0000037421 },
      { label: '10:30 MMT', value: 0.0000093504 },
      { label: '09:30 MMT', value: 0.0000125 },
    ],
    note: 'Slight and sign-negative on this close print. Cannot veto Short/Long or upgrade WAIT→READY.',
  },
  openInterest: {
    observed: 3933020.2,
    observedLabel: '~12:34 MMT (base-asset contracts, not USD)',
    prior: [
      { label: '~11:43 MMT', value: 3958770.3 },
      { label: '~10:46 MMT', value: 4011051.48 },
      { label: '~09:52 MMT', value: 4031346.88 },
      { label: '08:35:29 MMT', value: 4119819.54 },
    ],
    note: 'No invented 12:30 MMT close-print OI. Confluence only.',
  },
  plan: {
    entry: null,
    stopLoss: null,
    takeProfit: null,
    conviction: null,
    note: 'Plan levels are none — not official Entry / SL / TP. Final Action follows official Entry only.',
  },
}
