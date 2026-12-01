import { describe, it, expect } from "vitest";
import { readingData } from "./readings";
import type { Instrument } from "../../agent/types";

/** Minimal instrument fixture. */
function inst(symbol: string, over: Partial<Instrument> = {}): Instrument {
  return { symbol, name: symbol, kind: "equity", basePrice: 100, changePct: 1, prevChangePct: 0, cause: null, ...over };
}

const held: Instrument[] = [
  inst("NVDA", { sector: "Semiconductors", basePrice: 181.39, changePct: 7.21 }),
  inst("AAPL", { sector: "Technology", changePct: -1.06 }),
  inst("MSFT", { sector: "Technology", changePct: 0.21 }),
  inst("TSLA", { sector: "Autos", changePct: -3.85 }),
];

describe("readingData", () => {
  it("vol: four figures, key-levels + unusual-flow panels, illustrative", () => {
    const r = readingData("iv", "NVDA", held, held[0]);
    expect(r.title).toContain("Implied Volatility");
    expect(r.figures).toHaveLength(4);
    expect(r.figures[0].k).toBe("ATM IV");
    expect(r.panels.map((p) => p.title)).toEqual(["Key levels", "Unusual flow"]);
    expect(r.illustrative).toBe(true);
  });

  it("liquidity: depth figures and a book-wall panel", () => {
    const r = readingData("liquidity", "NVDA", held, held[0]);
    expect(r.title).toContain("Market Depth");
    expect(r.figures.map((f) => f.k)).toContain("Spread");
    expect(r.panels.map((p) => p.title)).toContain("Book wall");
  });

  it("correlation: book rho in (0,1], pair-watch + concentration panels", () => {
    const r = readingData("correlation", "NVDA", held, held[0]);
    const book = Number(r.peakVal);
    expect(book).toBeGreaterThan(0);
    expect(book).toBeLessThanOrEqual(1);
    expect(r.panels.map((p) => p.title)).toEqual(["Pair watch", "Concentration"]);
  });

  it("correlation needs at least two held names", () => {
    const r = readingData("correlation", "NVDA", [held[0]], held[0]);
    expect(r.peakVal).toBe("—");
  });

  it("is deterministic for the same name", () => {
    const a = readingData("iv", "NVDA", held, held[0]);
    const b = readingData("iv", "NVDA", held, held[0]);
    expect(a.figures).toEqual(b.figures);
    expect(a.title).toBe(b.title);
  });

  it("key levels bracket the base price", () => {
    const r = readingData("iv", "NVDA", held, held[0]);
    const kl = r.panels[0].rows;
    expect(Number(kl[0].v)).toBeGreaterThan(181.39); // resistance
    expect(Number(kl[2].v)).toBeLessThan(181.39); // support
  });
});
