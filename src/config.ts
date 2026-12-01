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
 * MARKET_PROXY — the URL of your deployed market-data proxy (see /proxy). Set it
 * to serve live Massive (massive.com) prices to every user through your server,
 * which holds ONE Massive key server-side — no one enters a key, and it sidesteps
 * the browser CORS wall that blocks calling Massive directly. Leave it empty to
 * fall back to a user's own pasted key (Finnhub, which permits browser calls).
 * Can also be provided at build time via VITE_MARKET_PROXY without editing this
 * file. No trailing slash.
 */
export const MARKET_PROXY = (import.meta.env.VITE_MARKET_PROXY ?? "").trim().replace(/\/$/, "");

/*
 * MARKET_PROXY_PRICES — whether the market proxy also serves live PRICES, not
 * just news. Default true. Set VITE_MARKET_PROXY_PRICES=false when your Massive
 * plan includes news but NOT real-time prices (the snapshot / aggregates
 * endpoints): the proxy then powers only news and cause attribution, and prices
 * fall through to a user's Finnhub key (or the simulated feed). Flip it back to
 * true (or drop it) once your plan includes prices.
 */
export const MARKET_PROXY_PRICES =
  (import.meta.env.VITE_MARKET_PROXY_PRICES ?? "true").trim().toLowerCase() !== "false";
