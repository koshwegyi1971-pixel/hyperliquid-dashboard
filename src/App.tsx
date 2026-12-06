import { Sparkline } from './components/Sparkline'
import { useOfficialPack } from './hooks/useOfficialPack'
import { fmtFunding, fmtMmt, fmtPrice, fmtQty } from './lib/format'

function StatusChip({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone: 'amber' | 'mint' | 'steel' | 'rose'
}) {
  return (
    <div className={`status-chip tone-${tone}`}>
      <span className="status-chip__label">{label}</span>
      <span className="status-chip__value">{value}</span>
    </div>
  )
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint?: string
}) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>
        {value}
        {hint ? <span className="metric__hint">{hint}</span> : null}
      </dd>
    </div>
  )
}

function GateRow({
  label,
  ok,
  detail,
}: {
  label: string
  ok: boolean
  detail: string
}) {
  return (
    <li className={ok ? 'gate-row is-ok' : 'gate-row is-wait'}>
      <span className="gate-row__mark">{ok ? 'PASS' : 'WAIT'}</span>
      <span className="gate-row__label">{label}</span>
      <span className="gate-row__detail">{detail}</span>
    </li>
  )
}

export default function App() {
  const {
    pack,
    market,
    candles,
    packError,
    candleError,
    computing,
    confirm,
    alerts,
    lastNotify,
    telegramConfigured,
  } = useOfficialPack()
  const liveMid = market?.mid ?? null
  const isShort = pack.official.direction === 'Short'
  const confirmTone =
    pack.official.confirmation === 'CONFIRMED' ? 'mint' : 'steel'
  const execTone =
    pack.official.execution === 'READY'
      ? 'mint'
      : pack.official.execution === 'WAIT'
        ? 'amber'
        : 'steel'
  const gates = pack.official.gates
  const isReady = pack.official.tradeSetup === 'READY'
  const execReady = pack.official.execution === 'READY'
  const notifyArmed = isReady && execReady

  return (
    <div className="desk">
      <div className="desk__atmosphere" aria-hidden />
      <div className="desk__grid" aria-hidden />

      <header className="hero">
        <div className="hero__visual">
          <Sparkline candles={candles} />
        </div>

        <div className="hero__copy">
          <p className="hero__venue">{pack.venue}</p>
          <h1 className="hero__brand">SOL 15M Desk</h1>
          <p className="hero__lede">
            30M SMC Entry/SL/TP · 1H TA confirm · 4H bias · 15M execution confirm
            — pack <time>{pack.closeWindow.mmtLabel}</time> ·{' '}
            {pack.closeWindow.dateLabel}. Live mid is context only — never
            confirmation.
          </p>

          <div className="hero__cta-row">
            <a
              className="btn btn--ghost"
              href={pack.botUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open Grok bot
            </a>
            <span className="live-pill" data-ok={market?.source === 'live'}>
              <span className="live-pill__dot" />
              {market?.source === 'live'
                ? 'Hyperliquid live'
                : market?.source === 'error'
                  ? 'Live feed error'
                  : 'Connecting…'}
            </span>
            <span
              className="source-pill"
              data-source={pack.source}
              title={pack.engineNote}
            >
              {computing && pack.source !== 'computed'
                ? 'Computing pack…'
                : pack.source === 'computed'
                  ? 'Engine pack'
                  : 'Seed fallback'}
            </span>
          </div>
        </div>

        <aside className="hero__board">
          <div className="live-mid">
            <span className="live-mid__label">Live mid</span>
            <strong className="live-mid__value">{fmtPrice(liveMid)}</strong>
            <span className="live-mid__meta">
              {market?.updatedAt
                ? `Updated ${fmtMmt(market.updatedAt)} Asia/Rangoon`
                : 'Waiting for Hyperliquid'}
            </span>
          </div>

          <div className={`direction ${isShort ? 'is-short' : 'is-long'}`}>
            <span>Direction</span>
            <strong>{pack.official.direction}</strong>
          </div>

          <dl className="levels">
            <Metric
              label="Official Entry (30M SMC)"
              value={fmtPrice(pack.official.entry)}
              hint={gates?.entrySourceReason}
            />
            <Metric
              label="Stop Loss (30M SMC)"
              value={fmtPrice(pack.official.stopLoss)}
            />
            <Metric
              label="Take Profit (30M SMC)"
              value={fmtPrice(pack.official.takeProfit)}
            />
            <Metric
              label="Conviction"
              value={`${pack.official.conviction}`}
              hint="/100"
            />
          </dl>

          <div className="locked-row">
            <StatusChip
              label="Confirmation"
              value={pack.official.confirmation}
              tone={confirmTone}
            />
            <StatusChip
              label="Execution"
              value={pack.official.execution}
              tone={execTone}
            />
          </div>
          <p className="locked-note">
            CONFIRMED ≠ READY. No orders placed by this desk.
          </p>

          <div className={`setup-block ${isReady ? 'is-ready' : 'is-wait'}`}>
            <div className="setup-block__head">
              <span>Official Trade Setup</span>
              <strong className={isReady ? 'tone-mint' : 'tone-amber'}>
                {pack.official.tradeSetup}
              </strong>
            </div>
            {gates ? (
              <ul className="gate-list" aria-label="READY gates">
                <GateRow
                  label="Confirmation"
                  ok={gates.confirmation === 'CONFIRMED'}
                  detail={gates.confirmation}
                />
                <GateRow
                  label="30M structure"
                  ok={gates.structureOk}
                  detail={gates.structureOk ? 'bias intact' : 'CHoCH risk'}
                />
                <GateRow
                  label="Not chasing (30M)"
                  ok={gates.notChasing}
                  detail={gates.notChasing ? 'clear' : 'mid-range'}
                />
                <GateRow
                  label="1H TA confirm"
                  ok={gates.ta1hOk === true}
                  detail={gates.ta1h?.summary ?? gates.modelLabel}
                />
                <GateRow
                  label="4H bias"
                  ok={gates.bias4hOk !== false}
                  detail={
                    gates.bias4h?.summary ??
                    (gates.bias4hOk === false
                      ? '4H conflicts with 30M'
                      : 'aligned / skipped')
                  }
                />
                <GateRow
                  label="Net R:R ≥ 1:2"
                  ok={gates.netRrOk}
                  detail={`${pack.official.netRR.toFixed(2)}:1 after fees`}
                />
              </ul>
            ) : (
              <p>{pack.official.tradeSetupReason}</p>
            )}
            {gates?.ta1h ? (
              <ul
                className="gate-list"
                aria-label="1H TA confirm gates"
                style={{ marginTop: '0.75rem' }}
              >
                <GateRow
                  label="1H RSI(14) vs 50"
                  ok={gates.ta1h.rsiOk}
                  detail={
                    gates.ta1h.rsi14 != null
                      ? `${gates.ta1h.rsi14.toFixed(1)} ${
                          isShort ? '(need <50)' : '(need >50)'
                        }`
                      : 'unavailable'
                  }
                />
                <GateRow
                  label="1H EMA9/EMA21"
                  ok={gates.ta1h.emaOk}
                  detail={gates.ta1h.emaReason}
                />
                <GateRow
                  label="1H Volume > SMA20"
                  ok={gates.ta1h.volumeOk}
                  detail={
                    gates.ta1h.volVsSma20 != null
                      ? `${gates.ta1h.volVsSma20.toFixed(2)}×`
                      : 'unavailable'
                  }
                />
                <GateRow
                  label="1H stack/MACD/DI"
                  ok={gates.ta1h.stackOk}
                  detail={gates.ta1h.stackOk ? 'aligned' : 'mixed / lag'}
                />
              </ul>
            ) : null}
            {gates?.waitReasons?.length ? (
              <p className="setup-block__why">
                Holding WAIT: {gates.waitReasons.join(' · ')}
              </p>
            ) : null}
          </div>

          <div
            className={`notify-block ${
              notifyArmed && confirm?.ok
                ? 'is-ready'
                : notifyArmed
                  ? 'is-armed'
                  : 'is-idle'
            }`}
          >
            <div className="notify-block__head">
              <span>Entry READY notify</span>
              <strong>
                {!notifyArmed
                  ? 'ARMED OFF'
                  : confirm?.ok
                    ? 'FIRE OK'
                    : '15M WAIT'}
              </strong>
            </div>
            <p className="notify-block__channel">
              Channel:{' '}
              {telegramConfigured
                ? 'Telegram + in-app log · server cron every 2m'
                : 'In-app log (Telegram secrets not bound) · server cron needs secrets'}
            </p>
            {confirm ? (
              <ul className="gate-list" aria-label="15M confirm gates">
                <GateRow
                  label="15M structure"
                  ok={confirm.structureOk}
                  detail={confirm.structureReason}
                />
                <GateRow
                  label="RSI(14) vs 50"
                  ok={confirm.rsiOk}
                  detail={
                    confirm.rsi14 != null
                      ? `${confirm.rsi14.toFixed(1)} ${
                          isShort ? '(need <50)' : '(need >50)'
                        }`
                      : 'unavailable'
                  }
                />
                <GateRow
                  label="EMA9/EMA21"
                  ok={confirm.emaOk}
                  detail={confirm.emaReason}
                />
                <GateRow
                  label="Volume > SMA20"
                  ok={confirm.volumeOk}
                  detail={
                    confirm.volVsSma20 != null
                      ? `${confirm.volVsSma20.toFixed(2)}×`
                      : 'unavailable'
                  }
                />
              </ul>
            ) : (
              <p className="notify-block__idle">Loading 15M confirm gates…</p>
            )}
            <p className="notify-block__idle">
              Notify fires only when official Trade Setup + Execution are READY
              and 15M confirm passes. CONFIRMED alone never notifies.
            </p>
            {lastNotify ? (
              <p className="notify-block__last">
                Last: {lastNotify.detail} · {fmtMmt(lastNotify.atMs)} Asia/Rangoon
              </p>
            ) : null}
          </div>

          <dl className="rr-row">
            <Metric
              label="Gross R:R"
              value={`${pack.official.grossRR.toFixed(2)}:1`}
            />
            <Metric
              label="Net R:R"
              value={`${pack.official.netRR.toFixed(2)}:1`}
              hint={pack.official.feeNote}
            />
          </dl>
        </aside>
      </header>

      <section className="strip" aria-label="Data quality">
        <h2 className="visually-hidden">Data quality</h2>
        <ul className="strip__list">
          <li>
            <span>Pack</span>
            <strong>
              {pack.source === 'computed' ? 'Computed closed-candle' : 'Seed'}
            </strong>
          </li>
          <li>
            <span>Verified</span>
            <strong className={pack.dataQuality.verified ? 'ok' : 'bad'}>
              {pack.dataQuality.verified ? 'Yes' : 'No'}
            </strong>
          </li>
          <li>
            <span>Bars</span>
            <strong>{pack.dataQuality.bars}</strong>
          </li>
          <li>
            <span>Gaps / Invalid</span>
            <strong>
              {pack.dataQuality.gaps} / {pack.dataQuality.invalidOhlc}
            </strong>
          </li>
          <li>
            <span>Window</span>
            <strong>
              {pack.closeWindow.mmtLabel} / {pack.closeWindow.utcLabel}
            </strong>
          </li>
        </ul>
        {packError ? (
          <p className="strip__error">Engine: {packError} — showing last pack</p>
        ) : null}
      </section>

      <main className="sections">
        <section className="section">
          <header className="section__head">
            <h2>30M candle identity</h2>
            <p>
              Official closed 30M OHLC for the pack window (SMC Entry source),
              plus ATR buffer.
            </p>
          </header>
          <dl className="levels levels--flat">
            <Metric label="Open" value={fmtPrice(pack.candle.open)} />
            <Metric label="High" value={fmtPrice(pack.candle.high)} />
            <Metric label="Low" value={fmtPrice(pack.candle.low)} />
            <Metric label="Close" value={fmtPrice(pack.candle.close)} />
            <Metric label="Volume" value={fmtQty(pack.candle.volume)} />
            <Metric
              label="Body / Range"
              value={`${fmtPrice(pack.candle.body, 3)} / ${fmtPrice(pack.candle.range, 3)}`}
            />
            <Metric
              label="ATR(14) · buffer"
              value={`${fmtPrice(pack.candle.atr14, 4)} · ${fmtPrice(pack.candle.atrBuffer025, 4)}`}
            />
            <Metric label="Tick" value={String(pack.candle.tick)} />
          </dl>
          {candles.length > 0 ? (
            <p className="section__foot">
              Live 1H series: {candles.length} bars (TA confirm only)
              {candleError ? ` · ${candleError}` : ''} · open bars dropped ·{' '}
              {pack.dataQuality.openBarDropped}
            </p>
          ) : null}
        </section>

        <section className="section">
          <header className="section__head">
            <h2>30M SMC setup</h2>
            <p>
              Sole source of Official Entry / SL / TP — unused FVG is not Entry
              when discount Short close sits inside the gap.
            </p>
          </header>
          <p className="prose">{pack.smc.structureSummary}</p>
          <dl className="kv">
            <div>
              <dt>Unused FVG</dt>
              <dd>{pack.smc.unusedFvg}</dd>
            </div>
            <div>
              <dt>Invalidation · Structure TP</dt>
              <dd>
                {fmtPrice(pack.smc.invalidationExtreme)} ·{' '}
                {fmtPrice(pack.smc.swingLowTp)}
              </dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{pack.smc.discountNote}</dd>
            </div>
            <div>
              <dt>Trade Setup reason</dt>
              <dd>{pack.official.tradeSetupReason}</dd>
            </div>
          </dl>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>1H TA checklist</h2>
            <p>
              Closed 1H indicators validate 30M direction — not a second SMC
              Entry. 1H conflict → no trade / not READY.
            </p>
          </header>
          <div className="ta-grid">
            <div>
              <h3>Trend</h3>
              <dl className="kv kv--compact">
                <div>
                  <dt>EMA 9 / 21 / 50 / 200</dt>
                  <dd>
                    {fmtPrice(pack.classicTa.ema9, 3)} ·{' '}
                    {fmtPrice(pack.classicTa.ema21, 3)} ·{' '}
                    {fmtPrice(pack.classicTa.ema50, 3)} ·{' '}
                    {fmtPrice(pack.classicTa.ema200, 3)}
                  </dd>
                </div>
                <div>
                  <dt>SMA 50 / 200 · Alignment</dt>
                  <dd>
                    {fmtPrice(pack.classicTa.sma50, 3)} ·{' '}
                    {fmtPrice(pack.classicTa.sma200, 3)} ·{' '}
                    {pack.classicTa.alignment}
                  </dd>
                </div>
              </dl>
            </div>
            <div>
              <h3>Momentum</h3>
              <dl className="kv kv--compact">
                <div>
                  <dt>ADX / +DI / −DI</dt>
                  <dd>
                    {pack.classicTa.adx14} · {pack.classicTa.plusDi} ·{' '}
                    {pack.classicTa.minusDi}
                  </dd>
                </div>
                <div>
                  <dt>RSI · MACD · Stoch · %B · Vol</dt>
                  <dd>
                    {pack.classicTa.rsi14} · {pack.classicTa.macdBias} ·{' '}
                    {pack.classicTa.stochK}/{pack.classicTa.stochD} ·{' '}
                    {pack.classicTa.pctB} · {pack.classicTa.volVsSma20}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
          <p className="prose">{pack.classicTa.crossCheckDecision}</p>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>4H bias (optional)</h2>
            <p>
              Higher-TF bias only — never Official Entry / SL / TP. Conflict with
              30M setup holds Trade Setup WAIT.
            </p>
          </header>
          {pack.fourH.available && pack.fourH.pack ? (
            <>
              <p className="section__sub">{pack.fourH.pack.windowLabel}</p>
              <dl className="levels levels--flat">
                <Metric label="4H direction" value={pack.fourH.pack.direction} />
                <Metric label="Bias" value={pack.fourH.pack.confirmation} />
                <Metric label="Status" value={pack.fourH.pack.tradeSetup} />
              </dl>
              <p className="prose">{pack.fourH.pack.notes}</p>
            </>
          ) : (
            <p className="banner banner--warn">
              {pack.fourH.unavailableNote ||
                '4H bias unavailable — not gating READY'}
            </p>
          )}
        </section>

        <section className="section">
          <header className="section__head">
            <h2>Funding & open interest</h2>
            <p>Confluence only — cannot veto or upgrade WAIT→READY.</p>
          </header>
          <div className="split">
            <div>
              <h3>Funding</h3>
              <dl className="kv kv--compact">
                <div>
                  <dt>Close print</dt>
                  <dd>
                    {fmtFunding(pack.funding.closePrint)}
                    <span className="metric__hint">
                      {pack.funding.closePrintLabel}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Live funding</dt>
                  <dd>{fmtFunding(market?.funding ?? null)}</dd>
                </div>
              </dl>
            </div>
            <div>
              <h3>Open interest</h3>
              <dl className="kv kv--compact">
                <div>
                  <dt>Observation</dt>
                  <dd>
                    {fmtQty(pack.openInterest.observed)}
                    <span className="metric__hint">
                      {pack.openInterest.observedLabel}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Live OI</dt>
                  <dd>{fmtQty(market?.openInterest ?? null)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>Plan levels</h2>
            <p>Not official Entry / SL / TP. Final Action follows official Entry only.</p>
          </header>
          <p className="prose">
            {pack.plan.entry == null
              ? 'none'
              : `${fmtPrice(pack.plan.entry)} / ${fmtPrice(pack.plan.stopLoss)} / ${fmtPrice(pack.plan.takeProfit)}`}
          </p>
          <p className="section__foot">{pack.plan.note}</p>
        </section>

        <section className="section" id="alert-log">
          <header className="section__head">
            <h2>Alert log</h2>
            <p>
              In-app Entry READY trail (session). Telegram when{' '}
              <code>TELEGRAM_BOT_TOKEN</code> + <code>TELEGRAM_CHAT_ID</code> are
              bound. Background cron at <code>/api/cron/entry-ready</code> covers
              closed-tab delivery (needs <code>CRON_SECRET</code>).
            </p>
          </header>
          {alerts.length === 0 ? (
            <p className="prose">No Entry READY alerts this session.</p>
          ) : (
            <ul className="alert-log" aria-label="Entry READY alerts">
              {alerts.map((a) => (
                <li key={`${a.id}-${a.atMs}`} className="alert-log__row">
                  <div className="alert-log__meta">
                    <strong>
                      {a.direction} READY · Entry {fmtPrice(a.entry)}
                    </strong>
                    <span>
                      {fmtMmt(a.atMs)} Asia/Rangoon · {a.channel} ·{' '}
                      {a.telegramStatus}
                    </span>
                  </div>
                  <p>{a.confirm15m}</p>
                  <p className="alert-log__detail">{a.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="footer">
        <p>
          Live-only · {pack.source === 'computed' ? 'engine pack' : 'seed pack'} ·{' '}
          {pack.generatedAtMmt} · closed bars only · no paper · no orders ·
          30M/1H-aligned recompute · Entry READY notify via Telegram / alert log ·
          background cron /api/cron/entry-ready
        </p>
      </footer>
    </div>
  )
}
