import type { Attributor } from "./types";
import { SimulatedAttributor } from "./simulated";
import { FinnhubNewsAttributor } from "./finnhub";
import { MassiveNewsAttributor } from "./massive";
import { getToken } from "../feed/token";
import { getMassiveToken } from "../feed/massiveToken";

/*
 * Pick an attributor, matching the feed's precedence: Massive first, then
 * Finnhub, both drawing causes from live company news; without any key, from
 * the seeded newsroom. Same rule, same guarantees.
 */
export function createAttributor(): Attributor {
  const massive = getMassiveToken();
  if (massive) return new MassiveNewsAttributor(massive);
  const token = getToken();
  if (token) return new FinnhubNewsAttributor(token);
  return new SimulatedAttributor();
}

export type { Attributor, AttributionInput, NewsItem } from "./types";
export { attributeFromNews } from "./attribute";
export { SimulatedAttributor } from "./simulated";
export { FinnhubNewsAttributor } from "./finnhub";
export { MassiveNewsAttributor } from "./massive";
