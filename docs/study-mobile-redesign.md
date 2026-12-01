# The Study on mobile — build plan (A-hybrid)

A phone-native reflow of The Study (`AnalyticView`), built to the approved
**A-hybrid** mockup: one vertical scroll, the active reading given a full-height
hero, the mood read on top, sticky reading tabs, and **reading-specific**
supporting panels. Everything here engages only under the app's existing
`max-width: 860px` breakpoint; the desktop cockpit is left byte-for-byte
unchanged.

Mockups this plan builds to:
- Reading modes — Vol / Liquidity / Corr visuals.
- A-hybrid layout — scroll + hero swap, two states.

## The core decision: a branched mobile tree, not a CSS reflow

The desktop Study is a fixed 3-column cockpit — a 3D point-cloud surface in the
centre, a Regime rail, an Order-Flow ledger, and a chart band. Its only current
"mobile" behaviour is a `max-width: 1040px` rule that stacks those columns; on a
phone that stack is the thing that reads badly (the 3D stage, the ledger table,
the absolutely-positioned peak readout and axes all crammed).

CSS alone can't turn a 3D surface into a 2D smile, and can't make the panels
change per reading. So on mobile we **render a different tree** from the same
data: `AnalyticView` computes the shared state, then branches —

- narrow (`≤860px`) → `<StudyMobile …/>` (new)
- otherwise → the existing cockpit JSX, untouched

The branch is gated by a `useIsNarrow(860)` matchMedia hook. The desktop
`1040px` stack still serves the 861–1040 band (small tablets / landscape).

## The mobile scroll, top to bottom

1. **Header** — back · `BRAMWELL` · The Study · live clock. Compact, not sticky.
2. **Sticky tabs** — Vol / Liquidity / Corr, pinned as you scroll. Switching
   swaps only the hero; everything else holds.
3. **Mood strip** — "Risk appetite 68 · Risk-on · expanding" with the meter,
   compact. Reading-agnostic (kept, per the decision).
4. **Name rail** — a horizontal chip scroller of the held watchlist that sets
   the focused symbol (the whole Study keys off `selected`, so switching has to
   live near the top; the desktop does this through the ledger). The active chip
   is the steel accent. **Decided: rail + ledger-section hybrid** — the lean rail
   up top for instant switching, and the full Order-Flow ledger kept as a section
   lower in the scroll (price · today's move · trend spark · ↗ detail, focused
   row lit) for when you want the whole tape. Switching stays one tap and the
   hero stays high; the richer tape is there when you reach for it.
5. **Hero** — the active reading's 2D analytical visual at full width, with its
   figure strip directly beneath. Swaps with the tab.
6. **Reading-specific panels** — two supporting cards whose content changes with
   the reading (see table below).
7. **Intraday chart** — the existing `LuminousChannel` with its 1D/1W/1M range
   tabs. Reading-agnostic, real price data.
8. **Metrics** — the existing three cards (Momentum / Trend / Range). Reading-
   agnostic, real price data.
9. **Footer** — the honest data-source line (Finnhub · live / Simulated), plus
   the "these readings describe the market — they never advise" note.

The mono/semantic toggle is **dropped on mobile** — the 2D visuals render in
their fixed Night palette (steel accent, green/red figures). It stays a desktop
power-user control.

## The three readings (hero + figures + panels)

Each reading is a small self-contained module: a hero visual, a 4-up figure
strip, and its own two panels.

| Reading | Hero visual | Figures | Panels (reading-specific) |
|---|---|---|---|
| **Vol** | Implied-vol smile (SVG U-curve, ATM dot, strike/IV axes) | ATM IV · Peak σ · 25Δ skew · Term slope | Key levels (R/pivot/S) · Unusual flow (σ calls/puts) |
| **Liquidity** | Market-depth chart (mirrored bid/ask around mid) | Spread · Imbalance · Depth ±1% · Top size | Key levels · Book wall (bid/ask size) |
| **Corr** | Correlation heatmap (held names, ρ-coloured cells) | Book ρ · Concentration · Tightest pair · Loosest pair | Pair watch (tightest/loosest) · Concentration (sector %) |

## Data honesty (what's real, what's illustrative)

- **Corr is computable from real data** — correlation of daily returns across the
  held names, from the feed's candle history. Wired in Phase 2 (needs one candle
  fetch per held name; cached).
- **Vol and Liquidity need data the feeds don't carry** — options IV and
  order-book depth. Until the Massive proxy is deployed, their heroes and figures
  are **derived deterministically** from the selected name (the same `symSeed`
  the desktop surface already uses, so mobile and desktop agree), and each hero
  carries a small "illustrative · live when Massive connected" caption. When the
  proxy lands, swap the derivation for the real snapshot/chain call behind the
  same component API.
- The chart band and metrics are already real (price-derived) on any feed.

## Build phases

### Phase 1 — shell + readings (deterministic data) — done
- `useIsNarrow(860)` hook; branch `AnalyticView` to `<StudyMobile/>`.
- `StudyMobile.tsx`: the scroll skeleton (header, sticky tabs, mood strip, name
  rail, hero slot, panel slot, chart band, metrics, footer). Reuse the existing
  `LuminousChannel` and `Metrics` (lift them to exports if needed).
- `readings.tsx`: `VolSmile`, `DepthChart`, `CorrMatrix` SVG components + a
  `readingData(surface, selected, held, selInst)` helper returning
  `{ hero, figures, panels }`. Deterministic `symSeed` source for Vol/Liquidity;
  Corr uses placeholder ρ in this phase.
- `study-mobile.css`: all styles scoped to a `.ana-m` root so they can't touch
  the desktop cockpit; Night palette inherited from `.ana`.
- Ensure the mobile tab bar is hidden beneath the Study (raise `.ana` z-index
  above `.m-tabbar`, or hide the bar while Study is open).
- Safe-area: the scroll pads `env(safe-area-inset-bottom)` so the last card
  clears the home indicator.

### Phase 2 — real correlation — done
- `useCorrelation(ctx, held)` fetches a month of candles per held name, turns
  each into a log-return series, and computes pairwise Pearson ρ on the
  overlapping window. Book ρ, tightest/loosest, and the matrix all derive from
  it; concentration stays sector-based.
- Pairs without feed history fall back to the deterministic placeholder per
  pair; the reading is "returns ρ · live" only when every pair is real, else
  it keeps the illustrative label. Same candle source as the chart band, so
  Corr agrees with the rest of the view.
- The heatmap is diverging: steel for positive ρ, muted brass for negative (an
  inverse mover / diversifier); the cell numbers keep their sign.

### Phase 3 — polish + a11y — done
- The reading (hero + its panels) is keyed by surface and fades/slides in on a
  tab change; `prefers-reduced-motion` disables it.
- The surface tabs and the name rail are both `role="radiogroup"` with
  `role="radio"` + `aria-checked`; chips carry a descriptive `aria-label`
  ("Focus NVDA, up 7.2 percent today").
- The desktop help-dot definitions are reused on mobile (HelpDot/DEFS/surfaceDef
  exported): "?" affordances on Risk appetite, the hero title (the reading's
  own definition), Key levels, Unusual flow and Pair watch, with the fixed
  definition card rendering above the Study.
- focus-visible rings on the back button, ledger rows and detail arrows.
- Thin states hold: Corr with <2 held names shows the encourage state; an empty
  watchlist hides the rail and the ledger shows its follow-names prompt.

Note: HelpDot/DEFS/surfaceDef, LuminousChannel and Metrics are imported from
AnalyticView, which creates a value import cycle with StudyMobile. It resolves
because every use is at render time; DEFS (a const, not hoisted) must therefore
never be read at StudyMobile's module top level — panel help is looked up in a
function, not a top-level map.

## Backlog (unchanged, still relevant)
- **Massive proxy → real Vol & Liquidity.** The proxy is code-complete and
  deploy-ready (`/proxy`, Cloudflare + Vercel); its allowlist now includes the
  options-chain snapshot. Deploying it (owner action: `wrangler deploy -c
  wrangler.market.toml` + `VITE_MARKET_PROXY`) lights up real prices across the
  whole app immediately. **Next build, once it's live:** wire the Vol and
  Liquidity readings to real data, replacing the deterministic derivation —
    - *Liquidity*: real spread, top-of-book size and imbalance from the stock
      snapshot's quote (any stocks plan). The multi-level depth **curve** isn't
      in the REST API, so that shape stays representative.
    - *Vol*: a real IV smile from the options-chain snapshot — **feature-detect**
      it (one probe through the proxy); light up Vol when the chain returns
      data, otherwise keep the illustrative smile. So the owner needn't know up
      front whether their Massive plan includes options.
  Build this against the real responses the deployed proxy returns, not blind.
- **Chart range tabs** already exist in the band; multi-day history still needs
  the proxy's candle endpoint on the free Finnhub tier.
- **Rotate the ElevenLabs voice key** (pasted in chat earlier; lives only in
  browser localStorage).

## Verification (every phase)
- `npm test` — 227 passing stays green; add tests for `readingData` (figure
  derivation, matrix sizes to held count, Corr from returns in Phase 2).
- Playwright local, mobile viewport: open Study → tabs swap the hero in place
  while mood strip + name rail hold; panels change per reading; chart + metrics
  render; no clipping; bottom clears the home indicator.
- Playwright desktop regression: the cockpit is visually unchanged.
- `npm run build` + typecheck clean.
- Deploy on `claude/new-session-lmgv9o` → ff-merge → Pages; verify on the device
  URL before calling it done.
