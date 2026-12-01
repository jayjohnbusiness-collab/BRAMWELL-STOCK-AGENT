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

## Phase 3 — position detail (done, except range tabs)
The ticker-detail drawer now carries a "Your position" block (shares, value,
unrealized and today's P/L) when the name is held, a "Why it moved" block
(Bramwell's attributed cause with its source and confidence), and an Edit-
position action beside the existing target alert. These enrich the shared
drawer on both desktop and mobile.

Range tabs (1D/1W/1M) are deferred: the chart is the session tape today, and
multi-day history needs the feed's candle endpoint, which the free Finnhub
tier blocks (the Massive proxy supports it). To add later, wire the range
tabs to `feed.candles(symbol, range)` with a graceful fall back to the tape.

## Backlog — saved for later
- **Position chart range tabs (1D/1W/1M).** Deferred in phase 3: multi-day
  history needs the feed's candle endpoint, blocked on Finnhub's free tier
  but available via the Massive proxy. Wire the tabs to
  `feed.candles(symbol, range)` with a graceful fall back to the session tape.
- **Rotate the ElevenLabs voice key.** A key was pasted into chat earlier and
  should be regenerated at elevenlabs.io → Settings → API Keys; the app keeps
  it only in browser localStorage.

## Phase 4 — card chrome (done)
On mobile the board cards drop their desktop-only chrome — the drag grip,
the size cycle, and the remove control — so each card reads as a clean
block, and the "+ Add card" control is hidden too (arranging the board is a
desktop activity). The remove rule is scoped to `.board-card`, so the
detail-drawer and Account-panel close buttons, which share the `.card-x`
class, keep working on the phone. Desktop is unchanged.
