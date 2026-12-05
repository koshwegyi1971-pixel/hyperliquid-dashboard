import { sampleReport } from './data/sampleReport'
import { useLiveMarket } from './hooks/useLiveMarket'
import { Sparkline } from './components/Sparkline'
import { fmtFunding, fmtMmt, fmtPrice, fmtQty } from './lib/format'

const pack = sampleReport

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

export default function App() {
  const { market, candles, candleError } = useLiveMarket()
  const liveMid = market?.mid ?? null
  const isShort = pack.official.direction === 'Short'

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
          <h1 className="hero__brand">SOL 1H Desk</h1>
          <p className="hero__lede">
            Official closed-candle pack for{' '}
            <time>{pack.closeWindow.mmtLabel}</time> ·{' '}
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
            <Metric label="Official Entry" value={fmtPrice(pack.official.entry)} />
            <Metric label="Stop Loss" value={fmtPrice(pack.official.stopLoss)} />
            <Metric label="Take Profit" value={fmtPrice(pack.official.takeProfit)} />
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
              tone="mint"
            />
            <StatusChip
              label="Execution"
              value={pack.official.execution}
              tone="amber"
            />
          </div>
          <p className="locked-note">
            Locked fields — CONFIRMED ≠ READY. No orders placed by this desk.
          </p>

          <div className="setup-block">
            <div className="setup-block__head">
              <span>Official Trade Setup</span>
              <strong className="tone-amber">{pack.official.tradeSetup}</strong>
            </div>
            <p>{pack.official.tradeSetupReason}</p>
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
            <strong>Official closed-candle</strong>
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
            <span>Gaps</span>
            <strong>{pack.dataQuality.gaps}</strong>
          </li>
          <li>
            <span>Invalid OHLC</span>
            <strong>{pack.dataQuality.invalidOhlc}</strong>
          </li>
          <li>
            <span>Window</span>
            <strong>
              {pack.closeWindow.mmtLabel} / {pack.closeWindow.utcLabel}
            </strong>
          </li>
        </ul>
      </section>

      <main className="sections">
        <section className="section">
          <header className="section__head">
            <h2>Candle identity</h2>
            <p>Official 1H OHLC for the closed pack window, plus ATR buffer and tick.</p>
          </header>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr>
                  <th>Open</th>
                  <td>{fmtPrice(pack.candle.open)}</td>
                  <th>High</th>
                  <td>{fmtPrice(pack.candle.high)}</td>
                </tr>
                <tr>
                  <th>Low</th>
                  <td>{fmtPrice(pack.candle.low)}</td>
                  <th>Close</th>
                  <td>{fmtPrice(pack.candle.close)}</td>
                </tr>
                <tr>
                  <th>Volume</th>
                  <td>{fmtQty(pack.candle.volume)}</td>
                  <th>Body / Range</th>
                  <td>
                    {fmtPrice(pack.candle.body, 3)} / {fmtPrice(pack.candle.range, 3)}
                  </td>
                </tr>
                <tr>
                  <th>Upper / Lower wick</th>
                  <td>
                    {fmtPrice(pack.candle.upperWick, 3)} /{' '}
                    {fmtPrice(pack.candle.lowerWick, 3)}
                  </td>
                  <th>ATR(14) · 0.25× buffer</th>
                  <td>
                    {fmtPrice(pack.candle.atr14, 8)} ·{' '}
                    {fmtPrice(pack.candle.atrBuffer025, 10)}
                  </td>
                </tr>
                <tr>
                  <th>Tick</th>
                  <td>{pack.candle.tick}</td>
                  <th>OHLC verified</th>
                  <td>{pack.candle.verified ? 'Yes' : 'No'}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {candles.length > 0 ? (
            <p className="section__foot">
              Live 1H series: {candles.length} bars from Hyperliquid
              {candleError ? ` · ${candleError}` : ''} · latest open{' '}
              {fmtPrice(candles[candles.length - 1]?.o)} (open bar not used as
              official).
            </p>
          ) : null}
        </section>

        <section className="section">
          <header className="section__head">
            <h2>1H SMC structure</h2>
            <p>Closed-structure bias, unused FVG, and invalidation — not plan levels.</p>
          </header>
          <p className="prose">{pack.smc.structureSummary}</p>
          <dl className="kv">
            <div>
              <dt>Unused FVG</dt>
              <dd>{pack.smc.unusedFvg}</dd>
            </div>
            <div>
              <dt>Invalidation extreme</dt>
              <dd>{fmtPrice(pack.smc.invalidationExtreme)}</dd>
            </div>
            <div>
              <dt>Swing-low TP</dt>
              <dd>{fmtPrice(pack.smc.swingLowTp)}</dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{pack.smc.discountNote}</dd>
            </div>
          </dl>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>Classic TA cross-check</h2>
            <p>Same verified official 1H series — closed bars only.</p>
          </header>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>EMA9</th>
                  <th>EMA21</th>
                  <th>EMA50</th>
                  <th>EMA200</th>
                  <th>SMA50</th>
                  <th>SMA200</th>
                  <th>Alignment</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{fmtPrice(pack.classicTa.ema9, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.ema21, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.ema50, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.ema200, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.sma50, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.sma200, 3)}</td>
                  <td>{pack.classicTa.alignment}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ADX</th>
                  <th>+DI</th>
                  <th>−DI</th>
                  <th>RSI</th>
                  <th>MACD</th>
                  <th>Signal</th>
                  <th>Hist</th>
                  <th>Bias</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{pack.classicTa.adx14}</td>
                  <td>{pack.classicTa.plusDi}</td>
                  <td>{pack.classicTa.minusDi}</td>
                  <td>{pack.classicTa.rsi14}</td>
                  <td>{pack.classicTa.macdLine.toFixed(5)}</td>
                  <td>{pack.classicTa.macdSignal.toFixed(5)}</td>
                  <td>{pack.classicTa.macdHist.toFixed(5)}</td>
                  <td>{pack.classicTa.macdBias}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Stoch %K</th>
                  <th>%D</th>
                  <th>CCI</th>
                  <th>BB mid</th>
                  <th>Upper</th>
                  <th>Lower</th>
                  <th>%B</th>
                  <th>Vol vs SMA20</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{pack.classicTa.stochK}</td>
                  <td>{pack.classicTa.stochD}</td>
                  <td>{pack.classicTa.cci20}</td>
                  <td>{fmtPrice(pack.classicTa.bbMid, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.bbUpper, 3)}</td>
                  <td>{fmtPrice(pack.classicTa.bbLower, 3)}</td>
                  <td>{pack.classicTa.pctB}</td>
                  <td>{pack.classicTa.volVsSma20}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="prose">{pack.classicTa.crossCheckDecision}</p>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>4H confluence</h2>
            <p>Confluence only — not a veto. Unavailable packs are shown clearly.</p>
          </header>
          <p className="banner banner--warn">{pack.fourH.unavailableNote}</p>
          {pack.fourH.pack ? (
            <>
              <p className="section__sub">
                Last published pack · {pack.fourH.pack.windowLabel}
              </p>
              <dl className="levels levels--flat">
                <Metric label="Direction" value={pack.fourH.pack.direction} />
                <Metric label="Entry" value={fmtPrice(pack.fourH.pack.entry)} />
                <Metric label="SL" value={fmtPrice(pack.fourH.pack.stopLoss)} />
                <Metric label="TP" value={fmtPrice(pack.fourH.pack.takeProfit)} />
                <Metric
                  label="Conviction"
                  value={`${pack.fourH.pack.conviction}`}
                />
                <Metric
                  label="Setup / Exec"
                  value={`${pack.fourH.pack.tradeSetup} / ${pack.fourH.pack.execution}`}
                />
              </dl>
              <p className="prose">{pack.fourH.pack.notes}</p>
            </>
          ) : null}
        </section>

        <section className="section">
          <header className="section__head">
            <h2>Funding & open interest</h2>
            <p>Confluence only — cannot veto direction or upgrade WAIT→READY.</p>
          </header>
          <div className="split">
            <div>
              <h3>Funding</h3>
              <dl className="kv">
                <div>
                  <dt>Close print ({pack.funding.closePrintLabel})</dt>
                  <dd>{fmtFunding(pack.funding.closePrint)}</dd>
                </div>
                <div>
                  <dt>Live funding</dt>
                  <dd>
                    {fmtFunding(market?.funding ?? null)}
                    <span className="metric__hint">Hyperliquid now</span>
                  </dd>
                </div>
              </dl>
              <ul className="mini-list">
                {pack.funding.recent.map((r) => (
                  <li key={r.label}>
                    <span>{r.label}</span>
                    <strong>{fmtFunding(r.value)}</strong>
                  </li>
                ))}
              </ul>
              <p className="prose">{pack.funding.note}</p>
            </div>
            <div>
              <h3>Open interest</h3>
              <dl className="kv">
                <div>
                  <dt>Pack observation ({pack.openInterest.observedLabel})</dt>
                  <dd>{fmtQty(pack.openInterest.observed)}</dd>
                </div>
                <div>
                  <dt>Live OI (base contracts)</dt>
                  <dd>
                    {fmtQty(market?.openInterest ?? null)}
                    <span className="metric__hint">Hyperliquid now</span>
                  </dd>
                </div>
              </dl>
              <ul className="mini-list">
                {pack.openInterest.prior.map((r) => (
                  <li key={r.label}>
                    <span>{r.label}</span>
                    <strong>{fmtQty(r.value)}</strong>
                  </li>
                ))}
              </ul>
              <p className="prose">{pack.openInterest.note}</p>
            </div>
          </div>
        </section>

        <section className="section">
          <header className="section__head">
            <h2>Plan levels</h2>
            <p>Never confuse with official Entry / SL / TP.</p>
          </header>
          <dl className="levels levels--flat">
            <Metric
              label="Plan Entry"
              value={pack.plan.entry == null ? 'none' : fmtPrice(pack.plan.entry)}
            />
            <Metric
              label="Plan Stop Loss"
              value={
                pack.plan.stopLoss == null ? 'none' : fmtPrice(pack.plan.stopLoss)
              }
            />
            <Metric
              label="Plan Take Profit"
              value={
                pack.plan.takeProfit == null
                  ? 'none'
                  : fmtPrice(pack.plan.takeProfit)
              }
            />
            <Metric
              label="Plan Conviction"
              value={
                pack.plan.conviction == null ? 'none' : String(pack.plan.conviction)
              }
            />
          </dl>
          <p className="prose">{pack.plan.note}</p>
        </section>
      </main>

      <footer className="footer">
        <p>
          Live-only monitor · seeded from official pack generated{' '}
          {pack.generatedAtMmt} · no paper mode · no order placement
        </p>
      </footer>
    </div>
  )
}
