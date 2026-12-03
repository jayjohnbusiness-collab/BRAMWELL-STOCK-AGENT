/*
 * Concierge gating for the Analytic view. The $100 Concierge tier isn't
 * purchasable yet (no billing backend), so this is a soft flag rather than a
 * real entitlement check: on by default so the owner can preview it, flip to
 * off with localStorage `bramwell.concierge.v1 = "0"`. The dev account always
 * has it, regardless of that flag. When billing exists, this becomes the
 * subscription check and the default becomes false.
 */

import { isDev } from "../auth";

const KEY = "bramwell.concierge.v1";

export function conciergeEnabled(): boolean {
  if (isDev()) return true; // the dev account always has the Concierge desk
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}
