import { useEffect, useState } from "react";
import type { CardContext } from "../../cards/types";
import type { Instrument } from "../../agent/types";
import type { Candle } from "../../feed/types";
import { pairRho } from "./readings";

/*
 * Phase 2 — real correlation for the Study's Corr reading on mobile. We pull a
 * month of candles per held name from the account's feed (the same source the
 * chart band uses), turn each into a log-return series, and compute pairwise
 * Pearson ρ on the overlapping window. Pairs we can't cover from real data
 * (a name whose feed has no candle history — e.g. Finnhub's free tier) fall
 * back to the deterministic placeholder, and the reading is marked
 * illustrative unless every pair came from real returns.
 */

export interface LiveCorr {
  names: string[];
  /** ρ for an ordered or unordered pair; 1 on the diagonal. */
  rho: (a: string, b: string) => number;
  /** True only when every off-diagonal pair was computed from real returns. */
  computed: boolean;
}

/** Log returns from a close series (drops non-positive prices defensively). */
export function logReturns(candles: Candle[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const p0 = candles[i - 1].c;
    const p1 = candles[i].c;
    if (p0 > 0 && p1 > 0) out.push(Math.log(p1 / p0));
  }
  return out;
}

/** Pearson correlation over the most recent overlapping window; NaN if thin. */
export function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 5) return NaN;
  const ax = a.slice(a.length - n);
  const bx = b.slice(b.length - n);
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < n; i++) {
    sa += ax[i];
    sb += bx[i];
  }
  const ma = sa / n;
  const mb = sb / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = ax[i] - ma;
    const y = bx[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  const den = Math.sqrt(da * db);
  if (den === 0) return NaN;
  return Math.max(-1, Math.min(1, num / den));
}

const pk = (a: string, b: string) => [a, b].sort().join("~");

/**
 * Correlation across the held names (first five), recomputed when that set
 * changes. Returns null until the first fetch resolves; callers fall back to
 * the deterministic matrix meanwhile. Not keyed on `ctx.version`, so a
 * background quote poll doesn't trigger a candle refetch.
 */
export function useCorrelation(ctx: CardContext, held: Instrument[]): LiveCorr | null {
  const names = held.slice(0, 5).map((i) => i.symbol);
  const key = names.join(",");
  const [res, setRes] = useState<LiveCorr | null>(null);

  useEffect(() => {
    let alive = true;
    if (names.length < 2) {
      setRes(null);
      return;
    }
    Promise.all(names.map((s) => ctx.candles(s, "1M").catch(() => null)))
      .then((all) => {
        if (!alive) return;
        const rets = new Map<string, number[]>();
        names.forEach((s, i) => {
          const cs = all[i];
          if (cs && cs.length > 6) rets.set(s, logReturns(cs));
        });
        const map = new Map<string, number>();
        let allReal = true;
        for (let a = 0; a < names.length; a++)
          for (let b = a + 1; b < names.length; b++) {
            const ra = rets.get(names[a]);
            const rb = rets.get(names[b]);
            let r = ra && rb ? pearson(ra, rb) : NaN;
            if (!Number.isFinite(r)) {
              r = pairRho(names[a], names[b]);
              allReal = false;
            }
            map.set(pk(names[a], names[b]), r);
          }
        const rho = (a: string, b: string) => (a === b ? 1 : map.get(pk(a, b)) ?? pairRho(a, b));
        setRes({ names, rho, computed: allReal });
      })
      .catch(() => {
        if (alive) setRes(null);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return res;
}
