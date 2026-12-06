# SOL 1H Desk

Live-only web dashboard for the [SOL 1H Desk](https://x.ai/bot/P_210RCGN2dFGt7Ovf3kz) Grok bot.

**Stack:** Official Entry / SL / TP from closed **4H SMC**; **1H TA** confirms direction (RSI, EMA9/21, volume, stack/MACD/DI); **15M** execution confirm unchanged. Live mid / funding / OI are context only. No paper mode. No order placement. CONFIRMED ≠ READY.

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

Recompute the official 2026-12-05 06:30–10:30 MMT **4H** fixture (as of ~12:35 MMT) from live Hyperliquid history:

```bash
npx tsx scripts/validate-sample.mts
```

## Data

- **Official pack:** deterministic client/server TA/SMC. **4H closed candles** are the only source of Official Entry / SL / TP. **1H closed candles** run Technical Indicators to confirm 4H direction — not a second Entry. Open bars dropped on each TF.
- **Recompute:** aggressive near 4H and 1H closes; mid-bar identity checks. Session-persisted last pack + never-widen SL.
- **Live market:** Hyperliquid public `info` API (`metaAndAssetCtxs`, `candleSnapshot` 4h/1h/15m, `fundingHistory`).
- **Seed fallback:** static 4H fixture if compute fails.
- **READY gates:** Confirmation CONFIRMED + intact 4H structure + not mid-range chasing on 4H + **1H TA PASS** + net R:R ≥ 1:2 after fees vs 4H levels. CONFIRMED ≠ READY.
- **1H TA checklist:** Always shown (RSI vs 50 / EMA9-21 / volume / stack·MACD·DI PASS|WAIT).
- **15M confirm checklist:** Always shown (structure / RSI / EMA9-21 / volume PASS|WAIT) — gates unchanged.
- **Entry READY notify:** Fires only when official Trade Setup **and** Execution are READY **and** 15M `confirm.ok` (CONFIRMED alone never notifies).
- **Notify channel:** Telegram via `/api/notify` when secrets bound. Always also writes an in-app session alert log.
- **Background cron:** `/api/cron/entry-ready` runs **4H SMC + 1H TA + 15M** on the server every 2 minutes (`vercel.json` crons). Requires `CRON_SECRET`. Works with the browser closed. Dedupes on `openTimeMs:direction:entry`.

## Secrets (published app)

Bind these in the Apps dashboard (agent uses `bind-app-secrets`; do not paste values in chat):

| Name | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token for `api.telegram.org` sendMessage |
| `TELEGRAM_CHAT_ID` | Destination chat / channel id |
| `CRON_SECRET` | Bearer token for `/api/cron/entry-ready` (platform cron + external schedulers) |

Until Telegram secrets are set, the desk still logs Entry READY alerts in the on-page Alert log. Until `CRON_SECRET` is set, the cron route returns 503 and will not evaluate/send.
