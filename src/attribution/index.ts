import type { Attributor } from "./types";
import { SimulatedAttributor } from "./simulated";
import { FinnhubNewsAttributor } from "./finnhub";
import { MassiveNewsAttributor } from "./massive";
import { getToken } from "../feed/token";
import { getMassiveToken } from "../feed/massiveToken";
import { MARKET_PROXY } from "../config";

/*
 * Pick an attributor for causes. This is DECOUPLED from the price feed: the
 * market-data proxy is used for news whenever it's set (`MARKET_PROXY`), even
 * when the proxy is configured news-only and prices come from Finnhub. So a
 * Massive plan that includes news but not real-time prices still powers causes
 * from live company news. Order: proxy → direct Massive key → Finnhub → the
 * seeded newsroom.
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
