/*
 * Deployment configuration.
 *
 * UNDERSTAND_PROXY — the URL of your deployed "understanding" proxy (see
 * /proxy). Set it to turn on MANAGED AI understanding for every user: the
 * proxy holds one Anthropic key server-side, so no one needs their own. Leave
 * it empty to keep the bring-your-own-key mode (each user adds their own key in
 * Account). Can also be provided at build time via VITE_UNDERSTAND_PROXY
 * without editing this file.
 */
export const UNDERSTAND_PROXY = (import.meta.env.VITE_UNDERSTAND_PROXY ?? "").trim();

/*
 * MARKET_PROXY — the URL of the deployed market-data proxy (see /proxy), which
 * holds ONE Massive (massive.com) key server-side and sidesteps the browser
 * CORS wall. Defaulted here to this deployment's Cloudflare Worker; override at
 * build time with VITE_MARKET_PROXY, or set it to "" to turn the proxy off.
 * No trailing slash.
 */
// `||` (not `??`): the Pages workflow injects VITE_MARKET_PROXY as an EMPTY
// string when the repo variable is unset, and `??` wouldn't fall back on "".
export const MARKET_PROXY = (import.meta.env.VITE_MARKET_PROXY || "https://bramwell-market.jayjohnbusiness.workers.dev")
  .trim()
  .replace(/\/$/, "");

/*
 * MARKET_PROXY_PRICES — whether the market proxy also serves live PRICES, not
 * just news. Defaulted to FALSE for this deployment: the Massive plan includes
 * news but not real-time prices (the snapshot / aggregates endpoints), so the
 * proxy powers only news and cause attribution, and prices come from a Finnhub
 * key (added in Account) or the simulated feed. Set VITE_MARKET_PROXY_PRICES=true
 * (or change this default) once the Massive plan includes prices, and Massive
 * takes over everything.
 */
export const MARKET_PROXY_PRICES =
  (import.meta.env.VITE_MARKET_PROXY_PRICES || "false").trim().toLowerCase() !== "false";
