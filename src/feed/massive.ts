import type {
  Candle,
  ChartRange,
  DividendInfo,
  Feed,
  FeedDiagnostics,
  LookupResult,
  MarketEvent,
  NewsCardItem,
  NewsHeadline,
  Quote,
  SymbolProfile,
} from "./types";
import { SEED } from "../agent/seed";

/*
 * A real market-data adapter for Massive (massive.com).
 *
 * Massive is a Polygon.io-compatible market-data API — same base shapes, same
 * endpoints — so this adapter speaks that dialect. Notes, kept honest:
 *   - Massive (like Polygon) sends no CORS headers, so a browser can't call it
 *     directly — the response is blocked before our code sees it. Two modes:
 *       · Proxied (production): baseUrl points at the market-data proxy (see
 *         /proxy), which holds the key server-side and forwards the call. No key
 *         in the browser, no CORS wall.
 *       · Direct: baseUrl is api.massive.com and the key rides in the `apiKey`
 *         query string. Works only where CORS isn't enforced (server/tests).
 *   - Quotes come from the batched snapshot endpoint: one call covers every
 *     symbol, so a poll is a single request rather than a fan-out.
 *   - Indices aren't part of the US-stocks snapshot, so we skip them and leave
 *     those rows to their registry defaults.
 *   - Earnings dates aren't part of the core stocks API, so events() returns
 *     nothing rather than calling an endpoint that may not be on the plan.
 *   - Cause is not the feed's job: the attributor supplies it from company news.
 *
 * lastDiagnostics() reports how the most recent poll went, so the UI can show
 * whether live data is actually flowing and why not when it isn't.
 */
const DIRECT_BASE = "https://api.massive.com";

export interface MassiveOptions {
  /** API base. Direct: https://api.massive.com. Proxied: your market-proxy URL. */
  baseUrl?: string;
  /** The Massive key, for direct calls. Omit in proxy mode — the worker holds it. */
  apiKey?: string;
}

/** Massive is Polygon-shaped; these are the pieces of its snapshot we read. */
interface Snap {
  ticker?: string;
  todaysChangePerc?: number;
  day?: Agg;
  prevDay?: Agg;
  min?: Agg;
  lastTrade?: { p?: number };
}
interface Agg {
  o?: number;
  h?: number;
  l?: number;
  c?: number;
}

export class MassiveFeed implements Feed {
  readonly name = "massive";
  // One batched snapshot call per poll, so 15s stays well under any free ceiling.
  readonly pollMs = 15_000;

  private diag: FeedDiagnostics = { ok: 0, failed: 0 };
  private readonly base: string;
  private readonly apiKey: string;

  constructor(opts: MassiveOptions = {}) {
    this.base = (opts.baseUrl ?? DIRECT_BASE).replace(/\/$/, "");
    this.apiKey = opts.apiKey ?? "";
  }

  lastDiagnostics(): FeedDiagnostics {
    return this.diag;
  }

  private url(path: string, params: Record<string, string> = {}): string {
    const u = new URL(this.base + path);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    // Direct mode carries the key; proxy mode leaves it to the worker.
    if (this.apiKey) u.searchParams.set("apiKey", this.apiKey);
    return u.toString();
  }

  async quotes(symbols: string[]): Promise<Quote[]> {
    const equities = symbols.filter((s) => !isIndex(s));
    if (equities.length === 0) {
      this.diag = { ok: 0, failed: 0 };
      return [];
    }
    try {
      const res = await fetch(
        this.url("/v2/snapshot/locale/us/markets/stocks/tickers", {
          tickers: equities.join(","),
        }),
      );
      if (!res.ok) {
        this.diag = { ok: 0, failed: equities.length, error: httpReason(res.status) };
        console.warn(`[Bramwell] live feed: 0/${equities.length} quotes — ${this.diag.error}`);
        return [];
      }
      const d = (await res.json()) as { tickers?: Snap[] };
      const rows = Array.isArray(d.tickers) ? d.tickers : [];
      const out: Quote[] = [];
      let sample: { symbol: string; price: number } | undefined;
      for (const t of rows) {
        const symbol = t.ticker?.toUpperCase();
        if (!symbol) continue;
        const price = snapPrice(t);
        if (price <= 0) continue;
        const quote: Quote = {
          symbol,
          price,
          changePct: typeof t.todaysChangePerc === "number" ? t.todaysChangePerc : 0,
        };
        const prev = prevSessionPct(t.prevDay);
        if (prev !== undefined) quote.prevChangePct = prev;
        out.push(quote);
        if (!sample) sample = { symbol, price };
      }
      const ok = out.length;
      const failed = equities.length - ok;
      this.diag = { ok, failed, sample, error: ok === 0 ? "no data for symbols" : undefined };
      if (ok === 0) {
        console.warn(`[Bramwell] live feed: 0/${equities.length} quotes — no data`);
      }
      return out;
    } catch (e) {
      // A thrown fetch in the browser is almost always CORS or offline.
      const error =
        e instanceof TypeError ? "request blocked (CORS or offline)" : "request error";
      this.diag = { ok: 0, failed: equities.length, error };
      console.warn(`[Bramwell] live feed: 0/${equities.length} quotes — ${error}`);
      return [];
    }
  }

  /** Look up any ticker: confirm it has a live snapshot, then fetch its name. */
  async lookup(symbol: string): Promise<LookupResult | null> {
    const s = symbol.trim().toUpperCase();
    try {
      const res = await fetch(
        this.url(`/v2/snapshot/locale/us/markets/stocks/tickers/${encodeURIComponent(s)}`),
      );
      if (!res.ok) return null;
      const d = (await res.json()) as { ticker?: Snap };
      const t = d.ticker;
      const price = t ? snapPrice(t) : 0;
      if (price <= 0) return null;
      const name = (await this.tickerName(s)) ?? s;
      return {
        symbol: s,
        name,
        price,
        changePct: typeof t?.todaysChangePerc === "number" ? t!.todaysChangePerc : 0,
      };
    } catch {
      return null;
    }
  }

  /** Find a ticker by company name via Massive's reference search. */
  async search(query: string): Promise<{ symbol: string; name: string } | null> {
    const hits = await this.suggest(query);
    return hits[0] ?? null;
  }

  /** Typeahead: the closest US-listed matches for a partial name or symbol. */
  async suggest(query: string): Promise<{ symbol: string; name: string }[]> {
    const q = query.trim();
    if (q.length < 1) return [];
    try {
      const res = await fetch(
        this.url("/v3/reference/tickers", {
          search: q,
          market: "stocks",
          active: "true",
          limit: "8",
        }),
      );
      if (!res.ok) return [];
      const d = (await res.json()) as {
        results?: Array<{ ticker?: string; name?: string }>;
      };
      const results = Array.isArray(d.results) ? d.results : [];
      const seen = new Set<string>();
      const out: { symbol: string; name: string }[] = [];
      for (const r of results) {
        const sym = r.ticker?.toUpperCase();
        if (!sym || seen.has(sym)) continue;
        seen.add(sym);
        out.push({ symbol: sym, name: (r.name ?? sym).trim() });
        if (out.length >= 6) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  /** Recent company-news headlines, newest first. */
  async news(symbol: string): Promise<NewsHeadline[]> {
    try {
      const res = await fetch(
        this.url("/v2/reference/news", {
          ticker: symbol.trim().toUpperCase(),
          order: "desc",
          sort: "published_utc",
          limit: "8",
        }),
      );
      if (!res.ok) return [];
      const d = (await res.json()) as {
        results?: Array<{
          title?: string;
          article_url?: string;
          published_utc?: string;
          publisher?: { name?: string };
        }>;
      };
      const raw = Array.isArray(d.results) ? d.results : [];
      return raw
        .filter((r) => r.title && r.published_utc)
        .map((r) => ({
          headline: (r.title as string).trim(),
          source: r.publisher?.name?.trim() || "unknown",
          url: r.article_url,
          datetime: Date.parse(r.published_utc as string),
        }))
        .filter((r) => Number.isFinite(r.datetime))
        .sort((a, b) => b.datetime - a.datetime)
        .slice(0, 8);
    } catch {
      return [];
    }
  }

  /**
   * Latest news across several names in ONE request. Rather than a request per
   * name (which bursts past the plan's per-minute rate limit), this pulls the
   * recent news feed once and keeps the articles tagged — by Massive's own
   * `tickers` list — to one of the given names. Each kept article is attributed
   * to the first of the user's names it mentions. Newest first; [] on error.
   */
  async latestNewsAcross(symbols: string[], limit = 60): Promise<NewsCardItem[]> {
    const want = new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean));
    if (want.size === 0) return [];
    try {
      const res = await fetch(
        this.url("/v2/reference/news", {
          order: "desc",
          sort: "published_utc",
          limit: String(limit),
        }),
      );
      if (!res.ok) return [];
      const d = (await res.json()) as {
        results?: Array<{
          title?: string;
          article_url?: string;
          published_utc?: string;
          publisher?: { name?: string };
          tickers?: string[];
        }>;
      };
      const raw = Array.isArray(d.results) ? d.results : [];
      const out: NewsCardItem[] = [];
      for (const r of raw) {
        if (!r.title || !r.published_utc) continue;
        const datetime = Date.parse(r.published_utc);
        if (!Number.isFinite(datetime)) continue;
        const match = (r.tickers ?? []).map((t) => t.toUpperCase()).find((t) => want.has(t));
        if (!match) continue;
        out.push({
          symbol: match,
          headline: r.title.trim(),
          source: r.publisher?.name?.trim() || "unknown",
          url: r.article_url,
          datetime,
        });
      }
      return out.sort((a, b) => b.datetime - a.datetime);
    } catch {
      return [];
    }
  }

  /**
   * A fuller snapshot for the detail drawer: the day's OHLC and prior close from
   * the snapshot, plus the name and market cap from ticker reference. Any part
   * can fail without sinking the drawer — we return whatever came back.
   */
  async profile(symbol: string): Promise<SymbolProfile | null> {
    const s = symbol.trim().toUpperCase();
    try {
      const res = await fetch(
        this.url(`/v2/snapshot/locale/us/markets/stocks/tickers/${encodeURIComponent(s)}`),
      );
      if (!res.ok) return null;
      const d = (await res.json()) as { ticker?: Snap };
      const t = d.ticker;
      const price = t ? snapPrice(t) : 0;
      if (!t || price <= 0) return null;

      const out: SymbolProfile = {
        symbol: s,
        name: s,
        price,
        changePct: typeof t.todaysChangePerc === "number" ? t.todaysChangePerc : 0,
        open: num(t.day?.o),
        high: num(t.day?.h),
        low: num(t.day?.l),
        prevClose: num(t.prevDay?.c),
      };

      // Name + market cap (reference), best-effort — the drawer only shows what
      // actually arrives.
      try {
        const rr = await fetch(
          this.url(`/v3/reference/tickers/${encodeURIComponent(s)}`),
        );
        if (rr.ok) {
          const r = (await rr.json()) as {
            results?: { name?: string; market_cap?: number };
          };
          if (r.results?.name && r.results.name.trim()) out.name = r.results.name.trim();
          // Massive reports market cap in absolute currency; the app's unit is millions.
          const cap = num(r.results?.market_cap);
          if (cap !== undefined) out.marketCapM = cap / 1e6;
        }
      } catch {
        /* name/cap are niceties */
      }

      return out;
    } catch {
      return null;
    }
  }

  /** A price series for the chart card, from Massive's aggregate bars. */
  async candles(symbol: string, range: ChartRange): Promise<Candle[] | null> {
    const now = Date.now();
    const span = range === "1D" ? 86_400_000 : range === "1W" ? 7 * 86_400_000 : 31 * 86_400_000;
    const [mult, timespan] =
      range === "1D" ? ["5", "minute"] : range === "1W" ? ["30", "minute"] : ["1", "day"];
    const from = now - span;
    try {
      const res = await fetch(
        this.url(
          `/v2/aggs/ticker/${encodeURIComponent(symbol.trim().toUpperCase())}/range/${mult}/${timespan}/${from}/${now}`,
          { adjusted: "true", sort: "asc", limit: "5000" },
        ),
      );
      if (!res.ok) return null;
      const d = (await res.json()) as { results?: Array<{ t?: number; c?: number }> };
      const rows = Array.isArray(d.results) ? d.results : [];
      const out: Candle[] = [];
      for (const r of rows) {
        if (typeof r.c === "number" && typeof r.t === "number") out.push({ t: r.t, c: r.c });
      }
      return out.length >= 2 ? out : null;
    } catch {
      return null;
    }
  }

  /**
   * Dividend info from Massive's reference endpoint: the most recent cash
   * dividend gives a real ex-/pay-date and per-payment amount. Non-payers are
   * omitted. Yield needs a live price the calendar doesn't carry, so it's left
   * unset rather than guessed.
   */
  async dividends(symbols: string[]): Promise<DividendInfo[]> {
    const out: DividendInfo[] = [];
    await Promise.all(
      symbols.slice(0, 24).map(async (symbol) => {
        const s = symbol.trim().toUpperCase();
        try {
          const res = await fetch(
            this.url("/v3/reference/dividends", {
              ticker: s,
              limit: "1",
              order: "desc",
              sort: "ex_dividend_date",
            }),
          );
          if (!res.ok) return;
          const d = (await res.json()) as {
            results?: Array<{
              cash_amount?: number;
              ex_dividend_date?: string;
              pay_date?: string;
              frequency?: number;
            }>;
          };
          const r = d.results?.[0];
          const amount = num(r?.cash_amount);
          if (!r || amount === undefined || !r.ex_dividend_date) return;
          const frequency = r.frequency && r.frequency > 0 ? r.frequency : 4;
          out.push({
            symbol: s,
            amount,
            frequency,
            annualPerShare: amount * frequency,
            exDate: r.ex_dividend_date,
            payDate: r.pay_date || r.ex_dividend_date,
            estimated: false,
          });
        } catch {
          /* one symbol failing shouldn't sink the card */
        }
      }),
    );
    return out;
  }

  /** Upcoming earnings aren't part of the core stocks API — none to report. */
  async events(_symbols: string[]): Promise<MarketEvent[]> {
    return [];
  }

  /** The company name from ticker reference, or null. */
  private async tickerName(symbol: string): Promise<string | null> {
    try {
      const rr = await fetch(this.url(`/v3/reference/tickers/${encodeURIComponent(symbol)}`));
      if (!rr.ok) return null;
      const r = (await rr.json()) as { results?: { name?: string } };
      const name = r.results?.name?.trim();
      return name ? name : null;
    } catch {
      return null;
    }
  }
}

/** Best available price from a snapshot: last trade, last minute, day, prior. */
function snapPrice(t: Snap): number {
  const candidates = [t.lastTrade?.p, t.min?.c, t.day?.c, t.prevDay?.c];
  for (const v of candidates) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

/** The prior session's own percent change, from its open→close. */
function prevSessionPct(prev: Agg | undefined): number | undefined {
  const o = prev?.o;
  const c = prev?.c;
  if (typeof o === "number" && typeof c === "number" && o > 0) {
    return ((c - o) / o) * 100;
  }
  return undefined;
}

/** A finite positive number, or undefined. */
function num(v: number | undefined): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v !== 0 ? v : undefined;
}

function httpReason(status: number): string {
  if (status === 401 || status === 403) return `unauthorized (${status}) — check your key`;
  if (status === 429) return "rate limited (429) — too many requests";
  return `HTTP ${status}`;
}

function isIndex(symbol: string): boolean {
  return SEED.some((i) => i.symbol === symbol && i.kind === "index");
}
