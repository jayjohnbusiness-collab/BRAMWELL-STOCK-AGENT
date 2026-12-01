# Bramwell proxies

This folder holds two small, independent serverless endpoints. Deploy either,
both, or neither:

- **Understanding proxy** — one Anthropic key server-side, so AI understanding
  and multilingual replies work for every user. (Below.)
- **Market-data proxy** — one Massive (massive.com) key server-side, so live US
  prices work in the browser despite Massive's CORS wall. ([Jump ↓](#market-data-proxy-massive).)

---

# Understanding proxy

A tiny serverless endpoint that holds **one** Anthropic API key server-side so
Bramwell's AI-understanding **and** multilingual replies work for **every**
user — no one brings their own key. It serves two tasks, both with the proxy
(not the caller) fixing the model and prompt so it can't be abused.

**Contract**

```
# 1) Understand — turn any phrasing into one canonical command
POST <proxy-url>
{ "utterance": "any names worth keeping an eye on?" }

200 OK
{ "command": "top gainers today" }   // or { "command": null }


# 2) Translate — carry an English reply into the client's language
POST <proxy-url>
{ "task": "translate", "text": "Meridian leads, up 3.2%.", "target": "es" }

200 OK
{ "text": "Meridian encabeza, sube 3,2%." }   // or { "text": null }
```

`target` is one of `es` `fr` `de` `pt` `it` (`en` is a passthrough). Because the
proxy fixes the model, system prompt, and a tiny `max_tokens`, understand can
only ever return a short stock command and translate only a short reply — it
can't be used as a free general-purpose Claude, and each call costs a fraction
of a cent.

---

## Option A — Cloudflare Workers (recommended: free tier, global, no cold start)

1. Install Wrangler and log in:
   ```bash
   npm install -g wrangler
   wrangler login
   ```
2. This folder already ships a `wrangler.toml` (name, entry file, and
   `ALLOWED_ORIGINS` set to the GitHub Pages origin). Edit `ALLOWED_ORIGINS`
   only if your site lives somewhere else.
3. Add your Anthropic key as a secret (never commit it):
   ```bash
   wrangler secret put ANTHROPIC_API_KEY
   # paste your sk-ant-... key when prompted
   ```
4. Deploy:
   ```bash
   wrangler deploy
   ```
   Wrangler prints a URL like `https://bramwell-understand.<you>.workers.dev`.
5. (Recommended) In the Cloudflare dashboard → your Worker → **Settings → Rate
   limiting**, add a rule (e.g. 20 requests/min per IP) so a stray script can't
   run up cost.

## Option B — Vercel

1. `cd proxy/vercel && vercel` (or import the folder in the Vercel dashboard).
2. In the project's **Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY` = your `sk-ant-...` key
   - `ALLOWED_ORIGINS` = `https://jayjohnbusiness-collab.github.io`
3. Deploy. Your endpoint is `https://<project>.vercel.app/api/understand`.

---

## Point the app at the proxy

The Pages build already reads a repo variable, so no code change is needed:

1. On GitHub → **Settings → Secrets and variables → Actions → Variables →
   New repository variable**.
2. Name `VITE_UNDERSTAND_PROXY`, value your proxy URL (the Worker URL, or the
   Vercel `…/api/understand` URL).
3. Re-run the deploy: **Actions → Deploy to GitHub Pages → Run workflow**
   (or just push any commit to `main`).

(Prefer to hard-code it instead? Set the URL in `src/config.ts`.)

Once redeployed, **Account → AI understanding** reads "managed by Bramwell"
with no key field, and **Account → Language** drops its "turn on AI
understanding" note — understanding and multilingual replies are on for
everyone, still firing only when the free local understanding can't place a
request.

---

## Notes

- **Security:** set `ALLOWED_ORIGINS` to your real site (not `*`) and add rate
  limiting. Origin checks stop casual cross-site use; rate limiting caps cost.
  For per-user entitlement (Concierge only), gate the proxy behind your auth
  once it exists — the app change is just sending a session token.
- **Cost:** Haiku, ~265 input + ~10 output tokens per call ≈ $0.0003, and only
  on a local miss. Set a spend cap on the Anthropic key for peace of mind.
- The BYO-key mode still works when no proxy is configured (useful for local
  testing) — see `src/agent/understand.ts`.

---

# Market-data proxy (Massive)

Massive (massive.com) is a Polygon.io-compatible market-data API, and like
Polygon it sends **no CORS headers** — so the browser blocks the response and
the app can never read a live price by calling Massive directly. This proxy is
the fix: a **narrow, read-only relay** that holds **one** Massive key
server-side and forwards the app's `GET`s to `api.massive.com`, adding the key.
The browser never sees the key, and there's no CORS wall because the call now
comes from your server.

It is deliberately locked down: `GET` only, host fixed to `api.massive.com`, and
only the exact endpoints the app reads (snapshot, ticker reference, news,
aggregates, dividends, and the options-chain snapshot) — anything else is
refused, so it can't be turned into an open proxy.

What deploying it unlocks:

- **Live prices everywhere** — quotes, the chart band, the Study's metrics and
  correlation, movers, the ledger — all switch from the simulated feed to real
  Massive data. This needs only a standard stocks plan.
- **The Study's Vol reading** goes live *if your Massive plan includes options*
  (the IV smile comes from the options-chain snapshot). Without options it
  stays the labelled illustrative smile.
- **The Study's Liquidity reading** shows a real spread and top-of-book size
  from the snapshot's quote; a full multi-level depth *curve* isn't offered by
  the REST API, so that shape stays representative.

**Contract**

```
GET <market-proxy-url>/v2/snapshot/locale/us/markets/stocks/tickers?tickers=AAPL,MSFT
200 OK   { "tickers": [ … ] }        # forwarded verbatim from Massive
```

## Option A — Cloudflare Workers

From this `/proxy` folder, using the market config file explicitly:

```bash
wrangler login
wrangler secret put MASSIVE_API_KEY -c wrangler.market.toml   # paste your massive.com key
wrangler deploy -c wrangler.market.toml
```

Wrangler prints a URL like `https://bramwell-market.<you>.workers.dev` — that's
your market-proxy URL. Edit `ALLOWED_ORIGINS` in `wrangler.market.toml` only if
your site lives somewhere other than the GitHub Pages origin. (Recommended: add
a rate-limiting rule on this Worker too.)

## Option B — Vercel

The catch-all function lives at `proxy/vercel/api/market/[...path].js`.

1. `cd proxy/vercel && vercel` (or import the folder in the Vercel dashboard).
2. In **Settings → Environment Variables**, add:
   - `MASSIVE_API_KEY` = your massive.com key
   - `ALLOWED_ORIGINS` = `https://jayjohnbusiness-collab.github.io`
3. Deploy. Your market-proxy URL is `https://<project>.vercel.app/api/market`.

## Point the app at it

1. GitHub → **Settings → Secrets and variables → Actions → Variables → New
   repository variable**.
2. Name `VITE_MARKET_PROXY`, value your market-proxy URL (the Worker root URL,
   or the Vercel `…/api/market` base — **no trailing slash**).
3. Re-run the deploy (push to `main`, or **Actions → Run workflow**).

Once redeployed, **Account → Market data · Massive** reads "Live prices on ·
served by Bramwell" with no key field, and every visitor gets live Massive
prices. Massive is used ahead of Finnhub whenever the proxy is set.

### News-only: Massive for causes, Finnhub for prices

Some Massive plans include **news but not real-time prices** (the snapshot and
aggregates endpoints return `NOT_AUTHORIZED`). You can still use the proxy for
move causes while prices come from a free Finnhub key:

1. Set `VITE_MARKET_PROXY` as above.
2. Add a second repository variable `VITE_MARKET_PROXY_PRICES` = `false`.
3. Add your Finnhub key in **Account → Market data · Finnhub** (free tier gives
   real-time US quotes).

Now the proxy powers news/causes only, prices come from Finnhub, and **Account →
Market data · Massive** reads "News & causes on". Drop the
`VITE_MARKET_PROXY_PRICES` variable (or set it `true`) the day your Massive plan
includes prices, and Massive takes over everything.

- **Cost:** one snapshot call per 15s poll (all symbols in a single request),
  plus occasional detail/news/chart calls. Set a plan cap on the Massive key.
- Without `VITE_MARKET_PROXY`, the app falls back to a user's own **Finnhub**
  key (which permits browser calls). A pasted Massive key is kept but only works
  where CORS isn't enforced — see `src/feed/massive.ts`.
