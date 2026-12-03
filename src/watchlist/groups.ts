/*
 * Optional watchlist groups — a free-text label per symbol ("Semis",
 * "Healthcare"), so a longer watchlist reads as sections. Kept in localStorage,
 * separate from the order (which lives in the watchlist itself). A symbol with
 * no entry is ungrouped.
 */

const KEY = "bramwell.watchlist.groups.v1";

export type GroupMap = Record<string, string>;

export function loadGroups(): GroupMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: GroupMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out[k.toUpperCase()] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

export function saveGroups(map: GroupMap): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* storage blocked */
  }
}
