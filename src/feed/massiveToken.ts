/*
 * The Massive (massive.com) market-data key, resolved in the same order and
 * spirit as the Finnhub token:
 *   1. a `?massive=KEY` URL parameter (captured to localStorage, then stripped
 *      from the address bar so it isn't left lying around);
 *   2. a key the user pasted in the app (localStorage);
 *   3. a build-time VITE_MASSIVE_TOKEN (for a site-wide live deployment).
 *
 * Like every key in Bramwell it lives only in the visitor's own browser — never
 * committed, never baked into the shared bundle. It is still a client-side
 * secret, so use a key with a tight plan/spend cap. A production deployment
 * should proxy the feed through a backend rather than shipping any key.
 */
const KEY = "bramwell.massive.token";

export function getMassiveToken(): string {
  try {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("massive");
    if (fromUrl && fromUrl.trim()) {
      localStorage.setItem(KEY, fromUrl.trim());
      url.searchParams.delete("massive");
      window.history.replaceState({}, "", url.toString());
      return fromUrl.trim();
    }
  } catch {
    /* no window/URL — fall through */
  }
  try {
    const stored = localStorage.getItem(KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    /* storage unavailable */
  }
  return import.meta.env.VITE_MASSIVE_TOKEN?.trim() ?? "";
}

export function hasMassiveToken(): boolean {
  return getMassiveToken().length > 0;
}

export function setMassiveToken(token: string): void {
  try {
    localStorage.setItem(KEY, token.trim());
  } catch {
    /* storage unavailable */
  }
}

export function clearMassiveToken(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
