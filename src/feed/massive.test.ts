import { describe, it, expect, afterEach, vi } from "vitest";
import { MassiveFeed } from "./massive";

/*
 * MassiveFeed speaks the Polygon-compatible snapshot dialect. These prove the
 * parts most likely to drift: which field becomes the price, the change mapping,
 * the prior-session derivation, index skipping, and honest diagnostics on
 * failure — all without touching the network.
 */
function stubFetch(payload: unknown, ok = true, status = 200) {
  const fn = vi.fn(async () => ({
    ok,
    status,
    json: async () => payload,
  })) as unknown as typeof fetch;
  globalThis.fetch = fn;
  return fn;
}

afterEach(() => {
  vi.restoreAllMocks();
  // @ts-expect-error — remove the stub between tests
  delete globalThis.fetch;
});

describe("MassiveFeed.quotes", () => {
  it("reads price and change from the batched snapshot", async () => {
    stubFetch({
      tickers: [
        {
          ticker: "AAPL",
          todaysChangePerc: 2.5,
          lastTrade: { p: 191.2 },
          day: { o: 188, h: 192, l: 187, c: 190.5 },
          prevDay: { o: 185, c: 186.5 },
        },
      ],
    });
    const feed = new MassiveFeed({ apiKey: "k" });
    const quotes = await feed.quotes(["AAPL"]);
    expect(quotes).toHaveLength(1);
    expect(quotes[0].symbol).toBe("AAPL");
    expect(quotes[0].price).toBe(191.2); // last trade wins
    expect(quotes[0].changePct).toBe(2.5);
    // prior session: (186.5 - 185) / 185 * 100
    expect(quotes[0].prevChangePct).toBeCloseTo(0.8108, 3);
  });

  it("falls back to the day close when there's no last trade", async () => {
    stubFetch({
      tickers: [{ ticker: "MSFT", todaysChangePerc: -1, day: { c: 410.25 }, prevDay: {} }],
    });
    const feed = new MassiveFeed({ apiKey: "k" });
    const quotes = await feed.quotes(["MSFT"]);
    expect(quotes[0].price).toBe(410.25);
    expect(quotes[0].prevChangePct).toBeUndefined(); // no prior open/close
  });

  it("batches every requested symbol into one call and skips indices", async () => {
    const fetchFn = stubFetch({
      tickers: [
        { ticker: "AAPL", todaysChangePerc: 1, lastTrade: { p: 100 } },
        { ticker: "MSFT", todaysChangePerc: 1, lastTrade: { p: 200 } },
      ],
    });
    const feed = new MassiveFeed({ apiKey: "k" });
    await feed.quotes(["AAPL", "MSFT", "SPX"]); // SPX is a seeded index
    expect(fetchFn).toHaveBeenCalledTimes(1); // one batched request
    const url = (fetchFn as unknown as { mock: { calls: string[][] } }).mock.calls[0][0];
    expect(url).toContain("tickers=AAPL%2CMSFT"); // index dropped
    expect(url).not.toContain("SPX");
  });

  it("reports the reason on an HTTP error, and returns no quotes", async () => {
    stubFetch({}, false, 401);
    const feed = new MassiveFeed({ apiKey: "k" });
    const quotes = await feed.quotes(["AAPL"]);
    expect(quotes).toEqual([]);
    const diag = feed.lastDiagnostics();
    expect(diag.ok).toBe(0);
    expect(diag.error).toMatch(/unauthorized/);
  });

  it("hits the proxy base and never leaks a key when proxied", async () => {
    const fetchFn = stubFetch({ tickers: [{ ticker: "AAPL", todaysChangePerc: 1, lastTrade: { p: 100 } }] });
    const feed = new MassiveFeed({ baseUrl: "https://bramwell-market.example.dev" });
    await feed.quotes(["AAPL"]);
    const url = (fetchFn as unknown as { mock: { calls: string[][] } }).mock.calls[0][0];
    expect(url).toContain("https://bramwell-market.example.dev/v2/snapshot"); // proxy base
    expect(url).not.toContain("apiKey"); // the worker injects it, not us
    expect(url).not.toContain("api.massive.com");
  });
});
