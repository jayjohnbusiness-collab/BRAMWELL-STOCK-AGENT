import { useId, type ReactNode } from "react";
import type { Instrument } from "../../agent/types";
import { symSeed, type SurfaceType } from "./Surface";
import type { LiveCorr } from "./correlation";

/*
 * The Study's three reading modes, as phone-native 2D analytics (the desktop
 * keeps its 3D point-cloud surface). Each reading is a hero visual + a four-up
 * figure strip + two reading-specific panels.
 *
 * Phase 1 derives Vol and Liquidity deterministically from the focused name's
 * own seed — the SAME `symSeed` the desktop surface uses, so the two views
 * agree — and labels them "illustrative"; they become live when the Massive
 * proxy carries options chains and order-book depth. Correlation is derived
 * here too for now; Phase 2 computes it from real candle returns.
 */

export type ReadingKey = SurfaceType; // "iv" | "liquidity" | "correlation"
export type Tone = "ink" | "dim" | "up" | "down" | "live" | "warm";

export interface Figure {
  k: string;
  v: string;
  tone?: Tone;
}
export interface PanelRow {
  k: string;
  v: string;
  tone?: Tone;
}
export interface Panel {
  title: string;
  rows: PanelRow[];
  note?: string;
}
export interface Reading {
  title: string;
  sub: string;
  peakTag: string;
  peakVal: string;
  hero: ReactNode;
  figures: Figure[];
  panels: Panel[];
  illustrative: boolean;
}

const money = (n: number) => n.toFixed(2);

/** Resistance / pivot / support around a reference price (mirrors the desktop). */
function levels(base: number): Panel {
  return {
    title: "Key levels",
    rows: [
      { k: "Resistance", v: money(base * 1.021), tone: "down" },
      { k: "Pivot", v: money(base), tone: "ink" },
      { k: "Support", v: money(base * 0.979), tone: "up" },
    ],
  };
}

/* --------------------------------------------------------------- hero SVGs */

/** The implied-volatility smile — a U across strikes with the ATM dot at the
 *  base. Curvature leans a touch by the name's seed so each reads its own. */
function VolSmile({ seed }: { seed: number }) {
  // A shallow-to-deep smile; the wings lift more for higher-seed names.
  const wing = 34 + seed * 14; // y of the strike wings (lower number = higher)
  const d = `M6,${wing} C70,${wing + 52} 110,122 150,124 C190,122 230,${wing + 52} 294,${wing}`;
  return (
    <svg viewBox="0 0 300 140" preserveAspectRatio="xMidYMid meet" className="anm-svg" aria-hidden="true">
      <g className="anm-grid" strokeWidth="1">
        <line x1="0" y1="35" x2="300" y2="35" />
        <line x1="0" y1="70" x2="300" y2="70" />
        <line x1="0" y1="105" x2="300" y2="105" />
      </g>
      <path className="anm-plot" d={d} fill="none" strokeWidth="2.2" />
      <circle className="anm-plot-fill" cx="150" cy="124" r="3.6" />
      <circle className="anm-plot-fill" cx="6" cy={wing} r="2.4" />
      <circle className="anm-plot-fill" cx="294" cy={wing} r="2.4" />
    </svg>
  );
}

/** Market depth — cumulative bid (left/green) and ask (right/red) walls around
 *  the mid, the peak shifted by the book imbalance. */
function DepthChart({ imbalance }: { imbalance: number }) {
  const uid = useId().replace(/[:]/g, "");
  // Shift the meeting point by imbalance: more bid → the wall builds higher left.
  const mid = 150;
  const bidPeakY = 42 - Math.max(-10, Math.min(10, imbalance * 0.3));
  const askPeakY = 46 + Math.max(-10, Math.min(10, imbalance * 0.3));
  return (
    <svg viewBox="0 0 300 140" preserveAspectRatio="xMidYMid meet" className="anm-svg" aria-hidden="true">
      <defs>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#46c98a" stopOpacity="0.4" />
          <stop offset="1" stopColor="#46c98a" stopOpacity="0.03" />
        </linearGradient>
        <linearGradient id={`a${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e2726f" stopOpacity="0.4" />
          <stop offset="1" stopColor="#e2726f" stopOpacity="0.03" />
        </linearGradient>
      </defs>
      <path d={`M6,118 L44,100 L86,84 L120,60 L${mid},${bidPeakY} L${mid},126 L6,126 Z`} fill={`url(#b${uid})`} />
      <path className="anm-up-stroke" d={`M6,118 L44,100 L86,84 L120,60 L${mid},${bidPeakY}`} fill="none" strokeWidth="1.9" />
      <path d={`M${mid},${askPeakY} L182,70 L222,90 L262,104 L294,118 L294,126 L${mid},126 Z`} fill={`url(#a${uid})`} />
      <path className="anm-down-stroke" d={`M${mid},${askPeakY} L182,70 L222,90 L262,104 L294,118`} fill="none" strokeWidth="1.9" />
      <line className="anm-plot" x1={mid} y1="14" x2={mid} y2="126" strokeWidth="1" strokeDasharray="3 3" />
    </svg>
  );
}

/** ρ∈[-1,1] → a diverging cell colour: faint slate near zero, brand navy for
 *  strong positive, muted brass for strong negative (an inverse mover, a
 *  diversifier). Stays on the house palette in both themes. */
function rhoColor(r: number): string {
  const t = Math.max(0, Math.min(1, (Math.abs(r) - 0.1) / 0.85));
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
  if (r >= 0) return `rgb(${mix(40, 43)},${mix(58, 74)},${mix(78, 116)})`;
  return `rgb(${mix(40, 150)},${mix(58, 120)},${mix(78, 66)})`;
}

/** Correlation as ".63" / "-.12" / "1.00" — leading zero dropped, sign kept. */
function rhoShort(r: number): string {
  if (r >= 0.995) return "1.00";
  const s = r < 0 ? "-" : "";
  return `${s}${Math.abs(r).toFixed(2).slice(1)}`;
}

/** Correlation heatmap of the held names. */
function CorrMatrix({ names, rho }: { names: string[]; rho: (a: string, b: string) => number }) {
  const cols = `30px repeat(${names.length}, 1fr)`;
  return (
    <div className="anm-cm" role="img" aria-label="Correlation heatmap of your holdings">
      <div className="anm-cm-row" style={{ gridTemplateColumns: cols }}>
        <span />
        {names.map((n) => (
          <span key={n} className="anm-cm-hd">
            {n}
          </span>
        ))}
      </div>
      {names.map((r) => (
        <div className="anm-cm-row" key={r} style={{ gridTemplateColumns: cols }}>
          <span className="anm-cm-rl">{r}</span>
          {names.map((c) => {
            const v = r === c ? 1 : rho(r, c);
            return (
              <span key={c} className="anm-cm-cell" style={{ background: rhoColor(v) }}>
                {rhoShort(v)}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ derivations */

/** Deterministic pair correlation — the fallback when the feed has no candle
 *  history for a pair; symmetric and stable per pair. */
export function pairRho(a: string, b: string): number {
  if (a === b) return 1;
  const key = [a, b].sort().join("~");
  return Math.max(0.28, Math.min(0.94, 0.32 + symSeed(key) * 0.62));
}

/** Dominant sector share across the held names, for the concentration read. */
function concentration(held: Instrument[]): { pct: number; sector: string } {
  if (!held.length) return { pct: 0, sector: "—" };
  const counts = new Map<string, number>();
  for (const i of held) {
    const s = i.sector ?? "Other";
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  let top = "—";
  let max = 0;
  for (const [s, n] of counts) if (n > max) ((max = n), (top = s));
  return { pct: Math.round((max / held.length) * 100), sector: top };
}

/** The reading for the active surface + focused name. */
export function readingData(
  key: ReadingKey,
  sym: string,
  held: Instrument[],
  inst: Instrument | undefined,
  corr?: LiveCorr | null,
): Reading {
  const base = inst?.basePrice ?? 100;
  const chg = inst?.changePct ?? 0;
  const seed = symSeed(sym);

  if (key === "liquidity") {
    const spread = 0.01 + seed * 0.06;
    const imbalance = Math.round((seed - 0.45) * 52);
    const depth = 2 + seed * 6;
    const topBid = (1.4 + seed * 1.8).toFixed(1);
    const topAsk = (1.2 + seed * 1.6).toFixed(1);
    return {
      title: `${sym} · Market Depth`,
      sub: "top of book",
      peakTag: "book wall",
      peakVal: `$${depth.toFixed(1)}M`,
      hero: <DepthChart imbalance={imbalance} />,
      figures: [
        { k: "Spread", v: spread.toFixed(2), tone: "live" },
        { k: "Imbalance", v: `${imbalance >= 0 ? "+" : ""}${imbalance}% ${imbalance >= 0 ? "bid" : "ask"}`, tone: imbalance >= 0 ? "up" : "down" },
        { k: "Depth ±1%", v: `$${depth.toFixed(1)}M` },
        { k: "Top size", v: `${topBid}/${topAsk}k` },
      ],
      panels: [
        levels(base),
        {
          title: "Book wall",
          rows: [
            { k: `Bid · ${money(base * 0.995)}`, v: `${topBid}k`, tone: "up" },
            { k: `Ask · ${money(base * 1.005)}`, v: `${topAsk}k`, tone: "down" },
          ],
        },
      ],
      illustrative: true,
    };
  }

  if (key === "correlation") {
    const names = held.slice(0, 5).map((i) => i.symbol);
    const conc = concentration(held);
    if (names.length < 2) {
      return {
        title: "Your book · Correlation",
        sub: "90-day ρ",
        peakTag: "book ρ",
        peakVal: "—",
        hero: (
          <div className="anm-empty">
            Follow at least two names to see how your book moves together.
          </div>
        ),
        figures: [
          { k: "Book ρ", v: "—", tone: "live" },
          { k: "Holdings", v: `${held.length}` },
          { k: "Concentration", v: conc.pct ? `${conc.pct}%` : "—", tone: "warm" },
          { k: "Tightest", v: "—" },
        ],
        panels: [{ title: "Concentration", rows: [{ k: conc.sector, v: conc.pct ? `${conc.pct}%` : "—", tone: "warm" }] }],
        illustrative: true,
      };
    }
    // ρ comes from real candle returns when the feed supplied them, otherwise
    // from the deterministic placeholder.
    const rho = corr?.rho ?? pairRho;
    const live = !!corr?.computed;
    // book-average ρ and the tightest / loosest pairs over the active ρ
    let sum = 0;
    let count = 0;
    let tight = { pair: "", r: -Infinity };
    let loose = { pair: "", r: Infinity };
    for (let a = 0; a < names.length; a++)
      for (let b = a + 1; b < names.length; b++) {
        const r = rho(names[a], names[b]);
        sum += r;
        count++;
        if (r > tight.r) tight = { pair: `${names[a]}·${names[b]}`, r };
        if (r < loose.r) loose = { pair: `${names[a]}·${names[b]}`, r };
      }
    const bookRho = count ? sum / count : 0;
    return {
      title: "Your book · Correlation",
      sub: live ? "returns ρ · live" : "ρ · illustrative",
      peakTag: "book ρ",
      peakVal: bookRho.toFixed(2),
      hero: <CorrMatrix names={names} rho={rho} />,
      figures: [
        { k: "Book ρ", v: bookRho.toFixed(2), tone: "live" },
        { k: "Concen.", v: `${conc.pct}%`, tone: "warm" },
        { k: "Tightest", v: rhoShort(tight.r) },
        { k: "Loosest", v: rhoShort(loose.r) },
      ],
      panels: [
        {
          title: "Pair watch",
          rows: [
            { k: tight.pair, v: tight.r.toFixed(2), tone: "down" },
            { k: loose.pair, v: loose.r.toFixed(2), tone: "up" },
          ],
          note: "Tighter pairs rise and fall as one — less diversification than it looks.",
        },
        { title: "Concentration", rows: [{ k: conc.sector, v: `${conc.pct}%`, tone: "warm" }] },
      ],
      illustrative: !live,
    };
  }

  // iv (default)
  const atmIV = 20 + seed * 40 + Math.abs(chg) * 1.4;
  const peak = atmIV + 2 + seed * 2;
  const skew = (seed - 0.42) * 8;
  const term = (seed - 0.3) * 6;
  const flow: PanelRow[] = held.slice(0, 3).map((i) => ({
    k: i.symbol,
    v: `${i.changePct >= 0 ? "+" : ""}${(i.changePct * 0.55).toFixed(1)}σ ${i.changePct >= 0 ? "calls" : "puts"}`,
    tone: i.changePct >= 0 ? "up" : "down",
  }));
  return {
    title: `${sym} · Implied Volatility`,
    sub: "30-day",
    peakTag: "peak σ",
    peakVal: `${peak.toFixed(1)}%`,
    hero: <VolSmile seed={seed} />,
    figures: [
      { k: "ATM IV", v: `${atmIV.toFixed(1)}%`, tone: "live" },
      { k: "Peak σ", v: `${peak.toFixed(1)}%` },
      { k: "25Δ skew", v: `${skew >= 0 ? "+" : ""}${skew.toFixed(1)}`, tone: skew >= 0 ? "up" : "down" },
      { k: "Term", v: `${term >= 0 ? "+" : ""}${term.toFixed(1)}%`, tone: term >= 0 ? "up" : "down" },
    ],
    panels: [
      levels(base),
      {
        title: "Unusual flow",
        rows: flow,
        note: flow.length ? undefined : "Follow names to surface outsized options bets.",
      },
    ],
    illustrative: true,
  };
}
