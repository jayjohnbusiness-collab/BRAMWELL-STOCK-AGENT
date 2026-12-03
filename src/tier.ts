/*
 * The member's tier.
 *
 * Billing doesn't exist yet, so this is a soft, local setting rather than a
 * real entitlement check: it drives the welcome card's finish and the word
 * stamped on it. The default is Free. Preview another tier with a `?tier=`
 * query (concierge or office) or by setting localStorage `bramwell.tier.v1`.
 * When billing exists, getTier() becomes the subscription read and the query
 * override goes away.
 */

import { isDev } from "./auth";

export type Tier = "free" | "concierge" | "office";

const KEY = "bramwell.tier.v1";
const TIERS: readonly Tier[] = ["free", "concierge", "office"];

function isTier(v: string | null | undefined): v is Tier {
  return typeof v === "string" && (TIERS as readonly string[]).includes(v);
}

export interface TierMeta {
  /** The word stamped on the card (shown uppercased). */
  label: string;
}

export const TIER_META: Record<Tier, TierMeta> = {
  free: { label: "Member" },
  concierge: { label: "Concierge" },
  office: { label: "Private Office" },
};

/**
 * The current tier: a `?tier=` preview override wins (so any tier can be
 * checked), then the dev account carries Private Office, then a stored tier,
 * else Free.
 */
export function getTier(): Tier {
  try {
    if (typeof location !== "undefined" && location.search) {
      const q = new URLSearchParams(location.search).get("tier");
      if (isTier(q)) return q;
    }
  } catch {
    /* no location / malformed query — fall through */
  }
  if (isDev()) return "office";
  try {
    const v = localStorage.getItem(KEY);
    if (isTier(v)) return v;
  } catch {
    /* storage blocked */
  }
  return "free";
}

/** Persist the tier (used when billing or a manual switch sets it). */
export function setTier(tier: Tier): void {
  try {
    localStorage.setItem(KEY, tier);
  } catch {
    /* storage blocked */
  }
}
