import type { Cause } from "../agent/types";
import type { Attributor, AttributionInput, NewsItem } from "./types";
import { attributeFromNews, mentionsInstrument } from "./attribute";

/*
 * The real attributor for Massive (massive.com) company-news.
 *
 * Massive is Polygon-compatible, so news comes from /v2/reference/news. Like the
 * feed it runs proxied (baseUrl = market proxy, key held server-side) or direct
 * (baseUrl = api.massive.com, key in the query). It runs the same pure rule as
 * every other attributor, so the anti-fabrication guarantee is identical: a
 * grounded cause from a real headline, or null. It never generates prose about
 * the move — it only relays what a named outlet actually published, and flags
 * thin sourcing as unconfirmed. On any error it returns null (silence), never a
 * guess.
 */
const DIRECT_BASE = "https://api.massive.com";

export interface MassiveAttributorOptions {
  baseUrl?: string;
  apiKey?: string;
}

export class MassiveNewsAttributor implements Attributor {
  readonly name = "massive";
  private readonly base: string;
  private readonly apiKey: string;

  constructor(opts: MassiveAttributorOptions = {}) {
    this.base = (opts.baseUrl ?? DIRECT_BASE).replace(/\/$/, "");
    this.apiKey = opts.apiKey ?? "";
  }

  async attribute(input: AttributionInput): Promise<Cause | null> {
    try {
      const now = Date.now();
      const u = new URL(this.base + "/v2/reference/news");
      u.searchParams.set("ticker", input.symbol.toUpperCase());
      u.searchParams.set("order", "desc");
      u.searchParams.set("sort", "published_utc");
      u.searchParams.set("limit", "20");
      if (this.apiKey) u.searchParams.set("apiKey", this.apiKey);
      const res = await fetch(u.toString());
      if (!res.ok) return null;
      const d = (await res.json()) as {
        results?: Array<{
          title?: string;
          article_url?: string;
          published_utc?: string;
          publisher?: { name?: string };
        }>;
      };
      const raw = Array.isArray(d.results) ? d.results : [];

      const items: NewsItem[] = raw
        .filter((r) => r.title && r.published_utc)
        .map((r) => ({
          headline: r.title as string,
          source: r.publisher?.name ?? "unknown",
          url: r.article_url,
          publishedAt: Date.parse(r.published_utc as string),
        }))
        .filter((n) => Number.isFinite(n.publishedAt))
        // Only news that actually names this company — round-ups tagged to a
        // symbol whose headline is about someone else would misattribute the
        // move, so we drop them and let silence be the answer.
        .filter((n) => mentionsInstrument(n.headline, input));

      return attributeFromNews(input, items, now);
    } catch {
      return null; // silence beats a fabricated cause
    }
  }
}
