/*
 * Alert history — "What Bramwell called." Every fired alert and squawk is
 * appended here with the price at the time, so the member can look back on
 * what Bramwell flagged and when. Newest first, capped.
 */

export interface AlertEntry {
  id: string;
  symbol: string;
  name: string;
  text: string;
  price: number;
  kind: string;
  at: number; // epoch ms
}

const KEY = "bramwell.alertlog.v1";
const MAX = 50;

export function alertLog(): AlertEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AlertEntry[]) : [];
  } catch {
    return [];
  }
}

export function logAlert(e: Omit<AlertEntry, "id" | "at"> & { at?: number }): void {
  try {
    const entry: AlertEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: e.at ?? Date.now(),
      symbol: e.symbol,
      name: e.name,
      text: e.text,
      price: e.price,
      kind: e.kind,
    };
    const next = [entry, ...alertLog()].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked — the alert still fired, just isn't logged */
  }
}
