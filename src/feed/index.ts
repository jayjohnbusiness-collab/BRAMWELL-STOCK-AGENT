import type { Feed } from "./types";
import { SimulatedFeed } from "./simulated";
import { FinnhubFeed } from "./finnhub";
import { MassiveFeed } from "./massive";
import { getToken } from "./token";
import { getMassiveToken } from "./massiveToken";

/*
 * Pick a feed, best key first:
 *   - a Massive (massive.com) key → live Massive prices;
 *   - else a Finnhub key → live Finnhub prices;
 *   - else the simulated feed — offline, no keys.
 * A key can be pasted in the app, arrive via a `?massive=` / `?finnhub=` link,
 * or be baked in at build time (VITE_MASSIVE_TOKEN / VITE_FINNHUB_TOKEN).
 */
export function createFeed(): Feed {
  const massive = getMassiveToken();
  if (massive) return new MassiveFeed(massive);
  const token = getToken();
  if (token) return new FinnhubFeed(token);
  return new SimulatedFeed();
}

/** Whether any live-data provider is configured (Massive or Finnhub). */
export function hasLiveKey(): boolean {
  return getMassiveToken().length > 0 || getToken().length > 0;
}

export type { Feed, Quote } from "./types";
export { SimulatedFeed } from "./simulated";
export { FinnhubFeed } from "./finnhub";
export { MassiveFeed } from "./massive";
