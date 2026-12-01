/*
 * The mobile bottom tab bar — the app's primary navigation on the phone.
 * Five slots with the Ask orb raised in its own centre column so it never
 * clips the tabs beside it. Mobile-only (hidden on desktop via CSS). Home and
 * Markets switch the main pane; Holdings, Ask, and Study open their surfaces.
 */
export function MobileTabBar({
  active,
  onHome,
  onHoldings,
  onAsk,
  onMarkets,
  onStudy,
  showStudy,
}: {
  active: "home" | "holdings" | "markets";
  onHome: () => void;
  onHoldings: () => void;
  onAsk: () => void;
  onMarkets: () => void;
  onStudy: () => void;
  showStudy: boolean;
}) {
  return (
    <nav className="m-tabbar" aria-label="Primary">
      <button type="button" className={`m-tab${active === "home" ? " on" : ""}`} onClick={onHome}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></svg>
        Home
      </button>
      <button type="button" className={`m-tab${active === "holdings" ? " on" : ""}`} onClick={onHoldings}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 14h4" /></svg>
        Holdings
      </button>
      <button type="button" className="m-tab m-ask" onClick={onAsk} aria-label="Ask Bramwell">
        <span className="m-ask-orb" aria-hidden="true">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#bcd3ee" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M6 11a6 6 0 0 0 12 0" /><path d="M12 17v4" /></svg>
        </span>
        Ask
      </button>
      <button type="button" className={`m-tab${active === "markets" ? " on" : ""}`} onClick={onMarkets}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l5-5 4 3 6-7" /><path d="M15 8h4v4" /></svg>
        Markets
      </button>
      <button type="button" className="m-tab" onClick={onStudy} disabled={!showStudy} aria-disabled={!showStudy}>
        <svg width="22" height="22" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M8 22 L8 16 A8 8 0 0 1 24 16 L24 22 L20.5 22 L20.5 16 A4.5 4.5 0 0 0 11.5 16 L11.5 22 Z" /><rect x="6" y="22.3" width="20" height="2.3" rx="1.15" /></svg>
        Study
      </button>
    </nav>
  );
}
