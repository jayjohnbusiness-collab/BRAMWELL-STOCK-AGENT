/*
 * Brief archive — the morning brief stops vanishing. Each day's brief is kept
 * here (one per calendar day, newest first, capped) so the member can scroll
 * back through what Bramwell opened with.
 */

export interface BriefEntry {
  date: string; // ISO yyyy-mm-dd
  text: string;
}

const KEY = "bramwell.briefs.v1";
const MAX = 30;

export function briefArchive(): BriefEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as BriefEntry[]) : [];
  } catch {
    return [];
  }
}

export function archiveBrief(date: string, text: string): void {
  const t = text.trim();
  if (!t) return;
  try {
    const existing = briefArchive().filter((b) => b.date !== date);
    const next = [{ date, text: t }, ...existing].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked */
  }
}
