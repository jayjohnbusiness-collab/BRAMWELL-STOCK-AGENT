/*
 * A member reference for the welcome card.
 *
 * The app has no accounts, so the card carries no name. Instead it shows a
 * stable, non-identifying reference — a card-style number like 2026·0427 and
 * the year the member first arrived — generated once and kept in the browser.
 * It holds no personal data; it only lets the membership card read as one.
 */

const KEY = "bramwell.member.v1";

export interface Member {
  /** A card-style reference, e.g. "2026·0427". No personal data. */
  ref: string;
  /** The year this browser first saw the card. */
  since: number;
}

function fresh(): Member {
  const since = new Date().getFullYear();
  const n = Math.floor(1000 + Math.random() * 9000); // always four digits
  return { ref: `${since}·${n}`, since };
}

/** The stored member reference, generating and persisting one on first run. */
export function getMember(): Member {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const m = JSON.parse(raw) as Partial<Member>;
      if (typeof m.ref === "string" && typeof m.since === "number") {
        return { ref: m.ref, since: m.since };
      }
    }
  } catch {
    /* storage blocked or malformed — mint a fresh one */
  }
  const member = fresh();
  try {
    localStorage.setItem(KEY, JSON.stringify(member));
  } catch {
    /* storage blocked — card still renders, just not persisted */
  }
  return member;
}
