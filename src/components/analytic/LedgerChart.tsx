import { useId, useMemo, useState, type PointerEvent } from "react";
import { HelpDot, DEFS, metricStats } from "./AnalyticView";
import type { Candle, ChartRange } from "../../feed/types";

/*
 * "Ledger line" — the phone Study's chart band and metrics (Direction A of the
 * Study charts revamp). A crisp accent line on a soft fill, with the period's
 * high and low (and, on 1D, the previous close) drawn as quiet rules; an
 * Open/High/Low/Prev strip beneath; and the three price metrics as one card of
 * labelled tracks with zones, so each number shows where it sits.
 *
 * Everything paints from the Study's theme tokens (--live, --line, --void…),
 * so it follows light, dark and the glass themes. Drag across the chart to
 * scrub a price and time.
 */

const VW = 330; // viewBox width — the SVG scales to its container
const VH = 176;
const PLOT_W = VW - 46; // right gutter carries the high / prev / low labels
const TOP = 8;
const PLOT_H = VH - 30; // bottom strip carries the time axis

function fmtPrice(v: number): string {
  return v.toFixed(2);
}

function fmtWhen(t: number, range: ChartRange): string {
  const d = new Date(t);
  return range === "1D"
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/i, "")
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export interface LedgerChartProps {
  candles: Candle[];
  range: ChartRange;
  /** Yesterday's close, drawn as a dashed rule on 1D. Omit to leave it off. */
  prevClose?: number;
}

export function LedgerChart({ candles, range, prevClose }: LedgerChartProps) {
  const gradId = useId().replace(/:/g, "");
  const [scrub, setScrub] = useState<number | null>(null);
  const geo = useMemo(() => {
    const closes = candles.map((c) => c.c);
    const n = closes.length;
    const hi = Math.max(...closes);
    const lo = Math.min(...closes);
    const showPrev = range === "1D" && prevClose != null && Number.isFinite(prevClose);
    // Pad the scale so the prev-close rule fits when it sits outside the day.
    const top = Math.max(hi, showPrev ? prevClose! : hi);
    const bot = Math.min(lo, showPrev ? prevClose! : lo);
    const pad = (top - bot || top * 0.01 || 1) * 0.08;
    const sHi = top + pad;
    const sLo = bot - pad;
    const x = (i: number) => (n > 1 ? (PLOT_W * i) / (n - 1) : 0);
    const y = (v: number) => TOP + PLOT_H * (1 - (v - sLo) / (sHi - sLo));
    const pts = closes.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const area = `${pts} ${x(n - 1).toFixed(1)},${TOP + PLOT_H} 0,${TOP + PLOT_H}`;
    return { closes, n, hi, lo, showPrev, x, y, pts, area };
  }, [candles, range, prevClose]);

  if (geo.n < 2) return <div className="ldg-empty">No prices for this range yet.</div>;

  const { closes, n, hi, lo, showPrev, x, y, pts, area } = geo;
  const last = closes[n - 1];
  const open = closes[0];
  const idx = scrub ?? n - 1;
  const mid = Math.floor((n - 1) / 2);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * VW;
    const i = Math.round((Math.min(Math.max(px, 0), PLOT_W) / PLOT_W) * (n - 1));
    setScrub(i);
  };

  // Keep the gutter labels from colliding when the rules sit close together.
  const labels: { v: number; text: string }[] = [{ v: hi, text: fmtPrice(hi) }];
  if (showPrev) labels.push({ v: prevClose!, text: "prev" });
  labels.push({ v: lo, text: fmtPrice(lo) });
  const placed: { y: number; text: string }[] = [];
  for (const l of labels.sort((a, b) => b.v - a.v)) {
    let ly = y(l.v) + 3;
    const prev = placed[placed.length - 1];
    if (prev && ly - prev.y < 11) ly = prev.y + 11;
    placed.push({ y: ly, text: l.text });
  }

  return (
    <div className="ldg">
      <div className="ldg-scrub" aria-live="polite">
        {scrub != null ? (
          <>
            <span className="ana-num">{fmtPrice(closes[idx])}</span>
            <span className="ldg-scrub-t">{fmtWhen(candles[idx].t, range)}</span>
          </>
        ) : (
          <span className="ldg-scrub-hint">Drag to read a price</span>
        )}
      </div>
      <svg
        className="ldg-svg"
        viewBox={`0 0 ${VW} ${VH}`}
        role="img"
        aria-label={`Price over the period: opened ${fmtPrice(open)}, high ${fmtPrice(hi)}, low ${fmtPrice(lo)}, last ${fmtPrice(last)}`}
        onPointerDown={onMove}
        onPointerMove={(e) => (e.buttons || e.pointerType === "mouse" ? onMove(e) : undefined)}
        onPointerLeave={() => setScrub(null)}
        onPointerUp={(e) => (e.pointerType !== "mouse" ? setScrub(null) : undefined)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ldg-fill-top" />
            <stop offset="1" className="ldg-fill-bot" />
          </linearGradient>
        </defs>
        <line className="ldg-rule" x1="0" x2={PLOT_W} y1={y(hi)} y2={y(hi)} />
        <line className="ldg-rule" x1="0" x2={PLOT_W} y1={y(lo)} y2={y(lo)} />
        {showPrev ? <line className="ldg-prev" x1="0" x2={PLOT_W} y1={y(prevClose!)} y2={y(prevClose!)} /> : null}
        <polygon points={area} fill={`url(#${gradId})`} />
        <polyline className="ldg-line" points={pts} />
        {scrub != null ? (
          <line className="ldg-cross" x1={x(idx)} x2={x(idx)} y1={TOP} y2={TOP + PLOT_H} />
        ) : null}
        <circle className="ldg-halo" cx={x(idx)} cy={y(closes[idx])} r="6" />
        <circle className="ldg-dot" cx={x(idx)} cy={y(closes[idx])} r="3" />
        {placed.map((l) => (
          <text key={l.text} className="ldg-tick" x={PLOT_W + 6} y={l.y}>
            {l.text}
          </text>
        ))}
        <text className="ldg-tick" x="0" y={VH - 4}>{fmtWhen(candles[0].t, range)}</text>
        <text className="ldg-tick" x={x(mid)} y={VH - 4} textAnchor="middle">{fmtWhen(candles[mid].t, range)}</text>
        <text className="ldg-tick" x={PLOT_W} y={VH - 4} textAnchor="end">{fmtWhen(candles[n - 1].t, range)}</text>
      </svg>
      <div className="ldg-ohlc">
        {[
          ["Open", open],
          ["High", hi],
          ["Low", lo],
          showPrev ? ["Prev", prevClose!] : ["Last", last],
        ].map(([k, v]) => (
          <div className="ldg-cell" key={k as string}>
            <div className="k">{k}</div>
            <div className="v ana-num">{fmtPrice(v as number)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

type Tone = "live" | "up" | "dn";

function Track(props: {
  label: string;
  help: { term: string; def: string };
  value: string;
  unit: string;
  state: string;
  pct: number;
  tone: Tone;
  zones: { from: number; to: number; kind: "dn" | "up" | "fair" }[];
  scale: string;
}) {
  const pct = Math.min(98, Math.max(2, props.pct));
  return (
    <div className="ldg-track">
      <div className="ldg-track-h">
        <span className="ana-lab ana-with-help">
          {props.label}
          <HelpDot term={props.help.term} def={props.help.def} />
        </span>
        <span className={`ldg-track-v ana-num ${props.tone}`}>
          {props.value}
          <small> {props.unit}</small>
        </span>
      </div>
      <div className="ldg-bar" role="img" aria-label={`${props.label}: ${props.value} ${props.unit}, ${props.state}`}>
        {props.zones.map((z) => (
          <span key={`${z.from}-${z.kind}`} className={`ldg-zone ${z.kind}`} style={{ left: `${z.from}%`, width: `${z.to - z.from}%` }} />
        ))}
        <span className={`ldg-knob ${props.tone}`} style={{ left: `${pct}%` }} />
      </div>
      <div className="ldg-track-f">
        <span className={`ldg-state ${props.tone}`}>{props.state}</span>
        <span>{props.scale}</span>
      </div>
    </div>
  );
}

export function LedgerMetrics({ candles }: { candles: Candle[] }) {
  const s = useMemo(() => metricStats(candles), [candles]);
  const rsi = Math.round(s.rsiNow);
  const momState = s.rsiNow > 70 ? "Overbought" : s.rsiNow < 30 ? "Oversold" : s.rsiRising ? "Firm · rising" : "Softening";
  const momTone: Tone = s.rsiNow > 70 ? "up" : s.rsiNow < 30 ? "dn" : "live";
  const st = s.stretchNow;
  const trendState = Math.abs(st) < 0.3 ? "Near fair" : st > 0 ? "Extended up" : "Extended down";
  const trendTone: Tone = Math.abs(st) < 0.3 ? "live" : st > 0 ? "up" : "dn";
  const rp = Math.round(s.rangePct);
  const rangeState = s.rangePct > 80 ? "Near highs" : s.rangePct < 20 ? "Near lows" : "Mid-range";
  const rangeTone: Tone = s.rangePct > 80 ? "up" : s.rangePct < 20 ? "dn" : "live";
  const sign = st > 0.05 ? "+" : st < -0.05 ? "−" : st < 0 ? "−" : "";

  return (
    <div className="ldg-metrics">
      <Track
        label="Momentum · RSI 14"
        help={{ term: "Momentum (RSI)", def: DEFS.momentum }}
        value={String(rsi)}
        unit="of 100"
        state={momState}
        pct={s.rsiNow}
        tone={momTone}
        zones={[
          { from: 0, to: 30, kind: "dn" },
          { from: 70, to: 100, kind: "up" },
        ]}
        scale="30 oversold · 70 overbought"
      />
      <Track
        label="Trend stretch · vs mean"
        help={{ term: "Trend stretch", def: DEFS.trend }}
        value={`${sign}${Math.abs(st).toFixed(1)}%`}
        unit={st >= 0 ? "above fair" : "below fair"}
        state={trendState}
        pct={50 + (Math.max(-2, Math.min(2, st)) / 2) * 50}
        tone={trendTone}
        zones={[{ from: 46, to: 54, kind: "fair" }]}
        scale="−2% · fair · +2%"
      />
      <Track
        label="Range position"
        help={{ term: "Range position", def: DEFS.rangePos }}
        value={`${rp}%`}
        unit="of hi–lo"
        state={rangeState}
        pct={s.rangePct}
        tone={rangeTone}
        zones={[
          { from: 0, to: 20, kind: "dn" },
          { from: 80, to: 100, kind: "up" },
        ]}
        scale={`${fmtPrice(s.lo)} low · ${fmtPrice(s.hi)} high`}
      />
    </div>
  );
}
