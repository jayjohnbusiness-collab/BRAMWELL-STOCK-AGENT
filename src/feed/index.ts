import type { Feed } from "./types";
import { SimulatedFeed } from "./simulated";
import { FinnhubFeed } from "./finnhub";
import { MassiveFeed } from "./massive";
import { getToken } from "./token";
import { getMassiveToken } from "./massiveToken";
import { MARKET_PROXY, MARKET_PROXY_PRICES } from "../config";

/*
 * Pick a feed, best path first:
 *   - a market-data proxy (MARKET_PROXY) → live Massive prices, key held
 *     server-side, no CORS wall — the production path;
 *   - else a user's own Massive key → direct Massive (works only where CORS
 *     isn't enforced);
 *   - else a Finnhub key → live Finnhub prices (Finnhub permits browser calls);
 *   - else the simulated feed — offline, no keys.
 * A key can be pasted in the app, arrive via a `?massive=` / `?finnhub=` link,
 * or be baked in at build time (VITE_MASSIVE_TOKEN / VITE_FINNHUB_TOKEN).
 */
export function createFeed(): Feed {
  // The proxy serves PRICES only when the plan includes them. News is handled
  // separately (see createAttributor), so a news-only Massive plan can power
  // causes through the proxy while prices fall through to Finnhub below.
  if (MARKET_PROXY && MARKET_PROXY_PRICES) return new MassiveFeed({ baseUrl: MARKET_PROXY });
  const massive = getMassiveToken();
  if (massive) return new MassiveFeed({ apiKey: massive });
  const token = getToken();
  if (token) return new FinnhubFeed(token);
  return new SimulatedFeed();
}

/** True when the proxy is serving live PRICES (managed, for everyone). */
export function usingMarketProxy(): boolean {
  return MARKET_PROXY.length > 0 && MARKET_PROXY_PRICES;
}

/** True when the proxy is serving news/causes — independent of where prices
 *  come from (it may be set to news-only on a plan without live prices). */
export function usingNewsProxy(): boolean {
  return MARKET_PROXY.length > 0;
}

/** Whether live PRICES are configured (price proxy, Massive, or Finnhub key). */
export function hasLiveKey(): boolean {
  return usingMarketProxy() || getMassiveToken().length > 0 || getToken().length > 0;
}

export type { Feed, Quote } from "./types";
export { fetchLatestNews } from "./news";
export { SimulatedFeed } from "./simulated";
export { FinnhubFeed } from "./finnhub";
export { MassiveFeed } from "./massive";
