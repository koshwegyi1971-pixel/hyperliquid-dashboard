# SOL 1H Desk

Live-only web dashboard for the [SOL 1H Desk](https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz) Grok bot.

Monitors official closed-candle Hyperliquid USDC perp packs for SOL plus live mid, funding, open interest, and 1H candles. No paper mode. No order placement.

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

## Data

- Official pack is seeded from the sample closed-candle report until a bot ingest path exists.
- Live market context is polled from the public Hyperliquid `info` API (`metaAndAssetCtxs`, `candleSnapshot`).
