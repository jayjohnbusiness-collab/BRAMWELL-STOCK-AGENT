import type { CardConfig, CardSize, CardType } from "./types";
import { ALL_CARD_TYPES, CARD_META } from "./registry";

/*
 * The board layout persists like the watchlist does — which cards, in what
 * order, at what size — so a composed dashboard survives a reload.
 */

const KEY = "bramwell.cards.v1";
const VALID_SIZES: CardSize[] = ["sm", "md", "lg"];

// A sensible first board: the alert, the watchlist, today's movers, and the
// latest news for the names you follow.
export const DEFAULT_CARDS: CardConfig[] = [
  { id: "alerts", type: "alerts", size: "md" },
  { id: "watchlist", type: "watchlist", size: "lg" },
  { id: "movers", type: "movers", size: "md" },
  { id: "news", type: "news", size: "md" },
];

export function loadCards(): CardConfig[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_CARDS.map((c) => ({ ...c }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_CARDS.map((c) => ({ ...c }));
    const seen = new Set<string>();
    const cards: CardConfig[] = [];
    for (const entry of parsed) {
      const type = (entry as CardConfig)?.type;
      const size = (entry as CardConfig)?.size;
      if (!ALL_CARD_TYPES.includes(type as CardType)) continue;
      if (seen.has(type)) continue; // singletons: one of each
      seen.add(type);
      cards.push({
        id: type,
        type: type as CardType,
        size: VALID_SIZES.includes(size) ? size : "md",
      });
    }
    return cards.length ? cards : DEFAULT_CARDS.map((c) => ({ ...c }));
  } catch {
    return DEFAULT_CARDS.map((c) => ({ ...c }));
  }
}

export function saveCards(cards: CardConfig[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cards));
  } catch {
    /* private mode or full disk — the board just won't persist */
  }
}

/*
 * The board can also be edited from outside CardBoard — the Account panel's
 * "Dashboard cards" manager, which is how you add/remove cards on mobile (the
 * on-board controls are desktop-only). These helpers persist the change and
 * fire BOARD_CHANGED_EVENT so a mounted board reloads and animates.
 */
export const BOARD_CHANGED_EVENT = "bramwell:cards-changed";

function notifyBoardChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(BOARD_CHANGED_EVENT));
  } catch {
    /* no window (tests/SSR) */
  }
}

/** Add a card by type if it isn't already on the board. Returns the new list. */
export function addCardToBoard(type: CardType): CardConfig[] {
  const cards = loadCards();
  if (cards.some((c) => c.type === type)) return cards;
  const next = [...cards, { id: type, type, size: CARD_META[type].defaultSize }];
  saveCards(next);
  notifyBoardChanged();
  return next;
}

/** Remove a card by type from the board. Returns the new list. */
export function removeCardFromBoard(type: CardType): CardConfig[] {
  const next = loadCards().filter((c) => c.type !== type);
  saveCards(next);
  notifyBoardChanged();
  return next;
}
