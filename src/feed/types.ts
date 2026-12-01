import type { Cause } from "../agent/types";

/*
 * The feed seam.
 *
 * The agent brain reads a synchronous snapshot (the Market). A Feed is where
 * that snapshot comes from — simulated today, a real provider tomorrow. The
 * brain never touches this; swapping feeds changes the data, not the butler.
 */

export interface Quote {
  symbol: string;
  /** Latest price. */
  price: number;
  /** Percent change so far today, e.g. 7.21 for +7.21%. */
  changePct: number;
  /** Prior-session percent change, when the feed can supply it. */
  prevChangePct?: number;
  /**
   * A probable cause for the move, if the feed can attribute one.
   *   - `undefined` → leave whatever the registry already had.
   *   - `null`      → explicitly no established cause (drives "no reason yet").
   * A real price feed has no causes; attribution is a separate, harder problem,
   * and null here is the honest answer until it's wired.
   */
  cause?: Cause | null;
}

export interface FeedDiagnostics {
  ok: number;
  failed: number;
  error?: string;
  sample?: { symbol: string; price: number };
}

export interface LookupResult {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
}

/** The ranges the price chart card can request. */
export type ChartRange = "1D" | "1W" | "1M";

/** One point on a price chart: a timestamp and the close at it. */
export interface Candle {
  /** Epoch milliseconds. */
  t: number;
  /** Close (or last) price at that time. */
  c: number;
}

/** A recent news headline for a company. */
export interface NewsHeadline {
  headline: string;
  source: string;
  url?: string;
  /** Epoch milliseconds. */
  datetime: number;
}

/** A headline tagged with the name it was fetched under — for the news card,
 *  which merges headlines across several of the user's names. */
export interface NewsCardItem extends NewsHeadline {
  symbol: string;
}

/**
 * A fuller snapshot of one instrument, for the detail drawer: the day's range,
 * the 52-week range, and a few key figures. Everything past price/name is
 * optional, because a given feed may not carry it — the drawer shows only what
 * it actually has rather than inventing a number.
 */
export interface SymbolProfile {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  /** Today's session figures, when the feed supplies them. */
  open?: number;
  high?: number;
  low?: number;
  prevClose?: number;
  /** Trailing 52-week extremes. */
  week52High?: number;
  week52Low?: number;
  /** Market capitalisation, in millions of currency units (Finnhub's unit). */
  marketCapM?: number;
}

/**
 * A company's dividend, for the dividend card. `amount` is per share for a
 * single payment; `annualPerShare` is the yearly total. Dates are the next
 * ex-/pay-dates — real when the feed has a calendar, otherwise projected
 * (`estimated: true`).
 */
export interface DividendInfo {
  symbol: string;
  /** Dividend per share, per payment. */
  amount: number;
  /** Payments per year (4 = quarterly). */
  frequency: number;
  /** Dividend per share, per year. */
  annualPerShare: number;
  /** Indicated/trailing yield in percent, when known. */
  yieldPct?: number;
  /** Next ex-dividend date, YYYY-MM-DD. */
  exDate: string;
  /** Next pay date, YYYY-MM-DD. */
  payDate: string;
  /** Whether the dates are projected rather than from a real calendar. */
  estimated: boolean;
}

/** An upcoming dated event for a symbol (earnings today; more feeds later). */
export interface MarketEvent {
  symbol: string;
  /** YYYY-MM-DD. */
  date: string;
  kind: "earnings";
  /** Before-market / after-market / during, when the feed says. */
  when?: "bmo" | "amc" | "dmh" | null;
}

export interface Feed {
  /** For diagnostics and the "which feed am I on" surface. */
  readonly name: string;
  /** Suggested polling cadence, in milliseconds. */
  readonly pollMs: number;
  /** Quotes for the requested symbols. Unknown/failed symbols are omitted. */
  quotes(symbols: string[]): Promise<Quote[]>;
  /** How the most recent poll went, when the feed tracks it. */
  lastDiagnostics?(): FeedDiagnostics;
  /**
   * Resolve a not-yet-known ticker to a real instrument (name + quote), so the
   * user can add any symbol the feed covers. Returns null if it isn't found.
   */
  lookup?(symbol: string): Promise<LookupResult | null>;
  /**
   * Find a ticker by company name (e.g. "Amazon" → AMZN). Returns the best
   * match's symbol and name, or null.
   */
  search?(query: string): Promise<{ symbol: string; name: string } | null>;
  /**
   * Typeahead: the closest matching tickers for a partial query, best first.
   */
  suggest?(query: string): Promise<{ symbol: string; name: string }[]>;
  /**
   * Upcoming dated events (earnings) for the given symbols, when the feed can
   * supply them. Empty array when it can't.
   */
  events?(symbols: string[]): Promise<MarketEvent[]>;
  /**
   * Recent news headlines for a single company, newest first. Empty when the
   * feed has none (or can't fetch news).
   */
  news?(symbol: string): Promise<NewsHeadline[]>;
  /**
   * A fuller one-symbol snapshot (day + 52-week range, key figures) for the
   * detail drawer. Null when the symbol can't be profiled.
   */
  profile?(symbol: string): Promise<SymbolProfile | null>;
  /**
   * A price series for the chart card, oldest first. Null when the feed can't
   * supply history for that range (e.g. a data plan without intraday candles) —
   * the chart then falls back to the session tape for the intraday range and
   * says so for the wider ones, rather than drawing an invented line.
   */
  candles?(symbol: string, range: ChartRange): Promise<Candle[] | null>;
  /**
   * Dividend info for the given symbols — amount, yield, and the next ex-/pay-
   * dates. Only symbols that actually pay are returned; the rest are omitted.
   */
  dividends?(symbols: string[]): Promise<DividendInfo[]>;
}
