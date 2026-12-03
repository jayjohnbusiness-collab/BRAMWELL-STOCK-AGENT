import { useEffect, useRef, useState } from "react";
import type { CardContext } from "../cards/types";
import {
  loadCards,
  addCardToBoard,
  removeCardFromBoard,
  BOARD_CHANGED_EVENT,
} from "../cards/storage";
import { CARD_META, ALL_CARD_TYPES } from "../cards/registry";
import { hasToken, getToken, setToken, clearToken } from "../feed/token";
import {
  hasMassiveToken,
  getMassiveToken,
  setMassiveToken,
  clearMassiveToken,
} from "../feed/massiveToken";
import { usingMarketProxy, usingNewsProxy } from "../feed";
import {
  hasEleven,
  elevenKey,
  elevenVoice,
  setElevenKey,
  setElevenVoice,
  elevenLastError,
  ElevenVoice,
  DEFAULT_VOICE,
  BRITISH_VOICE,
} from "../speech/eleven";
import { hasLLMKey, llmKey, setLLMKey, understand, llmLastError, usingManagedProxy, understandingEnabled, verifyLLMKey } from "../agent/understand";
import { LANGS, getLang, setLang, isLangPinned, detectLang, langName, type LangCode } from "../agent/lang";
import { currentTheme, setTheme, type Theme } from "../theme";
import { chimeMuted, setChimeMuted } from "../chime";
import { getProfile, setProfile } from "../profile";
import { isDev } from "../auth";
import { alertLog } from "../alertLog";
import { briefArchive } from "../briefArchive";
import { PortfolioCard } from "./cards/PortfolioCard";
import { TriggersCard } from "./cards/TriggersCard";
import { WatchlistManager } from "./WatchlistManager";
import "../styles/account.css";

/*
 * The Account panel — one clean place for the user's own data, so the board
 * stays a display, not a set of forms. It gathers what was scattered: the
 * holdings editor, the watchlist editor, the live-data connection, and the
 * preferences (theme, alert sound, notifications). A slide-in over a scrim,
 * like the detail drawer, closing on the backdrop or Escape.
 */
export function AccountPanel({
  ctx,
  onClose,
  onResetWelcome,
}: {
  ctx: CardContext;
  onClose: () => void;
  onResetWelcome: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // Keep the latest onClose in a ref so the effects below never need `onClose`
  // in their deps — if they did, every render (the live feed re-renders the app
  // every few seconds) would re-run them and steal focus from whatever the user
  // is typing in, which on iOS dismisses the keyboard mid-entry.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus the close button once, when the panel opens — never again.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Escape closes. Installed once; reads the current onClose via the ref.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="account-scrim" onClick={onClose}>
      <aside
        className="account-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Account"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="account-head">
          <div>
            <div className="account-title">Account</div>
            <div className="account-sub">Your holdings, watchlist, and settings.</div>
          </div>
          <button ref={closeRef} type="button" className="card-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>

        {/* The everyday things — a flat, headerless list so it reads as one
            clean column. Ordered by how often you touch each. */}
        <Group>
          <Panel title="Profile" summary={profileSummary()}>
            <ProfileSection />
          </Panel>
          <Panel title="Holdings" summary={countLabel(ctx.portfolio.all().length, "position", "None")} defaultOpen>
            <PortfolioCard ctx={ctx} size="lg" />
          </Panel>
          <Panel title="Watchlist" summary={countLabel(ctx.market.held().length, "name", "Empty")}>
            <WatchlistManager
              watched={ctx.market.held()}
              onAdd={ctx.watchAdd}
              onRemove={ctx.watchRemove}
              onSuggest={ctx.watchSuggest}
              onReorder={ctx.watchReorder}
              onOpen={ctx.openDetail}
              size="lg"
            />
          </Panel>
          <Panel title="Alerts & triggers" summary={countLabel(ctx.triggers.all().length, "alert", "None")}>
            <TriggersCard ctx={ctx} size="lg" hideControls />
          </Panel>
          <Panel title="Dashboard cards" summary={countLabel(loadCards().length, "card", "None")}>
            <DashboardCardsSection />
          </Panel>
          <Panel title="Appearance & alerts" summary={themeLabel(currentTheme())}>
            <Preferences ctx={ctx} />
          </Panel>
        </Group>

        {/* What Bramwell has done for you — a look-back drawer. */}
        <Group label="History" muted>
          <Panel title="Alert history" summary={countLabel(alertLog().length, "alert", "None yet")}>
            <AlertHistorySection />
          </Panel>
          <Panel title="Daily briefs" summary={countLabel(briefArchive().length, "brief", "None yet")}>
            <BriefArchiveSection />
          </Panel>
        </Group>

        {/* Set-once integrations — tucked into a quiet drawer at the bottom. */}
        <Group label="Setup" muted>
          <Panel title="Market data" summary={marketDataSummary()}>
            <MarketDataSection />
          </Panel>
          <Panel title="Voice & AI" summary={voiceAiSummary()}>
            <VoiceAiSection />
          </Panel>
          <Panel title="Language" summary={langName(getLang())}>
            <LanguageSection />
          </Panel>
        </Group>

        {/* Dev-only tools — present only for the dev account. */}
        {isDev() ? (
          <Group label="Developer" muted>
            <div className="acc-dev">
              <div>
                <div className="acc-dev-title">Reset welcome</div>
                <p className="acc-dev-note">Forget the once-shown welcome card and open it again.</p>
              </div>
              <button type="button" className="btn" onClick={onResetWelcome}>
                Reset
              </button>
            </div>
          </Group>
        ) : null}
      </aside>
    </div>
  );
}

/* A labelled group of collapsible panels (Your Book · Connections · Preferences). */
function Group({ label, muted, children }: { label?: string; muted?: boolean; children: React.ReactNode }) {
  return (
    <section className={`acc-group${muted ? " acc-group-muted" : ""}`} aria-label={label}>
      {label ? <h3 className={`acc-glab${muted ? " muted" : ""}`}>{label}</h3> : null}
      {children}
    </section>
  );
}

/* One collapsible panel: a header row (label + status summary + chevron) that
   expands to reveal the full section. Keeps the sidebar a tidy list; you open
   only what you need. */
function Panel({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`acc-item ${open ? "open" : ""}`}>
      <button
        type="button"
        className="acc-row"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="acc-chev" aria-hidden="true" />
        <span className="acc-label">{title}</span>
        {summary != null ? <span className="acc-summary">{summary}</span> : null}
      </button>
      {open ? <div className="acc-detail">{children}</div> : null}
    </div>
  );
}

/* A status summary with a live dot ("Connected", "Managed", "On"). */
function Live({ children, tone = "live" }: { children: React.ReactNode; tone?: "live" | "news" }) {
  return (
    <span className={`acc-live${tone === "news" ? " acc-live-news" : ""}`}>
      <span className="acc-live-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

/* Profile summary for the panel header: the name, else the email, else a hint. */
function profileSummary() {
  const p = getProfile();
  return p.name || p.email || "Not set";
}

/* A local profile — name + email kept in the browser for personalization. NOT
   a login (Bramwell has no account backend), so there is deliberately no
   password field; storing one client-side would be unsafe and misleading. */
function ProfileSection() {
  const [p, setP] = useState(() => getProfile());
  const [saved, setSaved] = useState(false);
  function save(e: React.FormEvent) {
    e.preventDefault();
    setProfile(p);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  }
  return (
    <form className="account-live" onSubmit={save}>
      <label className="acc-field">
        <span className="acc-field-lab">Name</span>
        <input
          value={p.name}
          onChange={(e) => setP({ ...p, name: e.target.value })}
          placeholder="Your name"
          autoComplete="name"
        />
      </label>
      <label className="acc-field">
        <span className="acc-field-lab">Email</span>
        <input
          type="email"
          value={p.email}
          onChange={(e) => setP({ ...p, email: e.target.value })}
          placeholder="you@example.com"
          autoComplete="email"
          spellCheck={false}
        />
      </label>
      <div className="acc-field-row">
        <button type="submit" className="btn">Save</button>
        {saved ? <span className="acc-saved">Saved ✓</span> : null}
      </div>
      <p className="account-muted" style={{ margin: "4px 0 0", fontSize: "0.8rem" }}>
        Saved on this device only, for personalization — Bramwell has no login accounts yet, so this
        never leaves your browser. No password is kept here.
      </p>
    </form>
  );
}

/* The merged "Market data" panel's status: a News tag (Massive proxy) and/or a
   Prices tag (any live price source). */
function marketDataSummary() {
  const news = usingNewsProxy();
  const prices = usingMarketProxy() || hasToken() || hasMassiveToken();
  if (!news && !prices) return "Not connected";
  return (
    <span className="acc-tags">
      {news ? <Live tone="news">News</Live> : null}
      {prices ? <Live>Prices</Live> : null}
    </span>
  );
}

/* The merged "Voice & AI" panel's status. */
function voiceAiSummary() {
  if (hasEleven()) return <Live>Voice on</Live>;
  if (usingManagedProxy() || hasLLMKey()) return <Live>AI on</Live>;
  return "Off";
}

/* "Market data" — Massive (news/prices) and Finnhub (prices) under one panel. */
function MarketDataSection() {
  return (
    <div className="acc-merged">
      <div className="acc-sub">Massive · news &amp; prices</div>
      <MassiveDataSection />
      <div className="acc-sub">Finnhub · prices</div>
      <LiveDataSection />
    </div>
  );
}

/* "Voice & AI" — the spoken-voice key and the AI-understanding setup together. */
function VoiceAiSection() {
  return (
    <div className="acc-merged">
      <div className="acc-sub">Natural voice</div>
      <VoiceKeySection />
      <div className="acc-sub">AI understanding</div>
      <UnderstandingSection />
    </div>
  );
}

/* "3 positions" / "1 name" / an empty-state word when the count is zero. */
/* Add or remove dashboard cards from settings — the on-board controls are
   desktop-only, so this is how you compose the board on a phone while the home
   screen stays uncluttered. Edits persist and the board updates live. */
function DashboardCardsSection() {
  const [cards, setCards] = useState(() => loadCards());
  useEffect(() => {
    const onChange = () => setCards(loadCards());
    window.addEventListener(BOARD_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(BOARD_CHANGED_EVENT, onChange);
  }, []);
  const present = new Set(cards.map((c) => c.type));
  const available = ALL_CARD_TYPES.filter((t) => !present.has(t));
  return (
    <div className="acc-cards">
      <p className="account-muted" style={{ margin: "0 0 2px", fontSize: "0.8rem" }}>
        Add or remove cards here, so the home board stays tidy on your phone. Reordering and resizing
        live on the desktop board.
      </p>
      {cards.length > 0 ? (
        <ul className="acc-card-list">
          {cards.map((c) => (
            <li key={c.type} className="acc-card-row">
              <span className="acc-card-name">{CARD_META[c.type].title}</span>
              <button
                type="button"
                className="chip"
                onClick={() => setCards(removeCardFromBoard(c.type))}
                aria-label={`Remove ${CARD_META[c.type].title} card`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="account-muted" style={{ margin: 0 }}>No cards on the board.</p>
      )}
      {available.length > 0 ? (
        <div className="acc-card-add">
          <span className="acc-card-add-lab">Add a card</span>
          {available.map((t) => (
            <button
              key={t}
              type="button"
              className="picker-item"
              onClick={() => setCards(addCardToBoard(t))}
            >
              <span className="picker-title">{CARD_META[t].title}</span>
              <span className="picker-blurb small">{CARD_META[t].blurb}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="account-muted" style={{ margin: 0 }}>Every card is on the board.</p>
      )}
    </div>
  );
}

function countLabel(n: number, noun: string, empty: string): string {
  if (n === 0) return empty;
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function fmtPrice(n: number): string {
  return "$" + n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
function fmtWhen(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today · ${time}`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function fmtBriefDate(iso: string): string {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  const date = new Date(y, (m || 1) - 1, d || 1);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/* Alert history — every fired alert and squawk, with the price at the time. */
function AlertHistorySection() {
  const items = alertLog();
  if (items.length === 0) {
    return <p className="acc-empty-note">Nothing yet — Bramwell will log alerts and squawks here as they fire.</p>;
  }
  return (
    <div className="acc-log">
      {items.map((a) => (
        <div className="acc-log-row" key={a.id}>
          <div className="acc-log-main">
            <div className="acc-log-l">{a.text}</div>
            <div className="acc-log-s">{a.name} · {a.symbol}</div>
          </div>
          <div className="acc-log-when">
            <div className="acc-log-p">{fmtPrice(a.price)}</div>
            <div>{fmtWhen(a.at)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* Daily brief archive — scroll back through past morning briefs. */
function BriefArchiveSection() {
  const items = briefArchive();
  if (items.length === 0) {
    return <p className="acc-empty-note">No briefs yet — your morning brief will be kept here each day.</p>;
  }
  return (
    <div className="acc-briefs">
      {items.map((b, i) => (
        <details className="acc-brief" key={b.date} open={i === 0}>
          <summary className="acc-brief-sum">{fmtBriefDate(b.date)}</summary>
          <p className="acc-brief-body">{b.text}</p>
        </details>
      ))}
    </div>
  );
}

function themeLabel(t: Theme): string {
  return t === "light"
    ? "Light"
    : t === "glass"
      ? "Glass dark"
      : t === "glass-light"
        ? "Glass light"
        : "Dark";
}

/* ------------------------------------------------------ Live data (Massive) */

function MassiveDataSection() {
  const managed = usingMarketProxy();
  const newsOnly = !managed && usingNewsProxy();
  const connected = hasMassiveToken();
  const [key, setKey] = useState("");

  function connect(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setMassiveToken(k);
    // The feed reads the key when it's constructed, so a reload swaps
    // simulated data for live cleanly.
    window.location.reload();
  }

  function disconnect() {
    clearMassiveToken();
    window.location.reload();
  }

  // Managed proxy: live prices for everyone, no key to enter.
  if (managed) {
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> Live prices on
          <span className="account-muted"> · served by Bramwell</span>
        </p>
        <p className="account-muted" style={{ margin: 0, fontSize: "0.8rem" }}>
          Live US prices come through Bramwell's market-data proxy, which holds the Massive key
          server-side — nothing to set up, and used ahead of Finnhub.
        </p>
      </div>
    );
  }

  // News-only proxy: Massive powers causes, prices come from Finnhub below.
  if (newsOnly) {
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> News &amp; causes on
          <span className="account-muted"> · served by Bramwell</span>
        </p>
        <p className="account-muted" style={{ margin: 0, fontSize: "0.8rem" }}>
          Move causes come from Massive's live company news through Bramwell's proxy. This plan
          doesn't carry live prices, so those come from Finnhub below.
        </p>
      </div>
    );
  }

  if (connected) {
    const masked = maskKey(getMassiveToken());
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> Massive key stored
          <span className="account-muted"> · {masked}</span>
        </p>
        <p className="account-muted" style={{ margin: 0, fontSize: "0.8rem" }}>
          Note: Massive blocks direct browser calls (CORS), so a pasted key only works where that
          isn't enforced. For live prices in the browser, deploy the market-data proxy (see
          <code> /proxy</code>) — or use Finnhub below.
        </p>
        <button type="button" className="chip" onClick={disconnect}>
          Remove key
        </button>
      </div>
    );
  }

  return (
    <div className="account-live">
      <p className="account-muted" style={{ margin: 0 }}>
        <a href="https://massive.com" target="_blank" rel="noreferrer" style={{ color: "var(--brass)" }}>
          Massive
        </a>{" "}
        serves live US prices, but blocks direct browser calls (CORS). The clean way in is the
        market-data proxy (see <code>/proxy</code>): it holds one Massive key server-side and every
        user gets live data — no key here. A pasted key below is kept only in this browser and works
        only where CORS isn't enforced.
      </p>
      <form onSubmit={connect} className="account-live-form">
        <input
          aria-label="Massive API key"
          type="password"
          placeholder="Massive API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!key.trim()}>
          Store key
        </button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------- Live data */

function LiveDataSection() {
  const connected = hasToken();
  const [key, setKey] = useState("");

  function connect(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setToken(k);
    // The feed reads the token when it's constructed, so a reload swaps
    // simulated data for live cleanly.
    window.location.reload();
  }

  function disconnect() {
    clearToken();
    window.location.reload();
  }

  if (connected) {
    // Show a masked hint of the stored key, never the whole thing.
    const masked = maskKey(getToken());
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> Connected to Finnhub
          <span className="account-muted"> · {masked}</span>
        </p>
        <button type="button" className="chip" onClick={disconnect}>
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <div className="account-live">
      <p className="account-muted" style={{ margin: 0 }}>
        Paste a free{" "}
        <a href="https://finnhub.io" target="_blank" rel="noreferrer" style={{ color: "var(--brass)" }}>
          Finnhub
        </a>{" "}
        key for live prices. It's stored only in this browser.
      </p>
      <form onSubmit={connect} className="account-live-form">
        <input
          aria-label="Finnhub API key"
          type="password"
          placeholder="Finnhub API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!key.trim()}>
          Connect
        </button>
      </form>
    </div>
  );
}

/** "abc1…wxyz" — a short masked hint so the user recognises which key is stored. */
function maskKey(k: string): string {
  if (k.length <= 6) return "••••";
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}

/* ---------------------------------------------------------- Natural voice */

function VoiceKeySection() {
  const [connected, setConnected] = useState(() => hasEleven());
  const [key, setKey] = useState("");
  const [voice, setVoice] = useState(() => (elevenVoice() === DEFAULT_VOICE ? "" : elevenVoice()));
  const [testMsg, setTestMsg] = useState("");
  const [testing, setTesting] = useState(false);

  // Runs inside the click, so audio playback is unlocked. Confirms the key works
  // and the natural voice actually plays — or reports exactly why it can't.
  async function testVoice() {
    setTesting(true);
    setTestMsg("Testing…");
    const v = new ElevenVoice();
    v.unlock();
    let failed = false;
    await v.speak("Good evening. Bramwell here, at your service.", () => {
      failed = true;
    });
    setTesting(false);
    setTestMsg(
      failed
        ? `Couldn't use ElevenLabs — ${elevenLastError() || "unknown error"}`
        : "Playing now — you should hear the natural voice.",
    );
  }

  function connect(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setElevenKey(k);
    setElevenVoice(voice.trim()); // empty → the default British voice
    setKey("");
    setConnected(true);
  }

  function disconnect() {
    setElevenKey("");
    setConnected(false);
  }

  if (connected) {
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> Natural voice on
          <span className="account-muted"> · {maskKey(elevenKey())}</span>
        </p>
        <p className="account-muted" style={{ margin: "4px 0 0", fontSize: "0.8rem" }}>
          Voice: {elevenVoice() === DEFAULT_VOICE ? "Adam (free premade default)" : elevenVoice()}
        </p>
        <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
          <button type="button" className="btn" onClick={testVoice} disabled={testing}>
            {testing ? "Testing…" : "Test voice"}
          </button>
          <button type="button" className="chip" onClick={disconnect}>
            Turn off
          </button>
        </div>
        {testMsg ? (
          <p className="account-muted" style={{ margin: "8px 0 0", fontSize: "0.8rem" }}>
            {testMsg}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="account-live">
      <p className="account-muted" style={{ margin: 0 }}>
        Give Bramwell a natural voice with an{" "}
        <a href="https://elevenlabs.io" target="_blank" rel="noreferrer" style={{ color: "var(--brass)" }}>
          ElevenLabs
        </a>{" "}
        text-to-speech key. Use a TTS-only key with a spend cap — it's stored only in this browser.
      </p>
      <p className="account-muted" style={{ margin: "6px 0 0", fontSize: "0.78rem" }}>
        Paste the <b>full secret key</b> (it starts with <code>sk_</code>), shown when you create the key in
        ElevenLabs → Settings → API Keys — not the key's ID.
      </p>
      <p className="account-muted" style={{ margin: "6px 0 0", fontSize: "0.78rem" }}>
        Leave Voice ID blank for the free premade default (Adam). ElevenLabs’ free plan only allows premade voices via
        the API — the British butler voice “George” (<code>{BRITISH_VOICE}</code>) needs a paid plan.
      </p>
      {key.trim() && !key.trim().startsWith("sk_") ? (
        <p className="account-muted" style={{ margin: "6px 0 0", fontSize: "0.78rem", color: "var(--down, #e2726f)" }}>
          That doesn't look like a secret key — it should start with <code>sk_</code>. You may have copied the key ID.
        </p>
      ) : null}
      <form onSubmit={connect} className="account-live-form">
        <input
          aria-label="ElevenLabs API key"
          type="password"
          placeholder="ElevenLabs API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <input
          aria-label="Voice ID (optional)"
          type="text"
          placeholder="Voice ID (optional)"
          value={voice}
          onChange={(e) => setVoice(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!key.trim()}>
          Enable
        </button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------- AI understanding */

function UnderstandingSection() {
  const managed = usingManagedProxy();
  const [connected, setConnected] = useState(() => hasLLMKey());
  const [key, setKey] = useState("");
  const [testMsg, setTestMsg] = useState("");
  const [testing, setTesting] = useState(false);

  function connect(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setLLMKey(k);
    setKey("");
    setConnected(true);
    setTestMsg("");
  }

  function disconnect() {
    setLLMKey("");
    setConnected(false);
    setTestMsg("");
  }

  async function testUnderstanding() {
    setTesting(true);
    setTestMsg("Testing…");
    const canonical = await understand("any names worth keeping an eye on?");
    setTesting(false);
    setTestMsg(
      canonical
        ? `Working — understood that as “${canonical}”.`
        : `Couldn't reach it — ${llmLastError() || "unknown error"}`,
    );
  }

  async function verifyKey() {
    setTesting(true);
    setTestMsg("Verifying…");
    const err = await verifyLLMKey();
    setTesting(false);
    setTestMsg(err ?? "Key verified — valid and reachable.");
  }

  // Managed proxy: understanding is on for everyone, no key to enter.
  if (managed) {
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> AI understanding on
          <span className="account-muted"> · managed by Bramwell</span>
        </p>
        <p className="account-muted" style={{ margin: "4px 0 0", fontSize: "0.8rem" }}>
          Bramwell understands unfamiliar phrasing automatically — nothing to set up. It's used only as a fallback when
          his built-in understanding can't place a request, and it never invents market data.
        </p>
        <div style={{ marginTop: "8px" }}>
          <button type="button" className="btn" onClick={testUnderstanding} disabled={testing}>
            {testing ? "Testing…" : "Test"}
          </button>
        </div>
        {testMsg ? (
          <p className="account-muted" style={{ margin: "8px 0 0", fontSize: "0.8rem" }}>{testMsg}</p>
        ) : null}
      </div>
    );
  }

  if (connected) {
    return (
      <div className="account-live">
        <p className="account-line">
          <span className="live-dot" aria-hidden="true" /> AI understanding on
          <span className="account-muted"> · {maskKey(llmKey())}</span>
        </p>
        <p className="account-muted" style={{ margin: "4px 0 0", fontSize: "0.8rem" }}>
          Bramwell falls back to AI only when his built-in understanding can't place a request — so unfamiliar wording
          still lands on a real answer. It classifies the request; it never invents market data.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
          <button type="button" className="btn" onClick={testUnderstanding} disabled={testing}>
            {testing ? "Working…" : "Test"}
          </button>
          <button type="button" className="chip" onClick={verifyKey} disabled={testing}>
            Verify key
          </button>
          <button type="button" className="chip" onClick={disconnect}>
            Turn off
          </button>
        </div>
        {testMsg ? (
          <p className="account-muted" style={{ margin: "8px 0 0", fontSize: "0.8rem" }}>
            {testMsg}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="account-live">
      <p className="account-muted" style={{ margin: 0 }}>
        Add an{" "}
        <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" style={{ color: "var(--brass)" }}>
          Anthropic API key
        </a>{" "}
        so Bramwell can understand phrasings his built-in rules miss. Used only as a fallback; stored only in this
        browser. Use a key with a spend cap.
      </p>
      <form onSubmit={connect} className="account-live-form">
        <input
          aria-label="Anthropic API key"
          type="password"
          placeholder="Anthropic API key (sk-ant-…)"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!key.trim()}>
          Enable
        </button>
      </form>
    </div>
  );
}

/* --------------------------------------------------------------- Language */

function LanguageSection() {
  const [, force] = useState(0);
  const enabled = understandingEnabled();
  const pinned = isLangPinned();
  const current = getLang();
  const detected = detectLang();

  function choose(v: string) {
    setLang(v === "auto" ? "auto" : (v as LangCode));
    force((n) => n + 1);
  }

  return (
    <div className="account-live">
      <p className="account-muted" style={{ margin: 0 }}>
        Bramwell listens and replies in your language. It follows your device by default — change it any time.
      </p>
      <label className="account-lang-field">
        <span className="account-muted" style={{ fontSize: "0.8rem" }}>
          Speak &amp; reply in
        </span>
        <select
          className="account-select"
          aria-label="Language"
          value={pinned ? current : "auto"}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="auto">Auto-detect (now: {langName(detected)})</option>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.native} — {l.label}
            </option>
          ))}
        </select>
      </label>
      {current !== "en" && !enabled ? (
        <p className="account-muted" style={{ margin: "8px 0 0", fontSize: "0.8rem" }}>
          To understand and reply in {langName(current)}, turn on <strong>AI understanding</strong> above. Without it
          Bramwell will still hear you in {langName(current)}, but answer in English.
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------ Preferences */

function Preferences({ ctx }: { ctx: CardContext }) {
  const [theme, setThemeState] = useState<Theme>(() => currentTheme());
  const [muted, setMuted] = useState(() => chimeMuted());
  const notify = ctx.triggers.notifyState;

  function chooseTheme(next: Theme) {
    setTheme(next);
    setThemeState(next);
  }

  function toggleSound() {
    const next = !muted;
    setChimeMuted(next);
    setMuted(next);
  }

  return (
    <div className="account-prefs">
      <Pref label="Theme">
        <div className="seg" role="group" aria-label="Theme">
          <button
            type="button"
            className={`seg-btn${theme === "light" ? " on" : ""}`}
            aria-pressed={theme === "light"}
            onClick={() => chooseTheme("light")}
          >
            Light
          </button>
          <button
            type="button"
            className={`seg-btn${theme === "dark" ? " on" : ""}`}
            aria-pressed={theme === "dark"}
            onClick={() => chooseTheme("dark")}
          >
            Dark
          </button>
          <button
            type="button"
            className={`seg-btn${theme === "glass-light" ? " on" : ""}`}
            aria-pressed={theme === "glass-light"}
            onClick={() => chooseTheme("glass-light")}
          >
            Glass light
          </button>
          <button
            type="button"
            className={`seg-btn${theme === "glass" ? " on" : ""}`}
            aria-pressed={theme === "glass"}
            onClick={() => chooseTheme("glass")}
          >
            Glass dark
          </button>
        </div>
      </Pref>

      <Pref label="Alert sound">
        <button type="button" className="chip" aria-pressed={!muted} onClick={toggleSound}>
          {muted ? "🔕 Off" : "🔔 On"}
        </button>
      </Pref>

      <Pref label="Notifications">
        {notify === "granted" ? (
          <span className="account-muted">Enabled</span>
        ) : notify === "denied" ? (
          <span className="account-muted">Blocked in browser</span>
        ) : notify === "unsupported" ? (
          <span className="account-muted">Not supported</span>
        ) : (
          <button type="button" className="chip" onClick={ctx.triggers.requestNotify}>
            Enable
          </button>
        )}
      </Pref>
    </div>
  );
}

function Pref({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="account-pref">
      <span className="account-pref-label">{label}</span>
      {children}
    </div>
  );
}
