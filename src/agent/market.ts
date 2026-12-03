import type { Instrument } from "./types";
import type { Quote } from "../feed/types";
import { SEED } from "./seed";
import { resolveReference, type Resolution } from "./resolver";

export type { Resolution };

/*
 * The market read-model.
 *
 * This is the synchronous snapshot the agent brain reads: the registry of
 * instruments (names, sectors, aliases, watchlist membership) with their
 * current price, change, and cause. It does not fetch anything — a Feed
 * hydrates it via applyQuotes(). Swapping the Feed swaps the data source
 * without the brain or this class changing.
 */

export class Market {
  private instruments: Instrument[];
  /** The watchlist: the symbols the user follows. The source of truth. */
  private watched: Set<string>;
  /** The watchlist order — the member's arrangement, the sequence held() returns. */
  private order: string[];
  /** Live read of the user's positions (shares and cost per symbol), set by the app. */
  private positionsProvider: () => { symbol: string; shares: number; cost?: number }[] = () => [];

  constructor(registry: Instrument[] = SEED) {
    // Clone so the registry stays pristine and updates don't mutate module state.
    this.instruments = registry.map((i) => ({ ...i }));
    // Seed the watchlist from the registry defaults; a persisted list overrides.
    this.order = this.instruments.filter((i) => i.held).map((i) => i.symbol);
    this.watched = new Set(this.order);
    this.syncHeld();
  }

  all(): Instrument[] {
    return this.instruments;
  }

  /** Every symbol in the registry — what to ask the feed for. */
  symbols(): string[] {
    return this.instruments.map((i) => i.symbol);
  }

  equities(): Instrument[] {
    return this.instruments.filter((i) => i.kind === "equity");
  }

  index(symbol: string): Instrument | undefined {
    return this.instruments.find(
      (i) => i.kind === "index" && i.symbol === symbol,
    );
  }

  /** The instruments on the watchlist ("the ones you follow"), in member order. */
  held(): Instrument[] {
    const out: Instrument[] = [];
    for (const sym of this.order) {
      const i = this.bySymbol(sym);
      if (i) out.push(i);
    }
    return out;
  }

  /** Point the model at the user's live positions so it can weigh them. */
  setPositionsProvider(fn: () => { symbol: string; shares: number; cost?: number }[]): void {
    this.positionsProvider = fn;
  }

  /** One position's shares, current value, and gain/loss against cost, or null. */
  positionFor(symbol: string): {
    instrument: Instrument;
    shares: number;
    value: number;
    cost: number;
    gain: number;
    gainPct: number;
  } | null {
    const sym = symbol.toUpperCase();
    const p = this.positionsProvider().find((q) => q.symbol.toUpperCase() === sym);
    const instrument = this.bySymbol(sym);
    if (!p || !instrument) return null;
    const price = instrument.basePrice;
    const value = p.shares * price;
    const cost = p.cost ?? 0;
    const gain = cost > 0 ? p.shares * (price - cost) : 0;
    const gainPct = cost > 0 ? ((price - cost) / cost) * 100 : 0;
    return { instrument, shares: p.shares, value, cost, gain, gainPct };
  }

  /**
   * A compact, grounded snapshot of everything the AI fallback is allowed to
   * reason over — the book, the watchlist, the indices — with real figures only.
   * Passed to the model so it answers free-form questions from live data instead
   * of inventing numbers. Carries no keys or anything beyond market/position data.
   */
  snapshot(): {
    asOf: string;
    totalValue: number;
    holdings: {
      symbol: string;
      name: string;
      sector: string | null;
      shares: number;
      price: number;
      dayChangePct: number;
      value: number;
      weightPct: number;
      gainPctVsCost: number | null;
    }[];
    watchlist: { symbol: string; name: string; sector: string | null; price: number; dayChangePct: number }[];
    indices: { name: string; dayChangePct: number }[];
  } {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const held = this.holdingsByValue();
    const total = held.reduce((s, r) => s + r.value, 0);
    const holdings = held.map((r) => {
      const pos = this.positionFor(r.instrument.symbol);
      return {
        symbol: r.instrument.symbol,
        name: r.instrument.name,
        sector: r.instrument.sector ?? null,
        shares: r.shares,
        price: r2(r.instrument.basePrice),
        dayChangePct: r2(r.instrument.changePct),
        value: Math.round(r.value),
        weightPct: Math.round(r.weight * 100),
        gainPctVsCost: pos && pos.cost > 0 ? Math.round(pos.gainPct) : null,
      };
    });
    const watchlist = this.held().map((i) => ({
      symbol: i.symbol,
      name: i.name,
      sector: i.sector ?? null,
      price: r2(i.basePrice),
      dayChangePct: r2(i.changePct),
    }));
    const indices = this.instruments
      .filter((i) => i.kind === "index")
      .map((i) => ({ name: i.name, dayChangePct: r2(i.changePct) }));
    return { asOf: new Date().toISOString(), totalValue: Math.round(total), holdings, watchlist, indices };
  }

  /** The user's positions ranked by today's move — "my best/worst performer". */
  holdingsByChange(): { instrument: Instrument; shares: number; value: number; changePct: number }[] {
    return this.holdingsByValue()
      .map((r) => ({
        instrument: r.instrument,
        shares: r.shares,
        value: r.value,
        changePct: r.instrument.changePct,
      }))
      .sort((a, b) => b.changePct - a.changePct);
  }

  /** The book's value split by sector, each with its weight — "sector exposure". */
  sectorExposure(): { sector: string; value: number; weight: number }[] {
    const rows = this.holdingsByValue();
    const total = rows.reduce((s, r) => s + r.value, 0) || 1;
    const bySector = new Map<string, number>();
    for (const r of rows) {
      const sec = r.instrument.sector ?? "unclassified";
      bySector.set(sec, (bySector.get(sec) ?? 0) + r.value);
    }
    return [...bySector.entries()]
      .map(([sector, value]) => ({ sector, value, weight: value / total }))
      .sort((a, b) => b.value - a.value);
  }

  /**
   * The user's positions ranked by current market value (shares × price), each
   * with its weight in the book. Positions whose symbol isn't in the registry,
   * or that have no value yet, are dropped. This is "my biggest holding" — by
   * size, not by the day's move.
   */
  holdingsByValue(): { instrument: Instrument; shares: number; value: number; weight: number }[] {
    const rows = this.positionsProvider()
      .map((p) => {
        const instrument = this.bySymbol(p.symbol);
        if (!instrument) return null;
        const value = p.shares * instrument.basePrice;
        return value > 0 ? { instrument, shares: p.shares, value } : null;
      })
      .filter(
        (r): r is { instrument: Instrument; shares: number; value: number } => r !== null,
      );
    const total = rows.reduce((s, r) => s + r.value, 0) || 1;
    return rows
      .map((r) => ({ ...r, weight: r.value / total }))
      .sort((a, b) => b.value - a.value);
  }

  /** The watchlist as bare symbols, in member order, for persistence. */
  watchlistSymbols(): string[] {
    return [...this.order];
  }

  isWatched(symbol: string): boolean {
    return this.watched.has(symbol.toUpperCase());
  }

  /** Add to the watchlist (at the end). Returns false if not in the registry. */
  watch(symbol: string): boolean {
    const i = this.bySymbol(symbol);
    if (!i) return false;
    if (!this.watched.has(i.symbol)) {
      this.watched.add(i.symbol);
      this.order.push(i.symbol);
    }
    this.syncHeld();
    return true;
  }

  /** Remove from the watchlist. Returns false if it wasn't on it. */
  unwatch(symbol: string): boolean {
    const i = this.bySymbol(symbol);
    if (!i || !this.watched.has(i.symbol)) return false;
    this.watched.delete(i.symbol);
    this.order = this.order.filter((s) => s !== i.symbol);
    this.syncHeld();
    return true;
  }

  /** Replace the whole watchlist — e.g. from a persisted list on load. Order
      follows the given sequence (unknown symbols and duplicates dropped). */
  setWatchlist(symbols: string[]): void {
    const known = new Set(this.symbols());
    const seen = new Set<string>();
    this.order = [];
    for (const raw of symbols) {
      const s = raw.toUpperCase();
      if (known.has(s) && !seen.has(s)) {
        seen.add(s);
        this.order.push(s);
      }
    }
    this.watched = seen;
    this.syncHeld();
  }

  /** Reorder the watchlist to the given sequence. Only currently-watched
      symbols are honoured; any omitted watched names keep their relative order
      at the end, so a partial list never silently drops a name. */
  reorderWatchlist(symbols: string[]): void {
    const next: string[] = [];
    const seen = new Set<string>();
    for (const raw of symbols) {
      const s = raw.toUpperCase();
      if (this.watched.has(s) && !seen.has(s)) {
        seen.add(s);
        next.push(s);
      }
    }
    for (const s of this.order) if (!seen.has(s)) next.push(s);
    this.order = next;
  }

  /** Keep the convenience `held` flag on each instrument in step with the set. */
  private syncHeld(): void {
    for (const i of this.instruments) i.held = this.watched.has(i.symbol);
  }

  bySymbol(symbol: string): Instrument | undefined {
    const s = symbol.toUpperCase();
    return this.instruments.find((i) => i.symbol === s);
  }

  /** Set a probable cause from the attributor (null clears it). */
  setCause(symbol: string, cause: Instrument["cause"]): void {
    const i = this.bySymbol(symbol);
    if (i) i.cause = cause;
  }

  /** Add an instrument not in the registry (a user-added ticker). */
  add(instrument: Instrument): boolean {
    if (this.bySymbol(instrument.symbol)) return false;
    this.instruments.push({ ...instrument });
    return true;
  }

  /** Drop an instrument entirely (used when removing a user-added ticker). */
  removeInstrument(symbol: string): void {
    const s = symbol.toUpperCase();
    this.instruments = this.instruments.filter((i) => i.symbol !== s);
    this.watched.delete(s);
  }

  /** Instruments the user added beyond the built-in registry. */
  customInstruments(): { symbol: string; name: string }[] {
    const seeded = new Set(SEED.map((i) => i.symbol));
    return this.instruments
      .filter((i) => !seeded.has(i.symbol))
      .map((i) => ({ symbol: i.symbol, name: i.name }));
  }

  /** Whether a symbol is user-added (not part of the built-in registry). */
  isCustom(symbol: string): boolean {
    return !SEED.some((i) => i.symbol === symbol.toUpperCase());
  }

  private changeFor(i: Instrument, day: "today" | "yesterday"): number {
    return day === "today" ? i.changePct : i.prevChangePct;
  }

  /** Movers in a universe, sorted for the requested metric and day. */
  movers(
    universe: "nasdaq" | "watchlist",
    metric: "gainers" | "losers",
    day: "today" | "yesterday",
    limit = 3,
  ): Instrument[] {
    const pool =
      universe === "watchlist" ? this.held() : this.equities();
    const sorted = [...pool].sort((a, b) => {
      const ca = this.changeFor(a, day);
      const cb = this.changeFor(b, day);
      return metric === "gainers" ? cb - ca : ca - cb;
    });
    const directional = sorted.filter((i) => {
      const c = this.changeFor(i, day);
      return metric === "gainers" ? c > 0 : c < 0;
    });
    return directional.slice(0, limit);
  }

  /** How many names cleared a magnitude threshold — for "say the shape, defer". */
  countBeyond(
    universe: "nasdaq" | "watchlist",
    metric: "gainers" | "losers",
    day: "today" | "yesterday",
    threshold: number,
  ): number {
    const pool =
      universe === "watchlist" ? this.held() : this.equities();
    return pool.filter((i) => {
      const c = this.changeFor(i, day);
      return metric === "gainers" ? c >= threshold : c <= -threshold;
    }).length;
  }

  /**
   * Resolve a spoken/typed reference to an instrument. The recovery ladder —
   * symbols, spelled-out tickers, word-split and fuzzy names, ambiguity — lives
   * in the resolver so it can be tested without audio (see resolver.ts).
   */
  resolve(text: string): Resolution {
    return resolveReference(text, this.instruments);
  }

  /**
   * Overlay live quotes from a Feed onto the registry. Price and change always
   * refresh; prior-session change and cause update only when the feed supplies
   * them, so a feed that can't attribute a cause leaves the registry's alone
   * (and a feed that sets cause: null explicitly clears it — "no reason yet").
   */
  applyQuotes(quotes: Quote[]): void {
    for (const q of quotes) {
      const i = this.bySymbol(q.symbol);
      if (!i) continue;
      i.basePrice = q.price;
      i.changePct = q.changePct;
      if (q.prevChangePct !== undefined) i.prevChangePct = q.prevChangePct;
      if (q.cause !== undefined) i.cause = q.cause;
    }
  }
}
