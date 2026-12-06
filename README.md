# SOL 15M Desk

Live-only web dashboard for the SOL 15M Desk (adapted from the SOL 1H Desk Hyperliquid monitor).

**Stack:** Official Entry / SL / TP from closed **30M SMC**; **1H TA** confirms direction (RSI, EMA9/21, volume, stack/MACD/DI) — 1H conflict → no trade / not READY; **4H** optional bias gate only (not Entry); **15M** execution confirm for notify. Live mid / funding / OI are context only. No paper mode. No order placement. CONFIRMED ≠ READY.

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

Smoke-check the live 30M + 1H (+ 4H bias) hierarchy against Hyperliquid history:

```bash
npx tsx scripts/validate-sample.mts
```

## Data

- **Official pack:** deterministic client/server TA/SMC. **30M closed candles** are the only source of Official Entry / SL / TP. **1H closed candles** run Technical Indicators to confirm 30M direction — not a second Entry. **4H** is optional bias alignment only. Open bars dropped on each TF.
- **Recompute:** aggressive near 30M and 1H closes; mid-bar identity checks. Session-persisted last pack + never-widen SL.
- **Live market:** Hyperliquid public `info` API (`metaAndAssetCtxs`, `candleSnapshot` 30m/1h/4h/15m, `fundingHistory`).
- **Seed fallback:** static fixture if compute fails.
- **READY gates:** Confirmation CONFIRMED + intact 30M structure + not mid-range chasing on 30M + **1H TA PASS** + **4H bias PASS** + net R:R ≥ 1:2 after fees vs 30M levels. CONFIRMED ≠ READY.
- **1H TA checklist:** Always shown (RSI vs 50 / EMA9-21 / volume / stack·MACD·DI PASS|WAIT).
- **4H bias:** Shown as ALIGNED / CONFLICT — never publishes Entry/SL/TP.
- **15M confirm checklist:** Always shown (structure / RSI / EMA9-21 / volume PASS|WAIT) — gates unchanged.
- **Entry READY notify:** Fires only when official Trade Setup **and** Execution are READY **and** 15M `confirm.ok` (CONFIRMED alone never notifies).
- **Notify channel:** Telegram via `/api/notify` when secrets bound. Always also writes an in-app session alert log.
- **Background cron:** `/api/cron/entry-ready` runs **30M SMC + 1H TA + 4H bias + 15M** on the server every 2 minutes (`vercel.json` crons). Requires `CRON_SECRET`. Works with the browser closed. Dedupes on `openTimeMs:direction:entry`.

## Secrets (published app)

Bind these in the Apps dashboard (agent uses `bind-app-secrets`; do not paste values in chat):

| Name | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token for `api.telegram.org` sendMessage |
| `TELEGRAM_CHAT_ID` | Destination chat / channel id |
| `CRON_SECRET` | Bearer token for `/api/cron/entry-ready` (platform cron + external schedulers) |

Until Telegram secrets are set, the desk still logs Entry READY alerts in the on-page Alert log. Until `CRON_SECRET` is set, the cron route returns 503 and will not evaluate/send.
