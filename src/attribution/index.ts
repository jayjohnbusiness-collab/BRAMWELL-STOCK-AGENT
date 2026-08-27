import type { Attributor } from "./types";
import { SimulatedAttributor } from "./simulated";
import { FinnhubNewsAttributor } from "./finnhub";
import { MassiveNewsAttributor } from "./massive";
import { getToken } from "../feed/token";
import { getMassiveToken } from "../feed/massiveToken";
import { MARKET_PROXY } from "../config";

/*
 * Pick an attributor, matching the feed's precedence: the market-data proxy
 * first (Massive news, key server-side), then a direct Massive key, then
 * Finnhub — all drawing causes from live company news; without any of them,
 * from the seeded newsroom. Same rule, same guarantees.
 */
export function createAttributor(): Attributor {
  if (MARKET_PROXY) return new MassiveNewsAttributor({ baseUrl: MARKET_PROXY });
  const massive = getMassiveToken();
  if (massive) return new MassiveNewsAttributor({ apiKey: massive });
  const token = getToken();
  if (token) return new FinnhubNewsAttributor(token);
  return new SimulatedAttributor();
}

export type { Attributor, AttributionInput, NewsItem } from "./types";
export { attributeFromNews } from "./attribute";
export { SimulatedAttributor } from "./simulated";
export { FinnhubNewsAttributor } from "./finnhub";
export { MassiveNewsAttributor } from "./massive";
