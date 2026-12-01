/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Finnhub API token. When present, the app runs against the live feed. */
  readonly VITE_FINNHUB_TOKEN?: string;
  /** Massive (massive.com) API token. Takes precedence over Finnhub when set. */
  readonly VITE_MASSIVE_TOKEN?: string;
  /** Market-data proxy URL (see /proxy). Serves live Massive prices to everyone. */
  readonly VITE_MARKET_PROXY?: string;
  /** "false" makes the market proxy news-only (prices fall through to Finnhub). */
  readonly VITE_MARKET_PROXY_PRICES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
