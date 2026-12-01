import type { NewsCardItem, NewsHeadline } from "./types";
import { MassiveFeed } from "./massive";
import { FinnhubFeed } from "./finnhub";
import { SimulatedFeed } from "./simulated";
import { getToken } from "./token";
import { getMassiveToken } from "./massiveToken";
import { MARKET_PROXY } from "../config";

/*
 * The news source for the Latest-news card.
 *
 * This is DECOUPLED from the price feed, exactly like the attributor: company
 * news comes from the Massive proxy whenever MARKET_PROXY is set — even when the
 * proxy is news-only and prices come from Finnhub. So a Massive plan that
 * includes news (but not real-time prices) still powers the card. Order:
 * proxy → direct Massive key → Finnhub → the seeded demo newsroom.
 *
 * Unlike the attributor, this does NOT attribute a move — it just relays the
 * recent headlines a name actually has, newest first. On any error it yields an
 * empty list (silence), never a fabricated story.
 */

interface NewsSource {
  news?(symbol: string): Promise<NewsHeadline[]>;
  /** One-request variant: recent news filtered to the given names. Preferred,
   *  because a request per name bursts past the plan's per-minute rate limit. */
  latestNewsAcross?(symbols: string[], limit?: number): Promise<NewsCardItem[]>;
}

function createNewsSource(): NewsSource {
  if (MARKET_PROXY) return new MassiveFeed({ baseUrl: MARKET_PROXY });
  const massive = getMassiveToken();
  if (massive) return new MassiveFeed({ apiKey: massive });
  const token = getToken();
  if (token) return new FinnhubFeed(token);
  return new SimulatedFeed();
}

let cached: NewsSource | null = null;
function source(): NewsSource {
  if (!cached) cached = createNewsSource();
  return cached;
}

/**
 * Latest news across the given names, newest first and de-duplicated. Each item
 * carries the symbol it was fetched under, so the card can show a ticker chip.
 * A story tagged to several held names appears once, under the first it matched.
 */
// A short shared cache. On a tight news-plan rate limit, repeated calls (a card
// remount, the periodic refresh, several consumers) must not each spend a
// request. Within the window the cached list is returned without a fetch; and
// if a fetch comes back empty — including a 429 — the last good list is kept so
// a momentary limit doesn't blank an already-populated card.
const CACHE_TTL_MS = 90_000;
let cache: { key: string; at: number; items: NewsCardItem[] } | null = null;

export async function fetchLatestNews(symbols: string[]): Promise<NewsCardItem[]> {
  const src = source();
  if (symbols.length === 0) return [];

  const key = symbols.slice().sort().join(",");
  const now = Date.now();
  if (cache && cache.key === key && now - cache.at < CACHE_TTL_MS) return cache.items;

  const fresh = await fetchUncached(src, symbols);
  if (fresh.length > 0) {
    cache = { key, at: now, items: fresh };
    return fresh;
  }
  // Empty or rate-limited: keep showing the last good list for these names.
  if (cache && cache.key === key) return cache.items;
  return fresh;
}

async function fetchUncached(src: NewsSource, symbols: string[]): Promise<NewsCardItem[]> {
  // One request when the source supports it (the Massive proxy) — a request per
  // name trips the plan's per-minute rate limit, which empties the card.
  if (src.latestNewsAcross) return src.latestNewsAcross(symbols);
  if (!src.news) return [];

  const lists = await Promise.all(
    symbols.map(async (symbol): Promise<NewsCardItem[]> => {
      try {
        const items = await src.news!(symbol);
        return items.map((n) => ({ ...n, symbol }));
      } catch {
        return [];
      }
    }),
  );

  const seen = new Set<string>();
  const out: NewsCardItem[] = [];
  for (const n of lists.flat().sort((a, b) => b.datetime - a.datetime)) {
    const key = (n.url ?? n.headline).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(n);
  }
  return out;
}
