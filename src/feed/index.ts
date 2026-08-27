import type { Feed } from "./types";
import { SimulatedFeed } from "./simulated";
import { FinnhubFeed } from "./finnhub";
import { MassiveFeed } from "./massive";
import { getToken } from "./token";
import { getMassiveToken } from "./massiveToken";
import { MARKET_PROXY } from "../config";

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
  if (MARKET_PROXY) return new MassiveFeed({ baseUrl: MARKET_PROXY });
  const massive = getMassiveToken();
  if (massive) return new MassiveFeed({ apiKey: massive });
  const token = getToken();
  if (token) return new FinnhubFeed(token);
  return new SimulatedFeed();
}

/** True when a managed market-data proxy is configured (live for everyone). */
export function usingMarketProxy(): boolean {
  return MARKET_PROXY.length > 0;
}

/** Whether any live-data provider is configured (proxy, Massive, or Finnhub). */
export function hasLiveKey(): boolean {
  return usingMarketProxy() || getMassiveToken().length > 0 || getToken().length > 0;
}

export type { Feed, Quote } from "./types";
export { SimulatedFeed } from "./simulated";
export { FinnhubFeed } from "./finnhub";
export { MassiveFeed } from "./massive";
