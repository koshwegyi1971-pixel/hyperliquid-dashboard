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

- **Official pack:** computed client-side on closed bars only (open bar dropped). Recomputes when the latest closed 1H identity changes.
- **Live market:** Hyperliquid public `info` API (`metaAndAssetCtxs`, `candleSnapshot`, `fundingHistory`).
- **Seed fallback:** static sample report if compute fails.
- **4H:** never invented — shown unavailable until a published pack ingest exists.
