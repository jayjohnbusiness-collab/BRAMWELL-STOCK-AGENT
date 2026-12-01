/*
 * Bramwell market-data proxy — Vercel serverless function.
 *
 * Same contract as the Cloudflare Worker (proxy/market-worker.js): a narrow,
 * read-only relay that holds ONE Massive (massive.com) key server-side and
 * forwards the app's GET requests to api.massive.com, sidestepping the browser
 * CORS wall. It is a catch-all so path-based Massive endpoints pass straight
 * through — Vercel serves this at /api/market/*.
 *
 * Point the app at it: VITE_MARKET_PROXY = https://<your-app>.vercel.app/api/market
 *
 * Env vars: MASSIVE_API_KEY (required) and ALLOWED_ORIGINS (comma-separated, or "*").
 */

const UPSTREAM = "https://api.massive.com";

// The read-only endpoints Bramwell actually calls — anything else is refused,
// so this can't become a general-purpose proxy for the whole API.
const ALLOW = [
  "/v2/snapshot/locale/us/markets/stocks/tickers",
  "/v3/reference/tickers",
  "/v2/reference/news",
  "/v2/aggs/ticker/",
  "/v3/reference/dividends",
  // Options chain snapshot — the IV smile for the Study's Vol reading (only on
  // a Massive plan with options; the app falls back when empty or refused).
  "/v3/snapshot/options/",
];

// Normalise away a trailing slash so a pasted "https://site.com/" in
// ALLOWED_ORIGINS still matches the browser's slash-less Origin (see the
// Cloudflare worker for the full note).
function normalizeOrigin(o) {
  return o.trim().replace(/\/+$/, "");
}

function allow(origin) {
  const allowed = (process.env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s === "*" ? s : normalizeOrigin(s)));
  if (allowed.includes("*")) return origin || "*";
  return origin && allowed.includes(normalizeOrigin(origin)) ? origin : null;
}

function isAllowed(path) {
  return ALLOW.some((prefix) => path === prefix || path.startsWith(prefix));
}

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  const allowOrigin = allow(origin);
  res.setHeader("access-control-allow-methods", "GET, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("vary", "origin");
  if (allowOrigin) res.setHeader("access-control-allow-origin", allowOrigin);

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "method_not_allowed" });
  if (origin && !allowOrigin) return res.status(403).json({ error: "origin_not_allowed" });
  if (!process.env.MASSIVE_API_KEY) return res.status(500).json({ error: "server_not_configured" });

  // Reconstruct the Massive path + query from everything after /api/market.
  const reqUrl = new URL(req.url, "http://localhost");
  const path = reqUrl.pathname.replace(/^\/api\/market/, "") || "/";
  if (!isAllowed(path)) return res.status(403).json({ error: "path_not_allowed" });

  const target = new URL(UPSTREAM + path);
  for (const [k, v] of reqUrl.searchParams) {
    if (k.toLowerCase() === "apikey") continue; // never trust a caller-supplied key
    target.searchParams.set(k, v);
  }
  target.searchParams.set("apiKey", process.env.MASSIVE_API_KEY);

  try {
    const upstream = await fetch(target.toString(), { method: "GET", headers: { accept: "application/json" } });
    const body = await upstream.text();
    res.setHeader("content-type", upstream.headers.get("content-type") || "application/json");
    res.setHeader("cache-control", "no-store");
    return res.status(upstream.status).send(body);
  } catch (e) {
    return res.status(502).json({ error: "proxy_failure", detail: String(e).slice(0, 120) });
  }
}
