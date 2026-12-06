/** Seed pack from live 30M SMC compute — fallback only */

import type { OfficialReport } from './types'

export type {
  Direction,
  LockedStatus,
  TradeSetupStatus,
  OfficialReport,
} from './types'

export const sampleReport: OfficialReport = {
  "asset": "SOL",
  "venue": "Hyperliquid USDC perps only (SOL)",
  "botUrl": "https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz",
  "source": "seed",
  "engineNote": "Static seed from live 30M SMC compute — used only if live compute fails. Entry/SL/TP are 30M SMC.",
  "closeWindow": {
    "mmtLabel": "15:30–16:00 MMT",
    "utcLabel": "09:00–09:30 UTC",
    "dateLabel": "6 December 2026",
    "openTimeMs": 1796547600000
  },
  "generatedAtMmt": "6 December 2026 at 16:29 MMT",
  "generatedAtMs": 1796551184804,
  "candle": {
    "open": 58.925,
    "high": 59.191,
    "low": 58.671,
    "close": 58.853,
    "volume": 27896.85,
    "body": -0.072,
    "range": 0.52,
    "upperWick": 0.266,
    "lowerWick": 0.182,
    "atr14": 0.6641385268806527,
    "atrBuffer025": 0.16603463172016317,
    "tick": 0.0001,
    "verified": true
  },
  "dataQuality": {
    "verified": true,
    "bars": 560,
    "gaps": 0,
    "invalidOhlc": 0,
    "openBarDropped": "none",
    "indicatorCrossCheck": "1H TA series passed",
    "httpSkewSeconds": 5
  },
  "official": {
    "direction": "Long",
    "entry": 58.4005,
    "stopLoss": 51.8029,
    "takeProfit": 59.783,
    "conviction": 32,
    "confirmation": "CONFIRMED",
    "execution": "WAIT",
    "tradeSetup": "WAIT",
    "tradeSetupReason": "30M bias remains long after still-in-force bearish BOS through 56.100 then 58.829; desk does not chase mid-range consolidation 58.331–59.655; this bar is a low-volume doji inside 58.331–59.655, not bearish displacement, so this is not Momentum Entry; 1H TA WAIT — vol 0.56× ≤ SMA20; stack/MACD/DI not confirming (mixed, MACD bullish, DI lead); 4H bias PASS — aligns with 30M Long; Entry source: 30M unused bullish FVG mid 58.240–58.561; net R:R 0.20 < 1:2",
    "entryMode": "closed-structure",
    "grossRisk": 6.5976,
    "grossReward": 1.3825,
    "grossRR": 0.21,
    "netRR": 0.2,
    "feeNote": "tier-0 taker-taker 0.045% each side",
    "gates": {
      "confirmation": "CONFIRMED",
      "structureOk": true,
      "modelComplete": false,
      "modelLabel": "1H TA WAIT",
      "notChasing": false,
      "netRrOk": false,
      "ta1hOk": false,
      "ta1h": {
        "rsiOk": true,
        "emaOk": true,
        "volumeOk": false,
        "stackOk": false,
        "summary": "1H TA WAIT — vol 0.56× ≤ SMA20; stack/MACD/DI not confirming (mixed, MACD bullish, DI lead)",
        "rsi14": 54.80666019493566,
        "emaReason": "EMA9 58.512 > EMA21 58.027",
        "volVsSma20": 0.5615913295806471
      },
      "bias4hOk": true,
      "bias4h": {
        "available": true,
        "direction": "Long",
        "summary": "4H bias PASS — aligns with 30M Long"
      },
      "entrySource": "30M SMC",
      "entrySourceReason": "30M unused bullish FVG mid 58.240–58.561",
      "levelPickReason": "default post-rally SL / nearest-swing TP",
      "execution": "WAIT",
      "waitReasons": [
        "1H TA not confirming",
        "net R:R below 1:2",
        "30M mid-range chase"
      ]
    }
  },
  "smc": {
    "structureSummary": "30M structure bias Long. Last in-force bearish BOS through 58.829 (6 Dec, 09:30). Last bullish event: bullish BOS through 58.998 (6 Dec, 12:00). Do not chase mid-range consolidation 58.331–59.655 (position 0.394). Macro location discount: close 58.853 at position 0.313 of 51.969–73.970. Secondary range position 0.328 of 51.969–72.930.",
    "unusedFvg": "58.240–58.561 (unused bullish FVG)",
    "invalidationExtreme": 51.969,
    "swingLowTp": 59.783,
    "discountNote": "30M close 58.853 at position 0.313 of 51.969–73.970 and 0.328 of 51.969–72.930 (discount).",
    "location": "discount",
    "lastBosLabel": "bullish BOS through 58.998 (6 Dec, 12:00)",
    "choch": false
  },
  "classicTa": {
    "ema9": 58.512,
    "ema21": 58.027,
    "ema50": 59.674,
    "ema200": 66.136,
    "sma50": 59.293,
    "sma200": 68.036,
    "alignment": "mixed",
    "adx14": 27.27,
    "plusDi": 24.23,
    "minusDi": 19.89,
    "rsi14": 54.81,
    "macdLine": 0.14086,
    "macdSignal": -0.29789,
    "macdHist": 0.43875,
    "macdBias": "bullish",
    "stochK": 80.42,
    "stochD": 80.05,
    "cci20": 97.11,
    "bbMid": 57.237,
    "bbUpper": 60.375,
    "bbLower": 54.1,
    "pctB": 0.774,
    "volVsSma20": "0.56×",
    "crossCheckDecision": "1H TA does not confirm 30M SMC Long (1H TA WAIT — vol 0.56× ≤ SMA20; stack/MACD/DI not confirming (mixed, MACD bullish, DI lead)); keep Direction Long absent confirmed 30M CHoCH; Trade Setup WAIT (1H conflict → no trade). Official levels remain 30M SMC — 1H is not a second Entry."
  },
  "fourH": {
    "available": true,
    "unavailableNote": "",
    "pack": {
      "windowLabel": "10:30–14:30 MMT · 6 December 2026",
      "direction": "Long",
      "entry": 0,
      "stopLoss": 0,
      "takeProfit": 0,
      "conviction": 0,
      "tradeSetup": "ALIGNED",
      "execution": "n/a",
      "confirmation": "PASS",
      "notes": "4H bias PASS — aligns with 30M Long. 4H is optional bias only — never Official Entry/SL/TP."
    }
  },
  "funding": {
    "closePrint": null,
    "closePrintLabel": "unavailable at 30M close print",
    "recent": [
      {
        "label": "15:30 MMT",
        "value": 0.0000099939
      },
      {
        "label": "14:30 MMT",
        "value": 0.0000125
      },
      {
        "label": "13:30 MMT",
        "value": 0.0000125
      }
    ],
    "note": "Funding is confluence only — cannot veto Short/Long or upgrade WAIT→READY."
  },
  "openInterest": {
    "observed": 4336880.300000004,
    "observedLabel": "live observation (not invented close-print)",
    "prior": [],
    "note": "Open interest is confluence only. This desk does not invent a close-print OI that was not observed at that close."
  },
  "plan": {
    "entry": null,
    "stopLoss": null,
    "takeProfit": null,
    "conviction": null,
    "note": "Plan levels are none when they would break desk rules or would not improve on official 30M levels. Final Action follows official Entry only."
  },
  "rules": {
    "implemented": [
      "Official Entry / SL / TP from closed 30M SMC only (structure, dealing range / PD, BOS/CHoCH, FVG, sweeps)",
      "1H closed candles — Technical Indicators confirm 30M direction (RSI, EMA9/21, volume, stack/MACD/DI) — not a second Entry; 1H conflict → no trade / not READY",
      "4H closed candles — optional bias gate only (align with 30M); never Entry/SL/TP",
      "Trade Setup READY = 30M structure intact + not mid-range chase + 1H TA PASS + 4H bias PASS + net R:R ≥ 1:2 vs 30M levels",
      "Confirmation vs Execution locked separately (CONFIRMED ≠ READY)",
      "15M confirm before notify: structure BOS/CHoCH or Entry-zone retest, RSI(14) vs 50, EMA9/EMA21, vol > SMA20 (unchanged)",
      "SL = 30M structural invalidation ± 0.25×ATR(14), tick-rounded; never widen vs prior",
      "Retracement Short in 30M discount forbidden when close sits inside unused FVG",
      "No live order placement",
      "Live mid labeled live mid only",
      "Entry READY notify requires Trade Setup + Execution READY + 15M ok (CONFIRMED alone never notifies)"
    ],
    "approximate": [
      "SMC BOS/CHoCH/FVG/displacement narrative vs full bot prompt dump",
      "Conviction heuristic (not calibrated win probability)",
      "30M structural Entry priority (FVG mid → BOS → EQ → close)",
      "Soft displacement ATR for continuation dumps on 30M",
      "15M Entry-zone pad / BOS lookback vs full Ko notify rubric"
    ]
  }
}
