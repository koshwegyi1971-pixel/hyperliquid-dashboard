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
- **15M confirm checklist:** Always shown (structure / RSI / EMA9-21 / volume PASS|WAIT), including when 1H Trade Setup or Execution is WAIT.
- **Entry READY notify:** Fires only when official Trade Setup **and** Execution are READY **and** 15M `confirm.ok` (CONFIRMED alone never notifies). Closed **15M** must confirm: structure (BOS/CHoCH or Entry-zone retest), RSI(14) vs 50 in trade direction, EMA9/EMA21 alignment/cross in direction, volume > SMA20. No ADX/MACD as 15M trigger. 1H closed-candle engine remains the only source of official Entry/SL/TP.
- **Notify channel:** Telegram via `/api/notify` (signed-in browser) when `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` are bound as app secrets (never `VITE_*`). Always also writes an in-app session alert log. Live-only — no order placement. Deterministic TA only (no LLM per candle).
- **Background cron:** `/api/cron/entry-ready` runs the same evaluation on the server every 2 minutes (`vercel.json` crons). Requires `CRON_SECRET` (`Authorization: Bearer …`). Works with the browser closed. Dedupes on `openTimeMs:direction:entry` (shared in-memory map with `/api/notify`).

## Secrets (published app)

Bind these in the Apps dashboard (agent uses `bind-app-secrets`; do not paste values in chat):

| Name | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token for `api.telegram.org` sendMessage |
| `TELEGRAM_CHAT_ID` | Destination chat / channel id |
| `CRON_SECRET` | Bearer token for `/api/cron/entry-ready` (platform cron + external schedulers) |

Until Telegram secrets are set, the desk still logs Entry READY alerts in the on-page Alert log. Until `CRON_SECRET` is set, the cron route returns 503 and will not evaluate/send.
