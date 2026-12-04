import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CardContext } from "../../cards/types";
import type { Candle, ChartRange } from "../../feed/types";
import type { Instrument } from "../../agent/types";
import { hasLiveKey } from "../../feed";
import { Mark } from "../../brand/Mark";
import type { SurfaceType } from "./Surface";
import { readingData, type Reading } from "./readings";
import { useCorrelation } from "./correlation";
import { useIsNarrow } from "./useIsNarrow";
import { StudyMobile } from "./StudyMobile";
import { AnimatedNumber } from "./AnimatedNumber";
import { useSlidingPill } from "./useSlidingPill";
import "../../styles/analytic.css";

/*
 * The Study — the Concierge tier's research room. Bramwell's own Night palette
 * and Archivo (monospace for figures only), built around the point-cloud market
 * surface, framed by an order-flow
 * ledger of the user's real watchlist (click a symbol for its detail), a regime
 * readout, and an intraday path + tape-volume band. Two viewer toggles: colour
 * (monochrome ↔ semantic green/red) and what the surface reads (implied vol,
 * liquidity depth, correlation). Fits the viewport — nothing clips.
 */

// The Study's three readings, as the "Reading Room" desktop presents them: a
// full label for the tab, the question each one answers, and a sentence in
// Bramwell's voice built from the reading's own figures.
const READING_LABEL: Record<SurfaceType, string> = {
  iv: "Volatility",
  liquidity: "Liquidity",
  correlation: "Correlation",
};
const READING_KEYS = Object.keys(READING_LABEL) as SurfaceType[];

function readingQuestion(key: SurfaceType, sym: string): string {
  if (key === "liquidity") return `How easily ${sym} absorbs a trade`;
  if (key === "correlation") return "How much your names move as one";
  return "What the options market is pricing";
}

function figVal(r: Reading, k: string): string {
  return r.figures.find((f) => f.k === k)?.v ?? "";
}

/** Render a label that the CSS uppercases, but keep lowercase Greek (ρ, σ)
 *  un-transformed — uppercasing turns ρ into a P-lookalike. */
function LabelText({ text }: { text: string }): ReactNode {
  return (
    <>
      {text.split(/([ρσ])/).map((part, i) =>
        /[ρσ]/.test(part) ? (
          <span key={i} className="rr-greek">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** One sentence that reads the active figure in plain language — never advice. */
function readingSay(key: SurfaceType, r: Reading, sym: string, heldCount: number): string {
  if (key === "liquidity") {
    const depth = figVal(r, "Depth ±1%");
    const lean = figVal(r, "Imbalance").includes("bid");
    return `${sym}'s order book carries about ${depth} within a percent of the mid, and the weight is on the ${lean ? "bid — buyers are leaning in" : "ask — sellers are leaning in"}.`;
  }
  if (key === "correlation") {
    if (heldCount < 2) return "Follow at least two names and I'll show how closely your book moves together.";
    const rhoStr = figVal(r, "Book ρ");
    const conc = figVal(r, "Concen.");
    const rho = parseFloat(rhoStr);
    const n = Number.isFinite(rho) ? rho : 0;
    // Read the co-movement honestly from ρ — "as one" only when it truly is.
    const move =
      n >= 0.6 ? "move largely as one"
      : n >= 0.25 ? "lean the same way more often than not"
      : n > -0.2 ? "move largely on their own"
      : "tend to move opposite one another";
    const tail =
      n >= 0.25 ? `With ${conc} in a single sector, a shock there would carry much of the book with it.`
      : n > -0.2 ? `With ${conc} in a single sector, they still share sector risk even when their day-to-day moves diverge.`
      : `That inverse tendency softens the book — a bad day for one is often a better day for another.`;
    return `Your names ${move} — the book's average correlation is ${rhoStr}. ${tail}`;
  }
  const skew = r.figures.find((f) => f.k === "25Δ skew");
  const up = skew?.tone === "up";
  return `The options market is pricing a ${r.peakVal} annualized swing in ${sym} over the coming weeks${
    skew ? `, and ${up ? "calls carry the premium — the crowd is paying for upside" : "puts carry the premium — the crowd is paying for protection"}` : ""
  }.`;
}

/*
 * A small "?" beside a header. On hover or keyboard focus it shows a definition
 * card. The card is position:fixed (positioned from the dot's screen rect each
 * time it opens), so it never clips against a panel's overflow.
 */
export function HelpDot({ term, def }: { term: string; def: string }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const show = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const x = Math.max(130, Math.min(window.innerWidth - 130, r.left + r.width / 2));
    setPos({ x, y: r.bottom + 8 });
  };
  const hide = () => setPos(null);
  return (
    <span className="ana-help">
      <button
        ref={btnRef}
        type="button"
        className="ana-help-dot"
        aria-label={`What is ${term}?`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => { e.preventDefault(); pos ? hide() : show(); }}
      >
        ?
      </button>
      {pos ? (
        <span className="ana-help-card" role="tooltip" style={{ left: pos.x, top: pos.y }}>
          <b>{term}</b>
          <span>{def}</span>
        </span>
      ) : null}
    </span>
  );
}

/** Plain-language definitions for the terminal's finance jargon. */
export const DEFS = {
  regime: "The market's overall risk posture right now — whether money is leaning toward risk (risk-on) or safety (risk-off), and whether that appetite is expanding or contracting.",
  riskAppetite: "A 0–100 read of how eagerly the market is taking on risk. Higher means investors are favouring riskier assets; lower means they're retreating to safety.",
  keyLevels: "Reference prices that often act as turning points: resistance (a ceiling sellers defend), support (a floor buyers defend), and the pivot (the day's balance point).",
  unusualFlow: "Options trades running far above their normal size, measured in standard deviations (σ). Heavy call buying leans bullish, heavy put buying bearish — a positioning tell, not a guarantee.",
  correlation: "How tightly your holdings move together over the last 20 days (ρ, −1 to 1). Near +1 they rise and fall as one — less diversified than it may look; near 0 they move independently; below 0 some names tend to offset each other.",
  orderFlow: "Your watchlist as a live tape — last price, the day's change, and a mini trend for each name. Click a row to load it into the surface and charts.",
  volatility: "The recent range width — how far price has swung between high and low over a rolling window. Wider means choppier, more uncertain trade.",
  momentum: "The Relative Strength Index (14) — a 0–100 gauge of recent up-moves vs. down-moves. Above 70 is often called overbought, below 30 oversold; the middle is neutral drift.",
  trend: "How far the last price sits from its own rolling mean, in percent. Positive means it's stretched above 'fair', negative below — a read on how extended the move is.",
  rangePos: "Where the last print sits inside the period's high–low, as a percentage. Near 100% is trading at the highs, near 0% at the lows.",
} as const;

/** The reading's definition in plain English — written for someone brand new to
 *  investing. Keyed to which reading is shown. */
export function surfaceDef(type: SurfaceType): { term: string; def: string } {
  if (type === "liquidity")
    return {
      term: "Market depth",
      def: "How easy it is to buy or sell this stock without nudging its price. When lots of buyers and sellers are waiting, even big trades go through smoothly; when few are, a single order can move the price.",
    };
  if (type === "correlation")
    return {
      term: "Correlation",
      def: "Whether the companies you follow tend to rise and fall at the same time. If they move together, owning several of them protects you less than it looks — a rough day for one is often a rough day for all.",
    };
  return {
    term: "Implied volatility",
    def: "How big a price swing investors expect from this stock soon — a measure of how bumpy the ride is likely to be, up or down. A higher number means bigger expected moves; it does not say which direction.",
  };
}

/** Plain-English definitions for every figure shown in a reading — no finance
 *  background assumed. Keyed by the figure's label exactly as readingData sets
 *  it, so the Study can drop a "?" beside each one. */
export const FIGURE_HELP: Record<string, { term: string; def: string }> = {
  // Volatility
  "ATM IV": { term: "Expected movement", def: "The market's best guess for how much this stock will move over the next year, as a percentage. Bigger means investors expect larger swings." },
  "Peak σ": { term: "Biggest expected swing", def: "The highest level of expected movement the options are pricing in — the market's most nervous reading for this stock." },
  "25Δ skew": { term: "Up-bets vs. down-bets", def: "Whether people are paying more to bet the price rises or to protect against a fall. A plus number leans toward 'up' bets; a minus leans toward protection." },
  "Term": { term: "Sooner vs. later", def: "Whether bigger moves are expected soon or further out. A plus number means more movement is expected the longer you look ahead." },
  // Liquidity
  "Spread": { term: "Buy–sell gap", def: "The gap between the best price to buy at and the best price to sell at. A smaller gap means it's cheaper and easier to trade." },
  "Imbalance": { term: "More buyers or sellers?", def: "Whether more buyers or more sellers are waiting right now. 'Bid' means buyers outnumber sellers; 'ask' means sellers outnumber buyers." },
  "Depth ±1%": { term: "How much you can trade", def: "Roughly how much money's worth of the stock you could trade without moving its price more than about 1%. Bigger means easier to trade in size." },
  "Top size": { term: "Shares at the best prices", def: "How many shares are waiting right at the best buy price and the best sell price at this moment." },
  // Correlation
  "Book ρ": { term: "How alike your names move", def: "On average, how closely the companies you follow move together — from 0 (they move independently) to 1 (they move in lockstep). Higher means less of a safety net." },
  "Concen.": { term: "One-industry risk", def: "How much of your list sits in a single industry. A high number means one industry's bad day could pull most of your names down at once." },
  "Tightest": { term: "Most alike pair", def: "The two companies on your list that move together the most — the least diversifying to own side by side." },
  "Loosest": { term: "Least alike pair", def: "The two companies that move together the least — your best natural diversifiers." },
};

function useClock(): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return new Date(now).toLocaleTimeString("en-US", { hour12: false });
}

/** Interval options for the intraday band. */
/** A deterministic-enough walk, used when no feed history is available. Its
 * span and step follow the requested range so the tape reads sensibly. */
function synth(base: number, range: ChartRange): Candle[] {
  const out: Candle[] = [];
  let c = base;
  const now = Date.now();
  const n = 80;
  const stepMs = range === "1D" ? 5 * 60000 : range === "1W" ? 2 * 3600000 : 9 * 3600000;
  const vol = range === "1D" ? 0.006 : range === "1W" ? 0.011 : 0.016;
  for (let k = 0; k < n; k++) {
    c = Math.max(base * 0.85, c + (Math.random() - 0.47) * base * vol);
    out.push({ t: now - (n - k) * stepMs, c });
  }
  return out;
}

/*
 * The bottom charts pull from the account's feed (ctx.candles → the Finnhub
 * adapter when a key is set in Account → Live data; the simulated feed
 * otherwise). If the feed carries no intraday history (e.g. a free plan without
 * candles), we fall back to a local walk and label the source honestly.
 */
function useSeries(ctx: CardContext, sym: string, range: ChartRange): { sym: string; candles: Candle[]; last: number; chg: number; real: boolean } {
  const base = ctx.market.bySymbol(sym)?.basePrice ?? 100;
  const [candles, setCandles] = useState<Candle[]>(() => synth(base, range));
  const [fromFeed, setFromFeed] = useState(false);
  useEffect(() => {
    let alive = true;
    ctx
      .candles(sym, range)
      .then((cs) => {
        if (!alive) return;
        if (cs && cs.length > 4) {
          setCandles(cs);
          setFromFeed(true);
        } else {
          setCandles(synth(base, range));
          setFromFeed(false);
        }
      })
      .catch(() => {
        if (alive) {
          setCandles(synth(base, range));
          setFromFeed(false);
        }
      });
    return () => {
      alive = false;
    };
    // Deliberately NOT keyed on ctx.version: the chart is stable and only
    // reloads when the user changes the symbol or the interval, never on its
    // own from a background feed poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sym, range]);
  const last = candles[candles.length - 1]?.c ?? 0;
  const first = candles[0]?.c ?? last;
  const chg = first ? ((last - first) / first) * 100 : 0;
  return { sym, candles, last, chg, real: fromFeed && hasLiveKey() };
}

/** One watchlist name's intraday closes, for the overlay chart. */
export interface BookLine {
  sym: string;
  closes: number[];
  times: number[];
  chg: number;
  up: boolean;
}

function mkLine(sym: string, cs: Candle[]): BookLine {
  const closes = cs.map((p) => p.c);
  const times = cs.map((p) => p.t);
  const first = closes[0] || 1;
  const last = closes[closes.length - 1] || first;
  const chg = first ? ((last - first) / first) * 100 : 0;
  return { sym, closes, times, chg, up: chg >= 0 };
}

/** Candle series for every watched name (first five), for the rebased overlay.
 *  Mirrors useCorrelation's fetch; falls back to a synth walk per missing name. */
function useBookSeries(ctx: CardContext, held: Instrument[], range: ChartRange): BookLine[] {
  const names = held.slice(0, 5).map((i) => i.symbol);
  const key = `${names.join(",")}|${range}`;
  const seed = (): BookLine[] =>
    held.slice(0, 5).map((i) => mkLine(i.symbol, synth(i.basePrice ?? 100, range)));
  const [lines, setLines] = useState<BookLine[]>(seed);
  useEffect(() => {
    let alive = true;
    if (!names.length) {
      setLines([]);
      return;
    }
    Promise.all(names.map((s) => ctx.candles(s, range).catch(() => null)))
      .then((all) => {
        if (!alive) return;
        setLines(
          names.map((s, i) => {
            const cs = all[i];
            if (cs && cs.length > 4) return mkLine(s, cs);
            const base = ctx.market.bySymbol(s)?.basePrice ?? 100;
            return mkLine(s, synth(base, range));
          }),
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return lines;
}

/** A "nice" axis step (1/2/5 × 10ⁿ) near half the data's magnitude. */
function niceTick(maxAbs: number): number {
  const raw = Math.max(0.1, maxAbs / 2);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const nice = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
  return nice * pow;
}

/** Compact axis time: "10a"/"2p" on a day, "Apr 3" over longer ranges. */
function fmtAxisTime(t: number, range: ChartRange): string {
  const d = new Date(t);
  if (range === "1D") {
    const h = d.getHours();
    return `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/*
 * The symbol chart as a watchlist overlay: every name you follow, rebased to
 * today's open so they share one %-change axis, the focused name drawn bold and
 * aglow, the rest as faint context coloured by direction. One look answers
 * whether your name is leading or lagging, whether the book moves as one or
 * fans out, and whether the group is green or red — read off a 0% prior-close
 * line with the names ranked at the right edge.
 */
export function BookChart({ lines, selected, range }: { lines: BookLine[]; selected: string; range: ChartRange }) {
  if (lines.length < 1) return null;
  const W = 1000, H = 380, PADX = 16, PADY = 16, RM = 150;
  const series = lines.map((l) => {
    const o = l.closes[0] || 1;
    return { ...l, pct: l.closes.map((c) => (c / o - 1) * 100), sel: l.sym === selected };
  });
  const allP = series.flatMap((l) => l.pct);
  let hi = Math.max(0, ...allP);
  let lo = Math.min(0, ...allP);
  const span = Math.max(hi - lo, 0.6);
  hi += span * 0.14;
  lo -= span * 0.14;
  const X = (i: number, n: number) => PADX + (i / Math.max(1, n - 1)) * (W - PADX - RM);
  const Y = (p: number) => PADY + (1 - (p - lo) / (hi - lo)) * (H - PADY * 2);
  const topPct = (p: number) => (Y(p) / H) * 100;
  const pts = (l: { pct: number[] }) => l.pct.map((p, i) => `${X(i, l.pct.length).toFixed(1)},${Y(p).toFixed(1)}`).join(" ");

  const step = niceTick(Math.max(Math.abs(hi), Math.abs(lo)));
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(2));
  if (!ticks.some((v) => Math.abs(v) < 1e-9)) ticks.push(0);
  ticks.sort((a, b) => a - b);

  const tLine = series.find((l) => l.sel) ?? series[0];
  const seenX = new Set<string>();
  const xticks = [0, 0.34, 0.67, 1].map((f) => {
    const idx = Math.round(f * Math.max(1, tLine.times.length - 1));
    let label = fmtAxisTime(tLine.times[idx] ?? Date.now(), range);
    // Drop a repeat (e.g. a 1D view a few minutes after midnight) so the axis
    // never reads the same tick four times.
    if (seenX.has(label)) label = "";
    else seenX.add(label);
    return { left: (X(idx, tLine.times.length) / W) * 100, label };
  });

  const peers = series.filter((l) => !l.sel);
  const sel = series.find((l) => l.sel);
  const ranked = series.slice().sort((a, b) => b.pct[b.pct.length - 1] - a.pct[a.pct.length - 1]);

  return (
    <div className="ana-wchart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {ticks.map((v) => (
          <line
            key={`h${v}`} x1={PADX} y1={Y(v)} x2={W - RM} y2={Y(v)}
            className={Math.abs(v) < 1e-9 ? "wgrid0" : "wgrid"}
            strokeDasharray={Math.abs(v) < 1e-9 ? "5 5" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {xticks.map((xt, i) => (
          <line key={`v${i}`} x1={(xt.left / 100) * W} y1={PADY} x2={(xt.left / 100) * W} y2={H - PADY} className="wgrid" vectorEffect="non-scaling-stroke" />
        ))}
        {peers.map((l) => (
          <polyline key={l.sym} points={pts(l)} fill="none" className={`wpeer ${l.up ? "up" : "dn"}`} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {sel ? (
          <polyline points={pts(sel)} fill="none" className={`wsel ${sel.up ? "up" : "dn"}`} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        ) : null}
      </svg>

      <div className="ana-wy">
        {ticks.map((v) => (
          <span key={v} className={Math.abs(v) < 1e-9 ? "base" : ""} style={{ top: `${topPct(v)}%` }}>
            {Math.abs(v) < 1e-9 ? "0%" : `${v > 0 ? "+" : ""}${v}%`}
          </span>
        ))}
      </div>
      <div className="ana-wx">
        {xticks.filter((xt) => xt.label).map((xt, i) => (
          <span key={i} style={{ left: `${xt.left}%` }}>{xt.label}</span>
        ))}
      </div>
      <div className="ana-wends">
        {ranked.map((l) => {
          const e = l.pct[l.pct.length - 1];
          return (
            <div key={l.sym} className={`ana-wend ${l.up ? "up" : "dn"}${l.sel ? " sel" : ""}`} style={{ top: `${topPct(e)}%` }}>
              {l.sel ? <span className="ana-wend-dot" /> : null}
              <span className="ana-wend-t">{l.sym}</span>
              <span className="ana-wend-p ana-num">{e >= 0 ? "+" : ""}{e.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Chart intervals for the intraday card's toggle. */
const CHART_RANGES: ChartRange[] = ["1D", "1W", "1M"];
function rangeFull(r: ChartRange): string {
  return r === "1D" ? "1 Day" : r === "1W" ? "1 Week" : "1 Month";
}
/** Plain-language help for the reading's side panels (mirrors the mobile map). */
function panelHelpDesk(title: string): { term: string; def: string } | null {
  if (title === "Key levels") return { term: "Key levels", def: DEFS.keyLevels };
  if (title === "Unusual flow") return { term: "Unusual flow", def: DEFS.unusualFlow };
  if (title === "Pair watch") return { term: "Correlation", def: DEFS.correlation };
  return null;
}

export function AnalyticView({ ctx, onClose }: { ctx: CardContext; onClose: () => void }) {
  const [surface, setSurface] = useState<SurfaceType>("iv");
  // Which way the reading slides when the surface changes: forward (new tab to
  // the right) enters from the right, backward from the left. Derived from the
  // surface during render so the direction is set before the panel remounts.
  const [prevSurface, setPrevSurface] = useState<SurfaceType>(surface);
  const [slideDir, setSlideDir] = useState<"fwd" | "back">("fwd");
  if (prevSurface !== surface) {
    const from = READING_KEYS.indexOf(prevSurface);
    const to = READING_KEYS.indexOf(surface);
    setSlideDir(to >= from ? "fwd" : "back");
    setPrevSurface(surface);
  }

  // The reading tabs carry a single pill that glides to the active tab and
  // resizes to it (the labels differ in width).
  const { segRef, pillRef } = useSlidingPill(READING_KEYS.indexOf(surface));
  const [range, setRange] = useState<ChartRange>("1D");
  const clock = useClock();
  const isNarrow = useIsNarrow(860);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The order-flow ledger reads the user's real watchlist.
  const held = ctx.market.held();
  const rows = useMemo(
    () =>
      held.map((i) => {
        const up = i.changePct >= 0;
        const pts: number[] = [];
        let y = 10;
        for (let k = 0; k < 22; k++) {
          y += (Math.random() - 0.5) * 3 + i.changePct * 0.05;
          pts.push(y);
        }
        const mn = Math.min(...pts);
        const mx = Math.max(...pts) || 1;
        const d = pts
          .map((v, k) => `${((k / 21) * 60).toFixed(1)},${(14 - ((v - mn) / (mx - mn || 1)) * 12).toFixed(1)}`)
          .join(" ");
        const z = Math.max(-3.5, Math.min(3.5, i.changePct * 0.55));
        return { sym: i.symbol, last: i.basePrice, chg: i.changePct, up, spark: d, z };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [held.length, held.map((i) => i.symbol).join(",")],
  );

  // The name in focus — drives the surface, the intraday charts, and levels.
  const [selected, setSelected] = useState<string>(() => held[0]?.symbol ?? "SPY");
  // Keep the selection valid if the watchlist changes underneath it.
  useEffect(() => {
    if (held.length && !held.some((i) => i.symbol === selected)) setSelected(held[0].symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held.map((i) => i.symbol).join(",")]);

  const series = useSeries(ctx, selected, range);
  const book = useBookSeries(ctx, held, range);
  const selInst = ctx.market.bySymbol(selected);
  // Live correlation from candle returns (null until the first fetch resolves,
  // when readingData falls back to its deterministic matrix).
  const corr = useCorrelation(ctx, held);
  const reading = readingData(surface, selected, held, selInst, corr);

  // Phone: a purpose-built A-hybrid tree from the same state. Desktop (below)
  // is untouched. All hooks above run every render, so this branch is safe.
  if (isNarrow) {
    return (
      <StudyMobile
        ctx={ctx}
        onClose={onClose}
        clock={clock}
        held={held}
        rows={rows}
        selected={selected}
        setSelected={setSelected}
        surface={surface}
        setSurface={setSurface}
        range={range}
        setRange={setRange}
        series={series}
        bookLines={book}
        selInst={selInst}
      />
    );
  }

  return (
    <div className="ana ana-rr" role="dialog" aria-label="Bramwell — The Study">
      <header className="ana-top">
        <div className="ana-brand">
          <b>BRAMWELL</b>
          <Mark size={30} tone="ink" title="Bramwell" />
          <span className="ana-lab ana-accent">The Study</span>
        </div>
        <span className="ana-live">
          <span className="ana-dot" />
          <span className="ana-lab">Live</span>
          <span className="ana-num">{clock}</span>
        </span>
        <div className="ana-controls">
          <div className="ana-seg" role="group" aria-label="Reading" ref={segRef}>
            <span className="ana-seg-pill" ref={pillRef} aria-hidden="true" />
            {READING_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                className={surface === k ? "on" : ""}
                aria-pressed={surface === k}
                onClick={() => setSurface(k)}
              >
                {READING_LABEL[k]}
              </button>
            ))}
          </div>
          <button type="button" className="ana-close" onClick={onClose} title="Back to dashboard (Esc)">
            ✕ Dashboard
          </button>
        </div>
      </header>

      {held.length ? (
        <div className="ana-focus" role="group" aria-label="Focused name">
          {held.map((i) => (
            <button
              key={i.symbol}
              type="button"
              className={`ana-focus-pill${i.symbol === selected ? " on" : ""}`}
              aria-pressed={i.symbol === selected}
              onClick={() => setSelected(i.symbol)}
            >
              {i.symbol}
              <span className={`ana-num ${i.changePct >= 0 ? "up" : "dn"}`}>
                {i.changePct >= 0 ? "+" : ""}{i.changePct.toFixed(1)}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {/* The market's mood, read on top — the same gauge the phone leads with. */}
      <div className="ana-mood" aria-label="Risk appetite">
        <span className="ana-mood-n ana-num">68</span>
        <div className="ana-mood-mid">
          <span className="ana-lab ana-with-help">Risk appetite<HelpDot term="Risk appetite" def={DEFS.riskAppetite} /></span>
          <span className="ana-mood-st">Risk-on · expanding</span>
        </div>
        <div className="ana-mood-meter"><i /></div>
      </div>

      <div className="ana-board">
      <section className="ana-card ana-read-card">
      <div className="ana-card-head">
        <h2 className="ana-card-title">{reading.title}<span className="sub">{reading.sub}</span></h2>
        <HelpDot term={surfaceDef(surface).term} def={surfaceDef(surface).def} />
      </div>
      <main className="rr-body">
        <div
          className={`rr-slide ${slideDir === "fwd" ? "from-right" : "from-left"}`}
          key={surface}
        >
        <h2 className="rr-q">{readingQuestion(surface, selected)}</h2>

        <div className="rr-viz" key={`${surface}-${selected}`}>
          {surface !== "correlation" ? (
            <div className="rr-peak">
              <span className="rr-peak-n ana-num">
                <AnimatedNumber text={reading.peakVal} />
              </span>
              <span className="rr-peak-l"><LabelText text={reading.peakTag} /></span>
            </div>
          ) : null}
          {reading.hero}
        </div>

        <p className="rr-say">{readingSay(surface, reading, selected, held.length)}</p>

        <div className="rr-stats" key={surface}>
          {reading.figures.map((f) => (
            <div key={f.k} className="rr-stat">
              <span className={`rr-stat-n ana-num ${f.tone ?? ""}`}>
                <AnimatedNumber text={f.v} />
              </span>
              <span className="rr-stat-l">
                <LabelText text={f.k} />
                {FIGURE_HELP[f.k] ? <HelpDot term={FIGURE_HELP[f.k].term} def={FIGURE_HELP[f.k].def} /> : null}
              </span>
            </div>
          ))}
        </div>

        {reading.illustrative ? (
          <p className="rr-illus">Illustrative — live when Massive carries the options chain.</p>
        ) : (
          <p className="rr-illus rr-live">
            <span className="ana-dot" /> Live from candle returns
          </p>
        )}
        </div>
      </main>
      </section>

      {/* Middle column: the intraday chart + the reading's side panels
          (Key levels / Unusual flow for Vol; Book wall; Pair watch, etc). */}
      <div className="ana-mid">
        <section className="ana-card ana-chart-card" aria-label={`${series.sym} versus your watchlist`}>
          <div className="ana-card-head">
            <h2 className="ana-card-title">{series.sym}<span className="sub">{rangeFull(range)} · your names</span></h2>
            <span className="ana-chart-hr">
              <span className="ana-iv" role="group" aria-label="Chart interval">
                {CHART_RANGES.map((r) => (
                  <button key={r} type="button" className={range === r ? "on" : ""} aria-pressed={range === r} onClick={() => setRange(r)} title={`View ${rangeFull(r)}`}>
                    {r}
                  </button>
                ))}
              </span>
              <span className={`ana-num ${series.chg >= 0 ? "up" : "dn"}`}>
                {series.last.toFixed(2)} {series.chg >= 0 ? "▲" : "▼"} {series.chg >= 0 ? "+" : ""}{series.chg.toFixed(2)}%
              </span>
            </span>
          </div>
          <div className="ana-card-body ana-chan">
            <BookChart lines={book} selected={selected} range={range} />
          </div>
        </section>

        {reading.panels.map((p) => {
          const help = panelHelpDesk(p.title);
          return (
            <section className="ana-card ana-panel-card" key={p.title} aria-label={p.title}>
              <div className="ana-card-head">
                <h2 className="ana-card-title">{p.title}</h2>
                {help ? <HelpDot term={help.term} def={help.def} /> : null}
              </div>
              <div className="ana-card-body ana-panel-body">
                {p.note ? <p className="ana-panel-note">{p.note}</p> : null}
                {p.rows.map((r, idx) => (
                  <div className="ana-kv" key={`${r.k}-${idx}`}>
                    <span className="k">{r.k}</span>
                    <span className={`v ana-num ${r.tone ?? ""}`}><AnimatedNumber text={r.v} /></span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <div className="ana-rail">
        {/* The selected name's price reads — the three Aurora metrics. */}
        <section className="ana-card ana-reads-card" aria-label="Price reads">
          <div className="ana-card-head">
            <h2 className="ana-card-title">Price reads<span className="sub">{selected}</span></h2>
          </div>
          <div className="ana-card-body">
            <Metrics candles={series.candles} mono={false} symbol={series.sym} />
          </div>
        </section>

        {/* The user's names as a live tape — click to focus. */}
        <section className="ana-card ana-flow-card" aria-label="Order flow">
          <div className="ana-card-head">
            <h2 className="ana-card-title">Order flow<span className="sub">your watchlist</span></h2>
          </div>
          <div className="ana-card-body ana-flow">
            {rows.map((r) => (
              <button
                key={r.sym}
                type="button"
                className={`ana-of-row${r.sym === selected ? " on" : ""}`}
                aria-pressed={r.sym === selected}
                onClick={() => setSelected(r.sym)}
              >
                <span className="ana-of-sym">{r.sym}</span>
                <span className="ana-of-spark">
                  <svg viewBox="0 0 60 16" preserveAspectRatio="none" aria-hidden="true">
                    <polyline points={r.spark} fill="none" stroke={r.up ? "var(--ana-up)" : "var(--ana-down)"} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className={`ana-of-chg ${r.up ? "up" : "dn"}`}>{`${r.chg >= 0 ? "+" : ""}${r.chg.toFixed(1)}%`}</span>
                <span className="ana-of-last ana-num">{r.last.toFixed(2)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      </div>

      <footer className="ana-status">
        <span>
          <span className="ana-accent">●</span> {series.real ? "Finnhub · live prices" : "Simulated data"}
        </span>
        <span>The Study · Concierge tier</span>
        <span className="ana-status-r">These readings describe the market — they never advise.</span>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------- luminous channel
 * The intraday band, rendered in the surface's own visual language: the price
 * is a stream of glowing particles over a bloom + mirror reflection, threaded
 * by a bright white core line so the exact level stays crisp; the rolling
 * high/low corridor is a field of drifting dust; a travelling glow and a live
 * playhead keep it breathing; hover scrubs a time/price crosshair off the real
 * candle timestamps. Mono paints it cyan; semantic tints the atmosphere
 * green/red by the day's direction while the core line stays white.
 */

/** Rolling corridor (high/low over Wn), mean thread, and range width per bar. */
function channelBands(closes: number[]) {
  const N = closes.length;
  const Wn = Math.max(4, Math.round(N * 0.12));
  const Mn = Math.max(3, Math.round(N * 0.08));
  const hiCh: number[] = [], loCh: number[] = [], meanL: number[] = [], width: number[] = [];
  for (let w = 0; w < N; w++) {
    const win = closes.slice(Math.max(0, w - Wn + 1), w + 1);
    const mWin = closes.slice(Math.max(0, w - Mn + 1), w + 1);
    const wHi = Math.max(...win), wLo = Math.min(...win);
    hiCh.push(wHi); loCh.push(wLo);
    meanL.push(mWin.reduce((x, y) => x + y, 0) / mWin.length);
    width.push(wHi - wLo);
  }
  return { hiCh, loCh, meanL, width };
}

const lerp = (arr: number[], fi: number) => {
  const i = Math.floor(fi), f = fi - i, j = Math.min(arr.length - 1, i + 1);
  return arr[i] + (arr[j] - arr[i]) * f;
};

export function LuminousChannel({ candles, mono, symbol, range }: { candles: Candle[]; mono: boolean; symbol: string; range: ChartRange }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const monoRef = useRef(mono);
  monoRef.current = mono;
  useEffect(() => {
    const c = ref.current;
    const pctx = c?.getContext("2d");
    if (!c || !pctx || candles.length < 2) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    const N = candles.length;
    const closes = candles.map((p) => p.c);
    const times = candles.map((p) => p.t);
    const lo = Math.min(...closes), hi = Math.max(...closes) || 1;
    const up = closes[N - 1] >= closes[0];
    const { hiCh, loCh, meanL } = channelBands(closes);
    const deltas = closes.map((v, i) => (i ? Math.abs(v - closes[i - 1]) : 0));
    const maxD = Math.max(...deltas) || 1;
    // On a single day, scrub reads a clock; over a week/month it reads a date.
    const fmtTime = (fi: number) => {
      const d = new Date(lerp(times, fi));
      return range === "1D"
        ? d.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    };

    const PAD = 8 * DPR, AX = 40 * DPR;
    const fit = () => {
      const r = c.getBoundingClientRect();
      c.width = Math.max(2, Math.round(r.width * DPR));
      c.height = Math.max(2, Math.round(r.height * DPR));
    };
    fit();

    // particle systems — indices are float, resolved to px each frame
    const corridor = Array.from({ length: 440 }, () => {
      const side = Math.random() < 0.5, depth = Math.pow(Math.random(), 2);
      return { fi: Math.random() * (N - 1), r: side ? 1 - depth * 0.55 : depth * 0.55, ph: Math.random() * 6.28, sp: 0.3 + Math.random() * 0.8 };
    });
    const stream = Array.from({ length: 180 }, () => ({
      fi: Math.random() * (N - 1), j: (Math.random() - 0.5) * 6 * DPR, ph: Math.random() * 6.28, sz: 0.6 + Math.random() * 1.3,
    }));

    let hoverX: number | null = null;
    const onMove = (e: PointerEvent) => { hoverX = (e.clientX - c.getBoundingClientRect().left) * DPR; };
    const onLeave = () => { hoverX = null; };
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerleave", onLeave);
    c.style.cursor = "crosshair";
    c.style.touchAction = "none";

    const xs = (fi: number, W: number) => PAD + ((W - PAD * 2 - AX) * fi) / (N - 1);
    const ys = (v: number, H: number) => H - PAD - (H - PAD * 2) * ((v - lo) / (hi - lo || 1)) * 0.9 - 4 * DPR;

    let raf = 0, t0 = 0;
    const draw = (ts: number) => {
      if (!t0) t0 = ts;
      const t = ts - t0;
      const m = monoRef.current;
      // atmosphere tints by mode/direction; the core line stays white for legibility
      const glow = m ? "122,170,226" : up ? "70,201,138" : "226,114,111";
      const dust = m ? "150,200,255" : up ? "120,205,160" : "230,150,150";
      const W = c.width, H = c.height;
      // Clear to transparent so the pane's own --panel background shows through,
      // keeping this card tonally identical to its neighbours (no ambient wash).
      pctx.clearRect(0, 0, W, H);

      // faint corridor slab
      pctx.beginPath(); pctx.moveTo(xs(0, W), ys(hiCh[0], H));
      for (let i = 1; i < N; i++) pctx.lineTo(xs(i, W), ys(hiCh[i], H));
      for (let b = N - 1; b >= 0; b--) pctx.lineTo(xs(b, W), ys(loCh[b], H));
      pctx.closePath(); pctx.fillStyle = `rgba(${dust},0.04)`; pctx.fill();

      pctx.globalCompositeOperation = "lighter";
      // corridor dust
      for (const cp of corridor) {
        if (!reduced) { cp.fi += cp.sp * 0.02; if (cp.fi > N - 1) cp.fi -= N - 1; }
        const val = lerp(loCh, cp.fi) + (lerp(hiCh, cp.fi) - lerp(loCh, cp.fi)) * cp.r;
        const tw = 0.4 + 0.6 * Math.sin(t * 0.003 + cp.ph);
        pctx.fillStyle = `rgba(${dust},${0.05 + tw * 0.12})`;
        pctx.fillRect(xs(cp.fi, W), ys(val, H), 1.1 * DPR, 1.1 * DPR);
      }
      // rails glow
      for (const arr of [hiCh, loCh]) {
        pctx.strokeStyle = `rgba(${dust},0.12)`; pctx.lineWidth = 3 * DPR; pctx.beginPath();
        for (let r2 = 0; r2 < N; r2++) { const x = xs(r2, W), y = ys(arr[r2], H); r2 === 0 ? pctx.moveTo(x, y) : pctx.lineTo(x, y); }
        pctx.stroke();
      }
      // mean thread
      pctx.strokeStyle = `rgba(${glow},0.5)`; pctx.lineWidth = 1 * DPR; pctx.beginPath();
      for (let mm = 0; mm < N; mm++) { const x = xs(mm, W), y = ys(meanL[mm], H); mm === 0 ? pctx.moveTo(x, y) : pctx.lineTo(x, y); }
      pctx.stroke();

      const pricePath = () => {
        pctx.beginPath();
        for (let q = 0; q < N; q++) { const x = xs(q, W), y = ys(closes[q], H); q === 0 ? pctx.moveTo(x, y) : pctx.lineTo(x, y); }
      };
      // bloom
      pctx.strokeStyle = `rgba(${glow},0.18)`; pctx.lineWidth = 8 * DPR; pctx.lineJoin = "round"; pricePath(); pctx.stroke();
      // mirror reflection
      pctx.save(); pctx.globalAlpha = 0.14; pctx.beginPath();
      for (let q2 = 0; q2 < N; q2++) { const x = xs(q2, W), y = ys(closes[q2], H); const ry = y + (H - PAD - y) * 0.08 + 10 * DPR; q2 === 0 ? pctx.moveTo(x, ry) : pctx.lineTo(x, ry); }
      pctx.strokeStyle = `rgb(${glow})`; pctx.lineWidth = 2 * DPR; pctx.stroke(); pctx.restore();
      // white core line — keeps the exact level crisp
      pctx.strokeStyle = "#eaf0f7"; pctx.lineWidth = 1.5 * DPR; pricePath(); pctx.stroke();

      // tracer pulse — a bright bead sweeps the line from the left and arrives
      // at the live point, then rests a beat before running again.
      if (!reduced) {
        const CYCLE = 6200, SWEEP = 5000;
        const ph = (t % CYCLE) / SWEEP;
        if (ph <= 1) {
          const e = ph < 0.5 ? 2 * ph * ph : 1 - Math.pow(-2 * ph + 2, 2) / 2; // easeInOut
          const tp = e * (N - 1);
          // comet trail behind the head
          const TRAIL = 22;
          for (let s = 0; s < TRAIL; s++) {
            const fi = tp - s * 0.9;
            if (fi < 0) break;
            const x = xs(fi, W), y = ys(lerp(closes, fi), H);
            const a = (1 - s / TRAIL) * 0.5;
            pctx.fillStyle = `rgba(${glow},${a})`;
            const rr = (2.4 - (s / TRAIL) * 1.8) * DPR;
            pctx.beginPath(); pctx.arc(x, y, Math.max(0.4 * DPR, rr), 0, 6.28); pctx.fill();
          }
          // head bead + halo
          const hx = xs(tp, W), hy = ys(lerp(closes, tp), H);
          const halo = pctx.createRadialGradient(hx, hy, 0, hx, hy, 13 * DPR);
          halo.addColorStop(0, `rgba(${glow},0.7)`); halo.addColorStop(1, `rgba(${glow},0)`);
          pctx.fillStyle = halo; pctx.beginPath(); pctx.arc(hx, hy, 13 * DPR, 0, 6.28); pctx.fill();
          pctx.fillStyle = "#f4fbff"; pctx.beginPath(); pctx.arc(hx, hy, 2.6 * DPR, 0, 6.28); pctx.fill();
        }
      }

      // stream particles + travelling glow
      const glowPos = reduced ? N - 1 : (t * 0.02) % (N - 1);
      for (const sp of stream) {
        if (!reduced) { sp.fi += 0.03; if (sp.fi > N - 1) sp.fi -= N - 1; }
        const x = xs(sp.fi, W), base = ys(lerp(closes, sp.fi), H);
        const mo = lerp(deltas, sp.fi) / maxD;
        const near = Math.max(0, 1 - Math.abs(sp.fi - glowPos) / 8);
        const tw = 0.4 + 0.6 * Math.sin(t * 0.004 + sp.ph);
        const a2 = (0.1 + mo * 0.4 + near * 0.5) * tw;
        pctx.fillStyle = near > 0.4 ? `rgba(190,235,255,${a2})` : `rgba(234,240,247,${a2})`;
        pctx.fillRect(x, base + sp.j, sp.sz * DPR, sp.sz * DPR);
      }

      // live playhead
      const ex = xs(N - 1, W), ey = ys(closes[N - 1], H), pulse = reduced ? 1 : 0.55 + 0.45 * Math.sin(t * 0.004);
      const pg = pctx.createRadialGradient(ex, ey, 0, ex, ey, 16 * DPR);
      pg.addColorStop(0, `rgba(${glow},${0.5 * pulse})`); pg.addColorStop(1, `rgba(${glow},0)`);
      pctx.fillStyle = pg; pctx.beginPath(); pctx.arc(ex, ey, 16 * DPR, 0, 6.28); pctx.fill();
      pctx.fillStyle = "#eaf0f7"; pctx.beginPath(); pctx.arc(ex, ey, 3 * DPR, 0, 6.28); pctx.fill();

      pctx.globalCompositeOperation = "source-over";
      // price tag
      pctx.fillStyle = `rgba(${glow},0.16)`; pctx.fillRect(W - AX, ey - 9 * DPR, AX, 18 * DPR);
      pctx.fillStyle = "#eaf0f7"; pctx.font = `${10 * DPR}px 'Archivo Variable', ui-sans-serif, sans-serif`; pctx.textBaseline = "middle"; pctx.textAlign = "left";
      pctx.fillText(closes[N - 1].toFixed(2), W - AX + 4 * DPR, ey);

      // hover crosshair + readout
      if (hoverX != null) {
        const fi = Math.max(0, Math.min(N - 1, ((hoverX - PAD) / (W - PAD * 2 - AX)) * (N - 1)));
        const hx = xs(fi, W), hv = lerp(closes, fi), hy = ys(hv, H);
        pctx.strokeStyle = "rgba(234,240,247,0.28)"; pctx.lineWidth = 1; pctx.setLineDash([3 * DPR, 3 * DPR]);
        pctx.beginPath(); pctx.moveTo(hx, PAD); pctx.lineTo(hx, H - PAD); pctx.stroke();
        pctx.beginPath(); pctx.moveTo(0, hy); pctx.lineTo(W - AX, hy); pctx.stroke(); pctx.setLineDash([]);
        pctx.fillStyle = "#eaf0f7"; pctx.beginPath(); pctx.arc(hx, hy, 3.5 * DPR, 0, 6.28); pctx.fill();
        pctx.strokeStyle = `rgba(${glow},0.7)`; pctx.lineWidth = 1.4 * DPR; pctx.beginPath(); pctx.arc(hx, hy, 6.5 * DPR, 0, 6.28); pctx.stroke();
        const label = `${fmtTime(fi)}  ${hv.toFixed(2)}`;
        pctx.font = `${10 * DPR}px 'Archivo Variable', ui-sans-serif, sans-serif`;
        const tw2 = pctx.measureText(label).width + 14 * DPR;
        const bx = Math.min(W - AX - tw2, Math.max(0, hx + 8 * DPR)), by = Math.max(PAD, hy - 26 * DPR);
        pctx.fillStyle = "rgba(8,12,20,0.9)"; pctx.strokeStyle = `rgba(${glow},0.4)`; pctx.lineWidth = 1;
        pctx.fillRect(bx, by, tw2, 18 * DPR); pctx.strokeRect(bx, by, tw2, 18 * DPR);
        pctx.fillStyle = "#eaf0f7"; pctx.textBaseline = "middle"; pctx.fillText(label, bx + 7 * DPR, by + 9 * DPR);
      }

      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    if (reduced) draw(0);
    const onResize = () => fit();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerleave", onLeave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, symbol, range]);
  return <canvas ref={ref} className="ana-canvas" aria-label="Intraday price, hover to scrub" />;
}

/* ------------------------------------------------------------- metrics
 * Three price-derived reads that replace the old volatility panel, each drawn
 * in the same dust + glow + live-bead motif and keyed to the selected symbol:
 *   · Momentum — a 14-period RSI as a horizontal oscillator
 *   · Trend Stretch — price vs. its rolling mean, a centred signed ribbon
 *   · Range Position — where the last print sits in the period's high–low
 * All derive from closes alone, so they work on any feed. Mono paints them
 * cyan; semantic tints each by its own directional read (green up / red down).
 */

/** Wilder's RSI over `period`, aligned to the close array (warm-up back-filled). */
function rsiSeries(closes: number[], period = 14): number[] {
  const n = closes.length;
  const out = new Array<number>(n).fill(50);
  if (n < period + 1) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) { const ch = closes[i] - closes[i - 1]; if (ch > 0) g += ch; else l -= ch; }
  g /= period; l /= period;
  out[period] = 100 - 100 / (1 + g / (l || 1e-9));
  for (let i = period + 1; i < n; i++) {
    const ch = closes[i] - closes[i - 1], up = ch > 0 ? ch : 0, dn = ch < 0 ? -ch : 0;
    g = (g * (period - 1) + up) / period; l = (l * (period - 1) + dn) / period;
    out[i] = 100 - 100 / (1 + g / (l || 1e-9));
  }
  for (let i = 0; i < period; i++) out[i] = out[period];
  return out;
}

type MetricStats = {
  closes: number[]; rsi: number[]; stretch: number[]; meanL: number[];
  rsiNow: number; rsiRising: boolean; stretchNow: number; rangePct: number; lo: number; hi: number;
};

function metricStats(candles: Candle[]): MetricStats {
  const closes = candles.map((c) => c.c);
  const n = closes.length;
  const { meanL } = channelBands(closes);
  const rsi = rsiSeries(closes);
  const stretch = closes.map((c, i) => ((c - meanL[i]) / (meanL[i] || 1)) * 100);
  const lo = Math.min(...closes), hi = Math.max(...closes);
  return {
    closes, rsi, stretch, meanL,
    rsiNow: rsi[n - 1] ?? 50,
    rsiRising: (rsi[n - 1] ?? 50) >= (rsi[n - 2] ?? 50),
    stretchNow: stretch[n - 1] ?? 0,
    rangePct: hi > lo ? ((closes[n - 1] - lo) / (hi - lo)) * 100 : 50,
    lo, hi,
  };
}

/** Card chrome shared by the three metrics: viz cell (graph + label + state)
 * beside a readout cell (big number + unit), split so the number never sits
 * over the graph. */
function MetricShell(props: {
  term: string; def: string; label: string; state: string; dir: number;
  big: ReactNode; sub: string; canvas: ReactNode; ariaLabel: string;
}) {
  const cls = props.dir >= 0 ? "up" : "dn";
  return (
    <div className="ana-metric">
      <div className="ana-metric-viz">
        {props.canvas}
        <span className="ana-lab ana-with-help ana-metric-top">{props.label}<HelpDot term={props.term} def={props.def} /></span>
        <span className={`ana-metric-state ${cls}`}>{props.state}</span>
      </div>
      <div className="ana-metric-readout">
        <span className={`ana-metric-big ana-num ${cls}`} aria-label={props.ariaLabel}>{props.big}</span>
        <span className="ana-metric-sub">{props.sub}</span>
      </div>
    </div>
  );
}

/** One animated canvas; `render` does the per-frame drawing. Rebuilds on
 * symbol/candle change, recolours live on the mono toggle, honours reduced-motion. */
function MetricCanvas({
  candles, mono, symbol, setup, render,
}: {
  candles: Candle[]; mono: boolean; symbol: string;
  setup: (n: number, dpr: number) => unknown;
  render: (ctx: CanvasRenderingContext2D, W: number, H: number, t: number, mono: boolean, dpr: number, reduced: boolean, state: unknown) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const monoRef = useRef(mono);
  monoRef.current = mono;
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || candles.length < 2) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    const state = setup(candles.length, DPR);
    const fit = () => {
      const r = c.getBoundingClientRect();
      c.width = Math.max(2, Math.round(r.width * DPR));
      c.height = Math.max(2, Math.round(r.height * DPR));
    };
    fit();
    let raf = 0, t0 = 0;
    const draw = (ts: number) => {
      if (!t0) t0 = ts;
      render(ctx, c.width, c.height, ts - t0, monoRef.current, DPR, reduced, state);
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    if (reduced) draw(0);
    const onResize = () => fit();
    window.addEventListener("resize", onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, symbol]);
  return <canvas ref={ref} className="ana-metric-canvas" aria-hidden="true" />;
}

/* ---- Aurora chart style ------------------------------------------------
 * The three metrics render in the "Aurora" cut: a smooth luminous core line
 * over a soft halo and a gradient wash, read against a reference line/band,
 * with the live point marked by a glowing bead. Theme-aware — it paints with
 * source-over (no additive blend) and reads its colours from the app's theme
 * tokens, so it sits correctly on the light paper and the dark panel alike.
 * Colour is directional (green up / red down), or the steel accent in mono. */
function cssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
/** A colour (hex or rgb[a]) reduced to an "r,g,b" triple for rgba() strings. */
function rgbParts(color: string, fallback: string): string {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) { const n = parseInt(hex[1], 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; }
  const rgb = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) return `${rgb[1]},${rgb[2]},${rgb[3]}`;
  return fallback;
}
/** The nearest opaque background behind an element — so the bead ring and the
 * value pill read as cut from whatever surface the chart actually sits on (the
 * Study's ground on desktop, the panel on mobile), not a fixed token. */
function nearestBg(el: Element | null): string {
  let n: Element | null = el;
  while (n) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && c !== "transparent" && !/rgba?\([^)]*,\s*0\)/.test(c)) return c;
    n = n.parentElement;
  }
  return cssVar("--paper", "#ffffff");
}
/** Directional line colour as "r,g,b", pulled from the live theme tokens. */
function metricRGB(mono: boolean, dir: number): string {
  if (mono) return rgbParts(cssVar("--brass", "#5f93cf"), "95,147,207");
  return dir >= 0
    ? rgbParts(cssVar("--data-up", "#1f7a4d"), "31,122,77")
    : rgbParts(cssVar("--data-down", "#b23b3b"), "178,59,59");
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

type AuroraOpts = {
  series: number[]; lo: number; hi: number; rgb: string;
  refs?: { v: number; label?: string; accent?: boolean }[];
  band?: [number, number]; tag?: string; t: number; reduced: boolean;
};
/** Paint one metric in the Aurora style into the canvas. */
function drawAurora(ctx: CanvasRenderingContext2D, W: number, H: number, DPR: number, o: AuroraOpts) {
  const { series, lo, hi, rgb } = o;
  const n = series.length;
  ctx.clearRect(0, 0, W, H);
  if (n < 2) return;
  // insets clear the card's own HTML chrome: the metric label (top-left) and
  // the state line (bottom-left) sit over the canvas, so the plot stays below
  // the first and above the second; the left inset is a small breathing margin.
  const gutter = 18 * DPR, padR = 16 * DPR, padT = 28 * DPR, padB = 30 * DPR;
  const plotW = W - gutter - padR, plotH = H - padT - padB, rng = (hi - lo) || 1;
  const X = (i: number) => gutter + (plotW * i) / (n - 1);
  const Y = (v: number) => (H - padB) - ((Math.max(lo, Math.min(hi, v)) - lo) / rng) * plotH;

  const axisRGB = rgbParts(cssVar("--rule", "#e4e9ef"), "228,233,239");
  const paper = nearestBg(ctx.canvas);

  // reference band (value units) — the thing the curve is read against
  if (o.band) {
    const yA = Y(o.band[1]), yB = Y(o.band[0]);
    ctx.fillStyle = `rgba(${rgb},0.08)`;
    ctx.fillRect(gutter, Math.min(yA, yB), W - gutter - padR, Math.abs(yB - yA));
  }
  // reference lines (the card's HTML chrome + readout already name the figures,
  // so the live cell carries the lines without their own numeric axis labels)
  for (const rf of o.refs || []) {
    const y = Y(rf.v);
    ctx.strokeStyle = rf.accent ? `rgba(${rgb},0.5)` : `rgba(${axisRGB},0.9)`;
    ctx.lineWidth = 1; ctx.setLineDash([3 * DPR, 4 * DPR]);
    ctx.beginPath(); ctx.moveTo(gutter, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.setLineDash([]);
  }

  const pts: [number, number][] = series.map((v, i) => [X(i), Y(v)]);
  const trace = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1]); };

  // gradient wash under the line
  trace();
  ctx.lineTo(pts[n - 1][0], H - padB); ctx.lineTo(pts[0][0], H - padB); ctx.closePath();
  const wash = ctx.createLinearGradient(0, padT, 0, H - padB);
  wash.addColorStop(0, `rgba(${rgb},0.17)`); wash.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = wash; ctx.fill();

  // halo pass (soft glow via shadow), then a crisp core
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.save();
  ctx.shadowColor = `rgba(${rgb},0.9)`; ctx.shadowBlur = 9 * DPR;
  ctx.strokeStyle = `rgba(${rgb},0.55)`; ctx.lineWidth = 2.2 * DPR; trace(); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = `rgb(${rgb})`; ctx.lineWidth = 2 * DPR; trace(); ctx.stroke();

  // live bead at the present
  const [nx, ny] = pts[n - 1];
  const pulse = o.reduced ? 1 : 0.6 + 0.4 * Math.sin(o.t * 0.004);
  const halo = ctx.createRadialGradient(nx, ny, 0, nx, ny, 12 * DPR);
  halo.addColorStop(0, `rgba(${rgb},${0.5 * pulse})`); halo.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(nx, ny, 12 * DPR, 0, 6.2832); ctx.fill();
  ctx.fillStyle = `rgb(${rgb})`; ctx.beginPath(); ctx.arc(nx, ny, 3.4 * DPR, 0, 6.2832); ctx.fill();
  ctx.lineWidth = 1.5 * DPR; ctx.strokeStyle = paper;
  ctx.beginPath(); ctx.arc(nx, ny, 3.4 * DPR, 0, 6.2832); ctx.stroke();

  // optional "now" value pill, placed left of the bead and clamped into the plot
  if (o.tag) {
    ctx.font = `700 ${10.5 * DPR}px "Archivo Variable", ui-sans-serif, sans-serif`;
    const tw = ctx.measureText(o.tag).width + 12 * DPR, th = 17 * DPR;
    let tx = nx - tw - 9 * DPR;
    if (tx < gutter + 2 * DPR) tx = Math.min(nx + 9 * DPR, W - padR - tw);
    const ty = Math.max(padT, Math.min(ny - th / 2, H - padB - th));
    roundRect(ctx, tx, ty, tw, th, 8 * DPR);
    ctx.fillStyle = paper; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${rgb},0.9)`; ctx.stroke();
    ctx.fillStyle = `rgb(${rgb})`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(o.tag, tx + tw / 2, ty + th / 2 + 0.5 * DPR);
  }
}

export function Metrics({ candles, mono, symbol }: { candles: Candle[]; mono: boolean; symbol: string }) {
  const s = useMemo(() => metricStats(candles), [candles]);
  const momState = s.rsiNow > 70 ? "Overbought" : s.rsiNow < 30 ? "Oversold" : s.rsiRising ? "Firm · rising" : "Softening";
  const trendState = Math.abs(s.stretchNow) < 0.3 ? "Near fair" : s.stretchNow > 0 ? "Extended up" : "Extended down";
  const rangeState = s.rangePct > 80 ? "Near highs" : s.rangePct < 20 ? "Near lows" : "Mid-range";

  // Momentum — horizontal RSI oscillator with 30/70 zones + dust + live bead.
  const momCanvas = (
    <MetricCanvas
      candles={candles} mono={mono} symbol={symbol}
      setup={() => null}
      render={(ctx, W, H, t, m, DPR, reduced) => {
        const rsi = s.rsi;
        let dmin = Infinity, dmax = -Infinity;
        for (const v of rsi) { if (v < dmin) dmin = v; if (v > dmax) dmax = v; }
        const lo = Math.min(25, Math.floor(dmin / 5) * 5), hi = Math.max(75, Math.ceil(dmax / 5) * 5);
        drawAurora(ctx, W, H, DPR, {
          series: rsi, lo, hi, rgb: metricRGB(m, s.rsiRising ? 1 : -1),
          refs: [{ v: 70 }, { v: 30 }],
          tag: s.rsiNow.toFixed(0), t, reduced,
        });
      }}
    />
  );

  // Trend Stretch — centred signed ribbon of price-vs-mean, comet head at now.
  const trendCanvas = (
    <MetricCanvas
      candles={candles} mono={mono} symbol={symbol}
      setup={() => null}
      render={(ctx, W, H, t, m, DPR, reduced) => {
        const stretch = s.stretch;
        let sMax = 0.6; for (const v of stretch) sMax = Math.max(sMax, Math.abs(v));
        sMax *= 1.15; // headroom so the curve and the fair line clear the edges
        drawAurora(ctx, W, H, DPR, {
          series: stretch, lo: -sMax, hi: sMax, rgb: metricRGB(m, s.stretchNow),
          refs: [{ v: 0, accent: true }],
          tag: `${s.stretchNow >= 0 ? "+" : ""}${s.stretchNow.toFixed(1)}%`, t, reduced,
        });
      }}
    />
  );

  // Range Position — vertical thermometer, bead in the right half, clear of label.
  const rangeCanvas = (
    <MetricCanvas
      candles={candles} mono={mono} symbol={symbol}
      setup={() => null}
      render={(ctx, W, H, t, m, DPR, reduced) => {
        // where each close sat inside the window's high–low, ending at rangePct
        const span = (s.hi - s.lo) || 1;
        const pos = s.closes.map((c) => ((c - s.lo) / span) * 100);
        drawAurora(ctx, W, H, DPR, {
          series: pos, lo: 0, hi: 100, rgb: metricRGB(m, s.rangePct - 50),
          band: [0, 15], // the session floor the print is loitering near
          tag: `${s.rangePct.toFixed(0)}%`, t, reduced,
        });
      }}
    />
  );

  return (
    <div className="ana-metrics" aria-label="Price metrics">
      <MetricShell
        term="Momentum · RSI 14" def={DEFS.momentum} label="Momentum · RSI 14"
        state={momState} dir={s.rsiRising ? 1 : -1}
        big={s.rsiNow.toFixed(0)} sub="of 100" canvas={momCanvas}
        ariaLabel={`Momentum RSI ${s.rsiNow.toFixed(0)} of 100`}
      />
      <MetricShell
        term="Trend Stretch" def={DEFS.trend} label="Trend Stretch · vs mean"
        state={trendState} dir={s.stretchNow}
        big={`${s.stretchNow >= 0 ? "+" : ""}${s.stretchNow.toFixed(1)}%`}
        sub={s.stretchNow >= 0 ? "above fair" : "below fair"} canvas={trendCanvas}
        ariaLabel={`Trend stretch ${s.stretchNow.toFixed(1)} percent from mean`}
      />
      <MetricShell
        term="Range Position" def={DEFS.rangePos} label="Range Position · session"
        state={rangeState} dir={s.rangePct - 50}
        big={<>{s.rangePct.toFixed(0)}<span className="ana-metric-pct">%</span></>}
        sub="of hi–lo" canvas={rangeCanvas}
        ariaLabel={`Range position ${s.rangePct.toFixed(0)} percent of high-low`}
      />
    </div>
  );
}
