/*
 * A tiny local profile — a display name and email kept in the browser for
 * personalization only. Bramwell has no login backend (the dev passcode in
 * auth.ts is a soft gate, not an account), so this is NOT credentials and never
 * leaves the device. Real accounts would need a server / auth provider.
 */

export interface Profile {
  name: string;
  email: string;
}

const KEY = "bramwell.profile.v1";

export function getProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { name: "", email: "" };
    const p = JSON.parse(raw) as Partial<Profile>;
    return { name: (p.name ?? "").trim(), email: (p.email ?? "").trim() };
  } catch {
    return { name: "", email: "" };
  }
}

export function setProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name: p.name.trim(), email: p.email.trim() }));
  } catch {
    /* private mode or full disk — the profile just won't persist */
  }
}

const JOIN_KEY = "bramwell.joined.v1";

/** The two-digit year the user first opened Bramwell, for the "since '26" line.
 *  Recorded the first time it's read, so it stays honest (no fake date). */
export function joinYear(): string {
  const now = String(new Date().getFullYear());
  try {
    let y = localStorage.getItem(JOIN_KEY);
    if (!y || !/^\d{4}$/.test(y)) {
      y = now;
      localStorage.setItem(JOIN_KEY, y);
    }
    return y.slice(-2);
  } catch {
    return now.slice(-2);
  }
}
