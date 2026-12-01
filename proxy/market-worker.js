/*
 * Bramwell market-data proxy — Cloudflare Worker.
 *
 * Massive (massive.com) is a Polygon.io-compatible market-data API, and like
 * Polygon it sends no CORS headers — so a browser can't call it directly; the
 * response is blocked before the app sees it. This worker is the fix: it holds
 * ONE Massive key server-side and forwards the app's read-only GET requests to
 * api.massive.com, adding the key. The browser never sees the key, and there's
 * no CORS wall because the call now comes from the worker, not the page.
 *
 * It is deliberately narrow — a read-only relay, not an open proxy:
 *   · GET only. No method can write.
 *   · Only the exact Massive endpoints the app uses (ALLOW list below).
 *   · Host is fixed to api.massive.com; the caller can't retarget it.
 *   · Lock it to your site with ALLOWED_ORIGINS, and add a Cloudflare Rate
 *     Limiting rule (see proxy/README.md) so a leaked URL can't run up a bill.
 *
 * Point the app at it by setting VITE_MARKET_PROXY to this worker's URL.
 *
 * Secrets / vars (set with `wrangler secret put` / in the dashboard):
 *   MASSIVE_API_KEY   (secret, required)   your massive.com API key
 *   ALLOWED_ORIGINS   (var, recommended)   comma-separated origins allowed to
 *                                          call this, e.g.
 *                                          "https://jayjohnbusiness-collab.github.io"
 *                                          Use "*" only for quick testing.
 */

const UPSTREAM = "https://api.massive.com";

// The read-only endpoints Bramwell actually calls. A request path must begin
// with one of these prefixes, or it's refused — so this can't be turned into a
// general-purpose proxy for the whole API.
const ALLOW = [
  "/v2/snapshot/locale/us/markets/stocks/tickers",
  "/v3/reference/tickers",
  "/v2/reference/news",
  "/v2/aggs/ticker/",
  "/v3/reference/dividends",
  // The options chain snapshot — the implied-volatility smile for the Study's
  // Vol reading. Only returns data on a Massive plan that includes options;
  // the app falls back to its illustrative smile when it's empty or refused.
  "/v3/snapshot/options/",
];

// An origin is scheme + host + optional port, never a trailing slash — but
// it's an easy mistake to paste "https://site.com/" into ALLOWED_ORIGINS, which
// would then never match the browser's slash-less Origin and reject every real
// request. Normalise both sides so a stray trailing slash can't lock the app out.
function normalizeOrigin(o) {
  return o.trim().replace(/\/+$/, "");
}

function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s === "*" ? s : normalizeOrigin(s)));
  const allowAll = allowed.includes("*");
  const ok = allowAll || (origin && allowed.includes(normalizeOrigin(origin)));
  return {
    "access-control-allow-origin": ok ? origin || "*" : allowed[0] || "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "origin",
    _ok: ok,
  };
}

function json(body, status, cors) {
  const { _ok, ...headers } = cors;
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function isAllowed(path) {
  return ALLOW.some((prefix) => path === prefix || path.startsWith(prefix));
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if (origin && !cors._ok) {
      return json({ error: "origin_not_allowed" }, 403, cors);
    }
    if (!env.MASSIVE_API_KEY) {
      return json({ error: "server_not_configured" }, 500, cors);
    }

    const url = new URL(request.url);
    if (!isAllowed(url.pathname)) {
      return json({ error: "path_not_allowed" }, 403, cors);
    }

    // Rebuild the upstream URL: fixed host, the caller's path and query, our key.
    const target = new URL(UPSTREAM + url.pathname);
    for (const [k, v] of url.searchParams) {
      if (k.toLowerCase() === "apikey") continue; // never trust a caller-supplied key
      target.searchParams.set(k, v);
    }
    target.searchParams.set("apiKey", env.MASSIVE_API_KEY);

    try {
      const upstream = await fetch(target.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
      });
      const body = await upstream.text();
      const { _ok, ...headers } = cors;
      return new Response(body, {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") || "application/json",
          "cache-control": "no-store",
          ...headers,
        },
      });
    } catch (e) {
      return json({ error: "proxy_failure", detail: String(e).slice(0, 120) }, 502, cors);
    }
  },
};
