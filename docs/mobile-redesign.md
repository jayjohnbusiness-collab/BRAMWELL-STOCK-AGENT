# Mobile redesign — build plan

A native-feeling mobile shell for Bramwell, mocked at the five-screen prototype
(Home, Holdings, Markets, Position detail, Ask). Everything here activates only
under the existing `max-width: 860px` breakpoint; desktop is unchanged.

## Phase 1 — navigation shell (done)
- Fixed bottom tab bar: Home · Holdings · Ask (raised orb) · Markets · Study.
- `mobileView` router (`home` | `markets`) switches the main pane on mobile.
- Home hero: live portfolio summary (value, today, overall, live badge).
- Markets view: index strip + movers + causes, reusing existing card bodies.
- Holdings → Account panel; Ask → chat drawer; Study → The Study.
- Floating voice orb retired on mobile (the Ask tab replaces it).

## Phase 2 — Holdings tab
A dedicated positions list in the tab (instead of opening the Account panel),
with the allocation bar and per-row value / P-L from the mockup.

## Phase 3 — position detail
Bring the existing ticker-detail drawer up to the mockup: range tabs, the
"why it moved" attribution block, and Set-alert / Edit-position actions.

## Phase 4 — card chrome
Drop the desktop-only drag handles, size chips, and close buttons on mobile;
move board arrangement into settings.
