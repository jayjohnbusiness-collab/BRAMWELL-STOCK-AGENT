/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Finnhub API token. When present, the app runs against the live feed. */
  readonly VITE_FINNHUB_TOKEN?: string;
  /** Massive (massive.com) API token. Takes precedence over Finnhub when set. */
  readonly VITE_MASSIVE_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
