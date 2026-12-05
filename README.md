# SOL 1H Desk

Live-only web dashboard for the [SOL 1H Desk](https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz) Grok bot.

After each closed Hyperliquid USDC SOL 1H candle, the on-page engine publishes Official Entry, Stop Loss, Take Profit, Conviction, Confirmation, Execution, and Trade Setup from 1H SMC cross-checked with classic indicators. Live mid / funding / OI are context only. No paper mode. No order placement.

## Develop

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Validate sample bar

Recompute the official 2026-12-05 11:30–12:30 MMT pack from live Hyperliquid history:

```bash
npx tsx scripts/validate-sample.mts
```

## Data

- **Official pack:** deterministic client-side TA/SMC on closed bars only (open bar dropped). No LLM per candle.
- **Recompute:** hour-aligned — aggressive near each 1H close, slow mid-bar identity checks. Official fields rewrite only when the closed-bar identity changes. Session-persisted last pack + never-widen SL.
- **Live market:** Hyperliquid public `info` API (`metaAndAssetCtxs`, `candleSnapshot`, `fundingHistory`).
- **Seed fallback:** static sample report if compute fails.
- **4H:** never invented — shown unavailable until a published pack ingest exists.
- **READY gates:** Confirmation CONFIRMED + intact structure + tight Entry Model + not mid-range chasing + net R:R ≥ 1:2 after fees. CONFIRMED ≠ READY.
