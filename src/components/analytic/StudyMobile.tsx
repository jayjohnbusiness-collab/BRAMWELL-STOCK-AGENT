import { useState } from "react";
import { HelpDot, DEFS, surfaceDef } from "./AnalyticView";
import { LedgerChart, LedgerMetrics } from "./LedgerChart";
import { AnimatedNumber } from "./AnimatedNumber";
import { useSlidingPill } from "./useSlidingPill";
import { readingData } from "./readings";
import { useCorrelation } from "./correlation";
import { Mark } from "../../brand/Mark";
import type { CardContext } from "../../cards/types";
import type { Instrument } from "../../agent/types";
import type { Candle, ChartRange } from "../../feed/types";
import type { SurfaceType } from "./Surface";
import "../../styles/study-mobile.css";

/*
 * The Study, reflowed for the phone — the approved "A-hybrid": one vertical
 * scroll, the active reading given a full hero, the mood read on top, sticky
 * Vol/Liquidity/Corr tabs, a lean name rail for switching the focused symbol,
 * reading-specific panels, then the full Order-Flow ledger as a section, and
 * the real-data chart band + metrics beneath. Desktop renders the cockpit
 * instead; this tree only mounts at <=860px.
 *
 * It reuses the desktop's already-computed state (passed as props) and its two
 * real-data visuals (LuminousChannel, Metrics), so the phone and the cockpit
 * never disagree.
 */

export interface StudyLedgerRow {
  sym: string;
  last: number;
  chg: number;
  up: boolean;
  spark: string;
  z: number;
}

export interface StudySeries {
  sym: string;
  candles: Candle[];
  last: number;
  chg: number;
  real: boolean;
}

export interface StudyMobileProps {
  ctx: CardContext;
  onClose: () => void;
  clock: string;
  held: Instrument[];
  rows: StudyLedgerRow[];
  selected: string;
  setSelected: (s: string) => void;
  surface: SurfaceType;
  setSurface: (s: SurfaceType) => void;
  range: ChartRange;
  setRange: (r: ChartRange) => void;
  series: StudySeries;
  selInst: Instrument | undefined;
}

const TABS: { key: SurfaceType; label: string }[] = [
  { key: "iv", label: "Vol" },
  { key: "liquidity", label: "Liquidity" },
  { key: "correlation", label: "Corr" },
];

const RANGES: { key: ChartRange; label: string; full: string }[] = [
  { key: "1D", label: "1D", full: "1 Day" },
  { key: "1W", label: "1W", full: "1 Week" },
  { key: "1M", label: "1M", full: "1 Month" },
];

/** Panel titles that carry a plain-language definition (reused from desktop).
 *  Built lazily inside the component: DEFS comes from AnalyticView, which sits
 *  in a circular import with this module, so it must not be read at module
 *  top-level (it isn't initialized yet when this file first evaluates). */
function panelHelp(title: string): { term: string; def: string } | null {
  switch (title) {
    case "Key levels":
      return { term: "Key levels", def: DEFS.keyLevels };
    case "Unusual flow":
      return { term: "Unusual flow", def: DEFS.unusualFlow };
    case "Pair watch":
      return { term: "Correlation", def: DEFS.correlation };
    default:
      return null;
  }
}

export function StudyMobile(props: StudyMobileProps) {
  const { ctx, onClose, clock, held, rows, selected, setSelected, surface, setSurface, range, setRange, series, selInst } = props;
  // Real correlation from the feed's candle returns (Phase 2); null until the
  // first fetch resolves, when readingData falls back to the deterministic matrix.
  const corr = useCorrelation(ctx, held);
  const reading = readingData(surface, selected, held, selInst, corr);
  // Direction the reading slides when the tab changes — a tab to the right
  // enters from the right, one to the left from the left. Derived during render
  // so the direction is set before the keyed reading block remounts.
  const [prevSurface, setPrevSurface] = useState<SurfaceType>(surface);
  const [slideDir, setSlideDir] = useState<"fwd" | "back">("fwd");
  if (prevSurface !== surface) {
    const order = TABS.map((t) => t.key);
    setSlideDir(order.indexOf(surface) >= order.indexOf(prevSurface) ? "fwd" : "back");
    setPrevSurface(surface);
  }
  // Sliding pill on the surface tabs — the same mechanism as the desktop tabs.
  const { segRef, pillRef } = useSlidingPill(TABS.findIndex((t) => t.key === surface));
  const rangeMeta = RANGES.find((r) => r.key === range) ?? RANGES[0];
  const sparkColor = (up: boolean) => (up ? "#46c98a" : "#e2726f");

  return (
    <div className="ana ana-m" role="dialog" aria-label="Bramwell — The Study">
      <header className="anm-sh">
        <button type="button" className="anm-bk" onClick={onClose} aria-label="Back to dashboard" title="Back (Esc)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <b>BRAMWELL</b>
        <Mark size={22} tone="ink" title="Bramwell" />
        <span className="anm-sh-lab">The Study</span>
        <span className="anm-live">
          <span className="anm-dot" />
          <span className="ana-num">{clock}</span>
        </span>
      </header>

      <div className="anm-tabs">
        <div className="anm-seg" role="radiogroup" aria-label="Surface reading" ref={segRef}>
          <span className="anm-seg-pill" ref={pillRef} aria-hidden="true" />
          {TABS.map((t) => (
            <button key={t.key} type="button" role="radio" className={surface === t.key ? "on" : ""} aria-checked={surface === t.key} onClick={() => setSurface(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="anm-scroll">
        {/* name rail — switch the focused symbol */}
        {held.length ? (
          <div className="anm-rail-wrap">
            <div className="anm-rail-lab" id="anm-rail-lab">Focus</div>
            <div className="anm-rail" role="radiogroup" aria-labelledby="anm-rail-lab">
              {held.map((i) => (
                <button
                  key={i.symbol}
                  type="button"
                  role="radio"
                  className={`anm-chip${i.symbol === selected ? " on" : ""}`}
                  aria-checked={i.symbol === selected}
                  aria-label={`Focus ${i.symbol}, ${i.changePct >= 0 ? "up" : "down"} ${Math.abs(i.changePct).toFixed(1)} percent today`}
                  onClick={() => setSelected(i.symbol)}
                >
                  <span className="s">{i.symbol}</span>
                  <span className={`d ana-num ${i.changePct >= 0 ? "up" : "dn"}`} aria-hidden="true">
                    {i.changePct >= 0 ? "+" : ""}
                    {i.changePct.toFixed(1)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* mood strip — one-glance risk read */}
        <div className="anm-mood">
          <div className="anm-mood-num ana-num">68</div>
          <div className="anm-mood-mid">
            <div className="anm-mood-lab anm-with-help">
              Risk appetite
              <HelpDot term="Risk appetite" def={DEFS.riskAppetite} />
            </div>
            <div className="anm-mood-st">Risk-on · expanding</div>
            <div className="anm-mood-meter">
              <i />
            </div>
          </div>
        </div>

        {/* reading — hero + its panels, keyed so the tab swap animates together */}
        <div
          className={`anm-reading ${slideDir === "fwd" ? "from-right" : "from-left"}`}
          key={surface}
        >
          <section className="anm-hero" aria-label={reading.title}>
            <div className="anm-hero-hd">
              <span className="anm-hero-t">
                <span className="anm-with-help">
                  {reading.title}
                  <HelpDot term={surfaceDef(surface).term} def={surfaceDef(surface).def} />
                </span>{" "}
                <small>{reading.sub}</small>
              </span>
              <span className="anm-hero-pk ana-num">
                {reading.peakTag} <AnimatedNumber text={reading.peakVal} />
              </span>
            </div>
            <div className="anm-hero-viz">{reading.hero}</div>
            <div className="anm-figs">
              {reading.figures.map((f) => (
                <div className="anm-fig" key={f.k}>
                  <div className="k">{f.k}</div>
                  <div className={`v ana-num ${f.tone ?? ""}`}>
                    <AnimatedNumber text={f.v} />
                  </div>
                </div>
              ))}
            </div>
            {reading.illustrative ? <p className="anm-illus">Illustrative — live when Massive is connected.</p> : null}
          </section>

          {reading.panels.map((p) => {
            const help = panelHelp(p.title);
            return (
              <section className="anm-panel" key={p.title}>
                <div className={`anm-panel-t${help ? " anm-with-help" : ""}`}>
                  {p.title}
                  {help ? <HelpDot term={help.term} def={help.def} /> : null}
                </div>
                {p.note ? <p className="anm-panel-note">{p.note}</p> : null}
                {p.rows.map((r, idx) => (
                  <div className="anm-kv" key={`${r.k}-${idx}`}>
                    <span className="k">{r.k}</span>
                    <span className={`v ana-num ${r.tone ?? ""}`}>
                      <AnimatedNumber text={r.v} />
                    </span>
                  </div>
                ))}
              </section>
            );
          })}
        </div>

        {/* full ledger — the whole tape, kept as a section */}
        <section className="anm-ledger" aria-label="Order flow">
          <div className="anm-ledger-h">
            <span className="anm-panel-t">Order Flow</span>
            <span className="anm-ledger-sub">60m · tap to focus</span>
          </div>
          {rows.length ? (
            rows.map((r) => (
              <div className={`anm-lrow${r.sym === selected ? " on" : ""}`} key={r.sym}>
                <button type="button" className="anm-lrow-main" aria-pressed={r.sym === selected} onClick={() => setSelected(r.sym)} title={`Focus ${r.sym}`}>
                  <span className="sym">{r.sym}</span>
                  <span className="last ana-num">{r.last.toFixed(2)}</span>
                  <span className={`anm-chg ana-num ${r.up ? "up" : "dn"}`}>
                    {r.up ? "+" : ""}
                    {r.chg.toFixed(2)}
                  </span>
                  <svg width="46" height="16" viewBox="0 0 60 16" preserveAspectRatio="none" className="anm-lspark" aria-hidden="true">
                    <polyline points={r.spark} fill="none" stroke={sparkColor(r.up)} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
                  </svg>
                </button>
                <button type="button" className="anm-lrow-arr" aria-label={`Open ${r.sym} detail`} onClick={() => ctx.openDetail(r.sym)}>
                  ↗
                </button>
              </div>
            ))
          ) : (
            <div className="anm-empty">Follow names to populate the flow.</div>
          )}
        </section>

        {/* real-data band — the "Ledger line" chart + the three metrics */}
        <section className="anm-band" aria-label="Price chart">
          <div className="anm-band-h">
            <div className="anm-band-hl">
              <span className="ana-lab">
                {series.sym} · {rangeMeta.full}
              </span>
              <span className="anm-band-px ana-num">
                {series.last.toFixed(2)}{" "}
                <small className={series.chg >= 0 ? "up" : "dn"}>
                  {series.chg >= 0 ? "+" : "−"}
                  {Math.abs(series.last - series.last / (1 + series.chg / 100)).toFixed(2)} · {series.chg >= 0 ? "+" : "−"}
                  {Math.abs(series.chg).toFixed(2)}%
                </small>
              </span>
            </div>
            <div className="ana-iv" role="group" aria-label="Chart interval">
              {RANGES.map((r) => (
                <button key={r.key} type="button" className={range === r.key ? "on" : ""} aria-pressed={range === r.key} onClick={() => setRange(r.key)} title={`View ${r.full}`}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <LedgerChart
            candles={series.candles}
            range={range}
            prevClose={selInst && selInst.changePct > -100 ? selInst.basePrice / (1 + selInst.changePct / 100) : undefined}
          />
        </section>

        <section className="anm-metrics-wrap" aria-label="Price metrics">
          <LedgerMetrics candles={series.candles} />
        </section>

        <footer className="anm-foot">
          <span>
            <span className="ana-accent">●</span> {series.real ? "Finnhub · live data" : "Simulated data"}
          </span>
          <span>The readings describe the market — they never advise.</span>
        </footer>
      </div>
    </div>
  );
}
