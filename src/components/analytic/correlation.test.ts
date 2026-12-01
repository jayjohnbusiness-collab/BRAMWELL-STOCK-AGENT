import { describe, it, expect } from "vitest";
import { pearson, logReturns } from "./correlation";
import type { Candle } from "../../feed/types";

const candles = (prices: number[]): Candle[] => prices.map((c, i) => ({ t: i, c }));

describe("logReturns", () => {
  it("produces n-1 returns and is zero for a flat series", () => {
    const r = logReturns(candles([100, 100, 100, 100]));
    expect(r).toHaveLength(3);
    expect(r.every((x) => x === 0)).toBe(true);
  });
  it("skips non-positive prices", () => {
    const r = logReturns(candles([100, 0, 50]));
    expect(r.length).toBeLessThan(2);
  });
});

describe("pearson", () => {
  it("is +1 for a perfectly co-moving series", () => {
    const a = [0.01, -0.02, 0.03, -0.01, 0.02, 0.0, 0.015];
    const b = a.map((x) => x * 2.5); // same direction, scaled
    expect(pearson(a, b)).toBeCloseTo(1, 5);
  });
  it("is -1 for a perfectly inverse series", () => {
    const a = [0.01, -0.02, 0.03, -0.01, 0.02, 0.0, 0.015];
    const b = a.map((x) => -x);
    expect(pearson(a, b)).toBeCloseTo(-1, 5);
  });
  it("returns NaN when the overlap is too thin", () => {
    expect(Number.isNaN(pearson([0.1, 0.2], [0.1, 0.2]))).toBe(true);
  });
  it("aligns the two series from the most recent end", () => {
    const a = [9, 9, 9, 0.01, -0.02, 0.03, -0.01, 0.02, 0.0];
    const b = [0.01, -0.02, 0.03, -0.01, 0.02, 0.0];
    expect(pearson(a, b)).toBeCloseTo(1, 5);
  });
  it("stays within [-1, 1]", () => {
    const a = [0.03, -0.01, 0.05, -0.04, 0.02, 0.01, -0.03];
    const b = [0.01, 0.02, -0.05, 0.03, -0.02, 0.04, 0.0];
    const r = pearson(a, b);
    expect(r).toBeGreaterThanOrEqual(-1);
    expect(r).toBeLessThanOrEqual(1);
  });
});
