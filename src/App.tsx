import { useEffect, useRef, useState } from "react";
import { Bramwell } from "./agent/bramwell";
import { Market } from "./agent/market";
import { composeMorningBriefing } from "./agent/briefing";
import { marketStatus } from "./market/hours";
import { joinIncome, totalAnnual, nextPayment, yieldOnValue } from "./dividend/income";
import {
  isPortfolioValueQuery,
  parse,
  parseNews,
  parsePosition,
  parseTrigger,
  watchTarget,
} from "./agent/nlu";
import type { Instrument, ScreenPayload } from "./agent/types";
import { learnedAnswer, teach } from "./agent/learned";
import { understandingEnabled, understand, translate, answer, narrate } from "./agent/understand";
import { getLang, isEnglish } from "./agent/lang";
import { createFeed, fetchLatestNews, hasLiveKey } from "./feed";
import { createAttributor } from "./attribution";
import { useMarketFeed } from "./hooks/useMarketFeed";
import { useVoice } from "./hooks/useVoice";
import { loadWatchlist, saveWatchlist, loadCustom, saveCustom } from "./watchlist/storage";
import { TriggerStore } from "./triggers/store";
import { firedLine, triggerFires, type Trigger, type TriggerKind } from "./triggers/types";
import { fireNotification, notifyState, requestNotify } from "./notify";
import { playChime } from "./chime";
import { PortfolioStore } from "./portfolio/store";
import { valuePosition, portfolioTotals } from "./portfolio/types";
import { money } from "./components/cards/parts";
import { Mark } from "./brand/Mark";
import { Conversation, type ChatMessage } from "./components/Conversation";
import { Composer } from "./components/Composer";
import { CardBoard } from "./components/CardBoard";
import type { CardContext } from "./cards/types";
import { TickerDetail } from "./components/TickerDetail";
import { AccountPanel } from "./components/AccountPanel";
import { Welcome } from "./components/Welcome";
import { hasWelcomed, markWelcomed, clearWelcomed } from "./welcome";
import { VoiceOverlay } from "./components/VoiceOverlay";
import { VoiceOrb } from "./components/VoiceOrb";
import { AnalyticView } from "./components/analytic/AnalyticView";
import { conciergeEnabled } from "./analytic/gate";
import { MobileTabBar } from "./components/mobile/MobileTabBar";
import { PortfolioSummary } from "./components/mobile/PortfolioSummary";
import { getProfile, joinYear } from "./profile";
import { getTier, TIER_META } from "./tier";
import { CommandBar } from "./components/CommandBar";
import { FirstRunChecklist } from "./components/FirstRunChecklist";
import { checklistDismissed, dismissChecklist } from "./onboarding";
import { logAlert } from "./alertLog";
import { archiveBrief } from "./briefArchive";
import { HoldingsView } from "./components/mobile/HoldingsView";
import { MarketsView } from "./components/mobile/MarketsView";
import "./styles/global.css";
import "./styles/app.css";
import "./styles/mobile.css";

/** The time-of-day part of the Home greeting. */
function timeGreeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

// A butler is always in the room: one quiet line of presence on arrival,
// no chime, no "Yes?".
const INTRO: ChatMessage = {
  id: "intro",
  from: "bramwell",
  text: "I'm keeping an eye on your names. I'll speak up the moment something's worth your while.",
};

export default function App() {
  // The Market (read-model) and Bramwell (brain) are built once and shared:
  // the feed hydrates the Market, and the brain reads the same instance.
  const marketRef = useRef<Market | null>(null);
  if (marketRef.current === null) {
    const market = new Market();
    // Re-add any tickers the user added beyond the built-in set, so the saved
    // watchlist can reference them.
    for (const c of loadCustom()) {
      market.add({
        symbol: c.symbol,
        name: c.name,
        kind: "equity",
        basePrice: 0,
        changePct: 0,
        prevChangePct: 0,
        cause: null,
      });
    }
    const saved = loadWatchlist();
    if (saved) market.setWatchlist(saved); // the persisted list wins over defaults
    marketRef.current = market;
  }
  const market = marketRef.current;

  const agentRef = useRef<Bramwell | null>(null);
  if (agentRef.current === null) agentRef.current = new Bramwell(market);
  const agent = agentRef.current;

  const feedRef = useRef(createFeed());
  const attributorRef = useRef(createAttributor());

  // The trigger book, built once. The live loop evaluates it; a ref indirection
  // lets the fire handler use voice/messages defined further down.
  const triggerStoreRef = useRef<TriggerStore | null>(null);
  if (triggerStoreRef.current === null) triggerStoreRef.current = new TriggerStore();
  const triggerStore = triggerStoreRef.current;
  const triggerFireRef = useRef<(fired: Trigger[]) => void>(() => {});

  // The book of positions, built once.
  const portfolioStoreRef = useRef<PortfolioStore | null>(null);
  if (portfolioStoreRef.current === null) {
    portfolioStoreRef.current = new PortfolioStore();
    // Let the agent weigh the user's positions by value ("my top holding").
    market.setPositionsProvider(() => portfolioStoreRef.current?.all() ?? []);
  }
  const portfolioStore = portfolioStoreRef.current;

  const { alert, ack, feedStatus, hydrated } = useMarketFeed(
    market,
    feedRef.current,
    attributorRef.current,
    triggerStore,
    (fired) => triggerFireRef.current(fired),
    // Whole-book context for portfolio-level triggers (day P/L, any holding).
    () => {
      const values = portfolioStore.all().map((p) => {
        const i = market.bySymbol(p.symbol);
        return valuePosition(p, {
          price: i?.basePrice ?? 0,
          changePct: i?.changePct ?? 0,
          name: i?.name ?? p.symbol,
        });
      });
      return {
        bookDayAbs: values.length ? portfolioTotals(values).dayAbs : undefined,
        holdings: market
          .held()
          .map((i) => ({ symbol: i.symbol, name: i.name, changePct: i.changePct })),
      };
    },
  );

  const idRef = useRef(1);
  // Guards the once-per-mount morning briefing (a localStorage date guards it
  // once per calendar day across reloads).
  const briefedRef = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [{ ...INTRO, ts: Date.now() }]);
  const [working, setWorking] = useState(false);
  const [screen, setScreen] = useState<ScreenPayload>({ kind: "none" });
  const [awaitingChoice, setAwaitingChoice] = useState(false);
  // A question Bramwell couldn't answer and is waiting to be taught the answer to.
  const [teachQ, setTeachQ] = useState<string | null>(null);
  // Mobile: the chat lives in a slide-up drawer (cards are the main view).
  const [chatOpen, setChatOpen] = useState(false);
  // The symbol whose detail drawer is open, if any.
  const [detailSymbol, setDetailSymbol] = useState<string | null>(null);
  // Whether the Account panel (holdings, watchlist, settings) is open.
  const [accountOpen, setAccountOpen] = useState(false);
  // The Concierge-tier Analytic cockpit (full-screen), gated behind the tier.
  const [analyticOpen, setAnalyticOpen] = useState(false);

  // The ⌘K command bar (ask Bramwell, or jump to a name or view).
  const [cmdkOpen, setCmdkOpen] = useState(false);
  // First-run checklist on the home board.
  const [checklistHidden, setChecklistHidden] = useState(() => checklistDismissed());
  // The one-time welcome, shown on a visitor's first arrival.
  const [showWelcome, setShowWelcome] = useState(() => !hasWelcomed());
  // Mobile-only: which tab's view fills the main pane (Home = hero + board,
  // Markets = the index/movers view). Holdings, Ask, and Study open overlays
  // and leave this as it was. Ignored entirely on desktop.
  const [mobileView, setMobileView] = useState<"home" | "holdings" | "markets">("home");
  const [, forceRender] = useState(0);

  // ⌘K / Ctrl-K toggles the command bar from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Voice dispatches spoken commands through the same pipeline as typing.
  // A ref breaks the definition cycle (the hook needs the handler, the handler
  // needs the hook's speak/cancel).
  const dispatchRef = useRef<(text: string) => void>(() => {});
  const wakeAckRef = useRef<() => void>(() => {});
  const voice = useVoice(
    (text) => dispatchRef.current(text),
    () => wakeAckRef.current(),
  );

  function nextId(): string {
    idRef.current += 1;
    return `m${idRef.current}`;
  }

  // A chat message, stamped with the moment it was sent.
  function chatMsg(from: "user" | "bramwell", text: string): ChatMessage {
    return { id: nextId(), from, text, ts: Date.now() };
  }

  // Persist the watchlist (and any user-added tickers) and re-render.
  function persist() {
    saveWatchlist(market.watchlistSymbols());
    saveCustom(market.customInstruments());
    forceRender((n) => n + 1);
  }

  function handleSend(text: string) {
    voice.cancel(); // a new request stops Bramwell mid-word
    setMessages((prev) => [...prev, chatMsg("user", text)]);

    // Learning — teach-back. If Bramwell just asked to be taught an answer, this
    // message IS the answer (unless the user waves it off). Remember it so he can
    // give it next time.
    if (teachQ) {
      const q = teachQ;
      setTeachQ(null);
      if (/\b(never mind|nevermind|forget it|cancel|skip|don'?t worry|no thanks?)\b/i.test(text)) {
        say("As you wish.");
        return;
      }
      teach(q, text.trim());
      say("Noted — I'll remember that. Ask me again whenever you like.");
      return;
    }

    // Learning — recall. A previously-taught answer to this question wins over a
    // shrug; it only exists for questions he couldn't answer before.
    const recalled = learnedAnswer(text);
    if (recalled) {
      say(recalled);
      return;
    }

    runDispatch(text, { llmTried: false, original: text });
  }
  dispatchRef.current = handleSend;

  // The routing core, shared by a fresh user message and by an AI-translated
  // retry. `original` is the user's real wording — used for the teach-back
  // question and for the AI translation — so an LLM re-route keeps the user's
  // intent even though `text` may be a canonical rephrasing.
  function runDispatch(text: string, opts: { llmTried: boolean; original: string }) {
    // A standing alert ("tell me if NVDA drops below 200").
    const trig = parseTrigger(text);
    if (trig) { void setTriggerFromChat(trig); return; }
    if (isPortfolioValueQuery(text)) { answerPortfolio(text); return; }
    const pos = parsePosition(text);
    if (pos) { void setPositionFromChat(pos); return; }
    const newsAsk = parseNews(text);
    if (newsAsk) { void newsFromChat(newsAsk.namePhrase); return; }
    if (isDividendQuery(text)) { void answerDividends(text); return; }
    const intent = parse(text);
    if (intent.kind === "brief") { void briefFromChat(); return; }
    if (intent.kind === "watch") {
      const target = watchTarget(text);
      if (target) { void addFromChat(target); return; }
    }

    setWorking(true);
    // Answer inside two seconds or show a quiet working state; no filler.
    window.setTimeout(() => {
      const reply = agent.respond(text);
      // Couldn't place it locally → if AI understanding is on, ask the model to
      // translate the ORIGINAL wording into a command and route that, once.
      if (reply.learnable && !opts.llmTried && understandingEnabled()) {
        understand(opts.original)
          .then(async (canonical) => {
            // A known command fits the wording → route it locally (fast, exact).
            if (canonical && canonical.toLowerCase() !== text.toLowerCase()) {
              setWorking(false);
              runDispatch(canonical, { llmTried: true, original: opts.original });
              return;
            }
            // Nothing local fits → answer it dynamically, grounded in live data.
            const dynamic = await answer(opts.original, market.snapshot());
            setWorking(false);
            if (dynamic) finishReply({ spoken: dynamic, screen: { kind: "none" } }, opts.original);
            else finishReply(reply, opts.original);
          })
          .catch(() => { setWorking(false); finishReply(reply, opts.original); });
        return;
      }
      // Placed it locally → when AI is on, rephrase the exact answer in
      // Bramwell's voice (every figure pinned) so it never sounds templated.
      void deliverReply(reply, opts.original);
    }, 650);
  }

  // Deliver a locally-placed reply. When AI understanding is on, the engine's
  // exact draft (numbers, names already computed) is rephrased by the model so
  // the wording is fresh each time while the facts stay correct; the AI never
  // sees the card or changes the screen payload. Falls back to the local draft
  // when AI is off, the reply can't be narrated, or the call fails.
  async function deliverReply(
    reply: ReturnType<Bramwell["respond"]>,
    original: string,
  ) {
    let out = reply;
    if (
      understandingEnabled() &&
      !reply.learnable &&
      !reply.awaitingChoice &&
      reply.spoken.trim().length > 0
    ) {
      const phrased = await narrate(original, reply.spoken, market.snapshot());
      if (phrased) out = { ...reply, spoken: phrased };
    }
    setWorking(false);
    finishReply(out, original);
  }

  // An analytical answer composed outside the agent (portfolio value, dividend
  // income). Same contract as deliverReply: pin the computed draft's figures,
  // let the model rephrase the wording when AI is on, else emit the draft.
  async function sayAnswer(draft: string, original?: string) {
    if (!draft.trim()) return;
    if (!understandingEnabled()) {
      emit(draft);
      return;
    }
    setWorking(true);
    const phrased = await narrate(original ?? "", draft, market.snapshot());
    setWorking(false);
    emit(phrased || draft);
  }

  // Render one agent reply: speak it, show its screen payload, and — when
  // nothing could answer — offer to learn the answer for next time.
  function finishReply(reply: ReturnType<Bramwell["respond"]>, original: string) {
    const spoken =
      reply.learnable && reply.spoken.trim().length > 0
        ? `${reply.spoken} If you tell me the answer, I'll remember it for next time.`
        : reply.spoken;
    if (reply.learnable) setTeachQ(original);
    if (spoken.trim().length > 0) emit(spoken);
    if (reply.screen && reply.screen.kind !== "none") setScreen(reply.screen);
    setAwaitingChoice(Boolean(reply.awaitingChoice));
    persist(); // Bramwell may have edited the watchlist ("watch Tesla")
  }

  // The morning briefing: once prices have hydrated (first poll done), and at
  // most once per calendar day, Bramwell greets the user unprompted with the
  // day's posture, the book, earnings due today, and any alert already met.
  useEffect(() => {
    if (briefedRef.current || !hydrated) return;
    briefedRef.current = true;
    const today = isoToday();
    if (loadBriefedOn() === today) return; // already greeted today
    void buildBriefing(true).then(({ text }) => {
      saveBriefedOn(today);
      if (text) {
        emit(text);
        archiveBrief(today, text);
      }
    });
    // buildBriefing reads stable refs; run once, when prices first hydrate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // Woken by name with no question yet — Bramwell acknowledges and waits.
  wakeAckRef.current = () => {
    voice.cancel();
    const line = "At your service. What can I do for you?";
    emit(line);
  };

  // A fired trigger: Bramwell speaks up in chat, and (if allowed) a browser
  // notification reaches the user even when the tab isn't focused.
  triggerFireRef.current = (fired: Trigger[]) => {
    if (fired.length > 0) playChime(); // one discreet chime for the batch
    for (const t of fired) {
      const i = market.bySymbol(t.symbol);
      const q = { price: i?.basePrice ?? t.value, changePct: i?.changePct ?? 0 };
      const line = firedLine(t, q);
      emit(line);
      fireNotification("Bramwell", line);
      logAlert({ symbol: t.symbol, name: i?.name ?? t.symbol, text: line, price: q.price, kind: t.kind });
    }
    forceRender((n) => n + 1);
  };

  // Set a standing alert from chat: resolve (and start tracking) the name, then
  // register the trigger. "hits/reaches N" picks a direction from the price.
  async function setTriggerFromChat(spec: {
    namePhrase: string;
    kind: "above" | "below" | "move" | "cross";
    value: number;
  }) {
    setWorking(true);
    const r = await addName(spec.namePhrase);
    setWorking(false);
    const inst = r.instrument;
    if (!inst) {
      const msg = r.ok ? "I couldn't quite place that name." : r.message;
      emit(msg);
      return;
    }
    let kind: TriggerKind = spec.kind === "cross" ? "above" : spec.kind;
    if (spec.kind === "cross") kind = spec.value >= inst.basePrice ? "above" : "below";
    triggerStore.add({ symbol: inst.symbol, name: inst.name, kind, value: spec.value });
    requestNotify().then(() => forceRender((n) => n + 1));

    const name = cap(inst.name);
    const line =
      kind === "move"
        ? `Very good — I'll let you know if ${name} moves ${spec.value}% either way.`
        : `Very good — I'll tell you the moment ${name} goes ${kind} ${spec.value}.`;
    emit(line);
    setScreen({ kind: "quote", instrument: inst });
    forceRender((n) => n + 1);
  }

  // Put an English reply on screen and speak it, verbatim.
  function pushReply(text: string) {
    setMessages((prev) => [...prev, chatMsg("bramwell", text)]);
    voice.speak(text); // spoken aloud only when voice is on
  }

  // Every Bramwell reply flows through here. In English it shows immediately;
  // in another language it is translated first (a brief working state), then
  // shown and spoken in that tongue. If translation is unavailable or fails,
  // the English stands — Bramwell is never left mute.
  function emit(text: string) {
    if (!text.trim()) return;
    if (isEnglish() || !understandingEnabled()) {
      pushReply(text);
      return;
    }
    setWorking(true);
    translate(text, getLang())
      .then((tr) => {
        setWorking(false);
        pushReply(tr || text);
      })
      .catch(() => {
        setWorking(false);
        pushReply(text);
      });
  }

  function say(text: string) {
    emit(text);
  }

  // Record a position from chat, resolving/tracking the name first. A missing
  // cost defaults to the current price, so P/L starts at zero.
  async function setPositionFromChat(spec: {
    namePhrase: string;
    shares: number;
    cost: number;
  }) {
    setWorking(true);
    const r = await addName(spec.namePhrase);
    setWorking(false);
    const inst = r.instrument;
    if (!inst) {
      say(r.ok ? "I couldn't quite place that name." : r.message);
      return;
    }
    const price = market.bySymbol(inst.symbol)?.basePrice ?? 0;
    const cost = spec.cost > 0 ? spec.cost : price;
    portfolioStore.set(inst.symbol, spec.shares, cost);
    forceRender((n) => n + 1);

    const value = spec.shares * price;
    const basis = spec.cost > 0 ? ` at ${spec.cost.toFixed(2)}` : "";
    say(
      `Noted — ${trimShares(spec.shares)} of ${cap(inst.name)}${basis}. That's worth about ${money(value)} as it stands.`,
    );
    setScreen({ kind: "quote", instrument: inst });
  }

  // Answer "what's my portfolio worth / how am I doing".
  function answerPortfolio(original?: string) {
    const values = portfolioStore.all().map((p) => {
      const i = market.bySymbol(p.symbol);
      return valuePosition(p, {
        price: i?.basePrice ?? 0,
        changePct: i?.changePct ?? 0,
        name: i?.name ?? p.symbol,
      });
    });
    if (values.length === 0) {
      say("You've nothing recorded yet — tell me what you hold, say, \"100 NVDA at 150\".");
      return;
    }
    const t = portfolioTotals(values);
    const day = `${t.dayAbs >= 0 ? "up" : "down"} ${money(Math.abs(t.dayAbs))} on the day`;
    let line = `Your book's worth ${money(t.marketValue)} at the moment`;
    if (t.hasBasis) {
      line += `. It's ${t.plAbs >= 0 ? "up" : "down"} ${money(Math.abs(t.plAbs))} overall, about ${Math.abs(
        t.plPct,
      ).toFixed(1)} percent, and ${day}.`;
    } else {
      line += ` — ${day}.`;
    }
    void sayAnswer(line, original);
  }

  // "How much do I make in dividends?" — total the income across held payers.
  async function answerDividends(original?: string) {
    setWorking(true);
    const positions = portfolioStore.all();
    const symbols = Array.from(
      new Set([...market.held().map((i) => i.symbol), ...positions.map((p) => p.symbol)]),
    );
    const infos = await (feedRef.current.dividends?.(symbols) ?? Promise.resolve([]));
    setWorking(false);
    if (infos.length === 0) {
      say("None of your names pay a dividend just now.");
      return;
    }
    const rows = joinIncome(infos, positions);
    const annual = totalAnnual(rows);
    const next = nextPayment(rows, Date.now());
    const marketValue = positions.reduce(
      (s, p) => s + p.shares * (market.bySymbol(p.symbol)?.basePrice ?? 0),
      0,
    );
    const yld = yieldOnValue(annual, marketValue);
    if (annual > 0) {
      const top = [...rows].sort((a, b) => b.annualIncome - a.annualIncome)[0];
      let line = `Roughly ${money(annual)} a year — a yield of ${yld.toFixed(1)}% on your book.`;
      if (next) {
        line = `Your next payout's about ${money(next.payment)} from ${cap(
          market.bySymbol(next.symbol)?.name ?? next.symbol,
        )} around ${spokenDate(next.payDate)}. ${line}`;
      }
      if (top && top.shares > 0) {
        line += ` ${cap(market.bySymbol(top.symbol)?.name ?? top.symbol)}'s your biggest payer.`;
      }
      void sayAnswer(line, original);
    } else {
      const names = rows.map((r) => cap(market.bySymbol(r.symbol)?.name ?? r.symbol));
      say(
        `A few of your names pay — ${listPhrase(names)} — but you've nothing recorded, so there's no income to total yet.`,
      );
    }
  }

  // Assemble the morning briefing inputs from the live snapshot: the watchlist
  // posture, the book's totals, today's earnings among the user's names, and any
  // standing alert whose condition is already met. The wording lives in the
  // (pure, tested) composer; this only gathers the facts.
  async function buildBriefing(
    firstOfDay: boolean,
  ): Promise<{ text: string | null; heldRows: Instrument[] }> {
    const held = market.held();

    // The book's totals, when anything is recorded.
    const values = portfolioStore.all().map((p) => {
      const i = market.bySymbol(p.symbol);
      return valuePosition(p, {
        price: i?.basePrice ?? 0,
        changePct: i?.changePct ?? 0,
        name: i?.name ?? p.symbol,
      });
    });
    const t = values.length ? portfolioTotals(values) : null;
    const book = t
      ? { dayAbs: t.dayAbs, hasBasis: t.hasBasis, plAbs: t.plAbs, plPct: t.plPct, marketValue: t.marketValue }
      : null;

    // Earnings today among the names followed.
    let earningsToday: string[] = [];
    const events = await (feedRef.current.events?.(held.map((i) => i.symbol)) ?? Promise.resolve([]));
    const today = isoToday();
    const dueSymbols = new Set(events.filter((e) => e.date === today).map((e) => e.symbol.toUpperCase()));
    earningsToday = held.filter((i) => dueSymbols.has(i.symbol)).map((i) => i.name);

    // Standing alerts whose condition is already met right now.
    const alertsMet = triggerStore
      .all()
      .filter((tr) => {
        const i = market.bySymbol(tr.symbol);
        return i ? triggerFires(tr, { price: i.basePrice, changePct: i.changePct }) : false;
      })
      .map((tr) => tr.name);
    const uniqueAlerts = [...new Set(alertsMet)];

    const text = composeMorningBriefing({
      hour: new Date().getHours(),
      firstOfDay,
      held: held.map((i) => ({
        symbol: i.symbol,
        name: i.name,
        changePct: i.changePct,
        cause: i.cause,
      })),
      book,
      earningsToday,
      alertsMet: uniqueAlerts,
      marketPhase: marketStatus(new Date()).phase,
    });
    return { text, heldRows: held };
  }

  // On-demand "brief me": the fuller briefing, with the holdings on screen.
  async function briefFromChat() {
    setWorking(true);
    const { text, heldRows } = await buildBriefing(false);
    setWorking(false);
    const line =
      text ?? "Nothing on your watch just yet — add a few names and I'll keep the book for you.";
    emit(line);
    if (heldRows.length) setScreen({ kind: "table", title: "Your holdings", rows: heldRows });
  }

  // "What's the recent news on X" — resolve the company (without adding it to
  // the watchlist) and read back the freshest headlines.
  async function newsFromChat(namePhrase: string) {
    const feed = feedRef.current;
    if (!feed.news) {
      say("I'll need live data connected before I can pull the news, I'm afraid.");
      return;
    }
    setWorking(true);

    // Resolve to a symbol without watching it.
    let symbol: string | undefined;
    let name = namePhrase.trim();
    const res = market.resolve(namePhrase);
    if (res.status === "ok") {
      symbol = res.instrument.symbol;
      name = res.instrument.name;
    } else {
      const candidate = symbolCandidate(namePhrase);
      let hit = candidate && feed.lookup ? await feed.lookup(candidate) : null;
      if (!hit && feed.search) {
        const s = await feed.search(namePhrase);
        if (s && feed.lookup) hit = await feed.lookup(s.symbol);
      }
      if (hit) {
        symbol = hit.symbol;
        name = hit.name;
      }
    }
    if (!symbol) {
      setWorking(false);
      say(`I couldn't find a company called "${namePhrase.trim()}", I'm afraid.`);
      return;
    }

    const items = await feed.news(symbol);
    setWorking(false);
    if (items.length === 0) {
      say(`Nothing recent on ${cap(name)} that I can see.`);
      return;
    }
    const top = items.slice(0, 3);
    const lines = top
      .map((n) => `“${n.headline}” — ${n.source}, ${relTime(n.datetime)}`)
      .join("  •  ");
    say(`Here's the latest on ${cap(name)} — ${lines}`);
  }

  // The shared add engine. Known names resolve through the registry; an unknown
  // ticker or company name is looked up live from the feed (name + quote) and
  // added. Returns a structured result so both the watchlist field and the chat
  // can phrase it their own way.
  type AddResult =
    | { ok: true; instrument: Instrument }
    | { ok: false; message: string; instrument?: Instrument };

  async function addName(text: string): Promise<AddResult> {
    const res = market.resolve(text);
    if (res.status === "ambiguous") {
      const [a, b] = res.options;
      return { ok: false, message: `Which would that be — ${a.name}, or ${b.name}?` };
    }
    if (res.status === "ok") {
      if (market.isWatched(res.instrument.symbol)) {
        return {
          ok: false,
          message: `${cap(res.instrument.name)}'s already on your list.`,
          instrument: res.instrument,
        };
      }
      market.watch(res.instrument.symbol);
      persist();
      return { ok: true, instrument: res.instrument };
    }

    // Not a known name — look it up live: first as a ticker, then by company
    // name (e.g. "Amazon" → AMZN, "Shell" → SHEL).
    const feed = feedRef.current;
    if (!feed.lookup) {
      return { ok: false, message: "I don't have anything by that name, I'm afraid." };
    }

    const candidate = symbolCandidate(text);
    let found = candidate ? await feed.lookup(candidate) : null;
    if (!found && feed.search) {
      const hit = await feed.search(text);
      if (hit) found = await feed.lookup(hit.symbol);
    }

    if (found) {
      const instrument: Instrument = {
        symbol: found.symbol,
        name: found.name,
        kind: "equity",
        basePrice: found.price,
        changePct: found.changePct,
        prevChangePct: 0,
        cause: null,
      };
      market.add(instrument);
      market.watch(found.symbol);
      persist();
      return { ok: true, instrument: market.bySymbol(found.symbol) ?? instrument };
    }
    return {
      ok: false,
      message: hasLiveKey()
        ? `I couldn't find anything under "${text.trim()}", I'm afraid.`
        : `Connect live data and I'll add "${text.trim()}" for you.`,
    };
  }

  // The watchlist "Add" field: a message to show (empty on success).
  async function handleAdd(text: string): Promise<string> {
    const r = await addName(text);
    return r.ok ? "" : r.message;
  }

  // A spoken "add / watch X" from the chat: same engine, butler phrasing, and
  // it drops the added name onto the screen like any other quote.
  async function addFromChat(target: string) {
    setWorking(true);
    const r = await addName(target);
    setWorking(false);

    const spoken = r.ok
      ? `Of course. I'll keep an eye on ${cap(r.instrument.name)} for you.`
      : r.message;

    if (spoken.trim().length > 0) emit(spoken);
    if (r.instrument) setScreen({ kind: "quote", instrument: r.instrument });
    setAwaitingChoice(false);
  }

  // Typeahead: closest matching tickers for a partial query, best-effort.
  async function handleSuggest(query: string): Promise<{ symbol: string; name: string }[]> {
    const feed = feedRef.current;
    if (!feed.suggest) return [];
    return feed.suggest(query);
  }

  function handleRemove(symbol: string) {
    market.unwatch(symbol);
    // A user-added ticker is dropped entirely so it isn't re-fetched.
    if (market.isCustom(symbol)) market.removeInstrument(symbol);
    persist();
  }

  function handleReorder(symbols: string[]) {
    market.reorderWatchlist(symbols);
    persist();
  }

  const lastReply = [...messages].reverse().find((m) => m.from === "bramwell")?.text;

  // A compact feed state for the Portfolio card's live badge: live when quotes
  // are flowing, connecting while it spins up, or a clear warning when a fetch
  // fails. Null with no key (the demo feed). (The header no longer shows market
  // status — that lives in the optional Market clock card.)
  const liveState: { tone: "live" | "wait" | "error"; label: string } | null = !hasLiveKey()
    ? null
    : feedStatus == null
      ? { tone: "wait", label: "Connecting" }
      : feedStatus.ok > 0
        ? { tone: "live", label: "Live" }
        : { tone: "error", label: "No data" };

  // The shared context both the board and the Account panel read from.
  const cardCtx: CardContext = {
    market,
    screen,
    alert,
    live: liveState,
    onAck: ack,
    watchAdd: handleAdd,
    watchRemove: handleRemove,
    watchReorder: handleReorder,
    watchSuggest: handleSuggest,
    earnings: (symbols) => feedRef.current.events?.(symbols) ?? Promise.resolve([]),
    openDetail: (symbol) => setDetailSymbol(symbol),
    openAccount: () => setAccountOpen(true),
    candles: (symbol, range) =>
      feedRef.current.candles?.(symbol, range) ?? Promise.resolve(null),
    dividends: (symbols) => feedRef.current.dividends?.(symbols) ?? Promise.resolve([]),
    news: (symbols) => fetchLatestNews(symbols),
    triggers: {
      all: () => triggerStore.all(),
      add: (input) => {
        triggerStore.add(input);
        forceRender((n) => n + 1);
      },
      remove: (id) => {
        triggerStore.remove(id);
        forceRender((n) => n + 1);
      },
      rearm: (id) => {
        triggerStore.rearm(id);
        forceRender((n) => n + 1);
      },
      notifyState: notifyState(),
      requestNotify: () => requestNotify().then(() => forceRender((n) => n + 1)),
    },
    portfolio: {
      all: () => portfolioStore.all(),
      set: (symbol, shares, cost) => {
        portfolioStore.set(symbol, shares, cost);
        forceRender((n) => n + 1);
      },
      remove: (symbol) => {
        portfolioStore.remove(symbol);
        forceRender((n) => n + 1);
      },
    },
    version: feedStatus?.at ?? 0,
  };

  return (
    <div className="app-shell" data-mview={mobileView}>
      <header className="app-header">
        <span className="wordmark">Bramwell</span>
        <Mark size={30} tone="ink" />
        <span className="tagline small state-note">Your market, kept in order.</span>
        {/* Just the actions — the brand lockup on the left, the menu icons on
            the right. (Market open/closed moved to the Market clock card.) */}
        <div className="header-right">
          <div className="header-actions">
            <button
              type="button"
              className="chip account-btn cmdk-trigger"
              onClick={() => setCmdkOpen(true)}
              title="Search — ask Bramwell or jump (⌘K)"
              aria-label="Search"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                <path d="m20 20-3.2-3.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span className="btn-label">Search</span>
              <span className="cmdk-kbd">⌘K</span>
            </button>
            {conciergeEnabled() ? (
              <button
                type="button"
                className="chip account-btn analytic-btn"
                onClick={() => setAnalyticOpen(true)}
                title="The Study — an optional research room for members"
              >
                <span aria-hidden="true" className="analytic-arch">
                  <Mark size={15} tone="brass" title="The Study" />
                </span>{" "}
                <span className="btn-label">The Study</span>
              </button>
            ) : null}
            <button
              type="button"
              className="chip account-btn"
              onClick={() => setAccountOpen(true)}
              title="Holdings, watchlist, and settings"
            >
              <AccountIcon /> <span className="btn-label">Account</span>
            </button>
            {/* Mobile-only: open the chat drawer (cards are the main view). */}
            <button
              type="button"
              className="chip account-btn chat-toggle"
              onClick={() => setChatOpen(true)}
              title="Ask Bramwell"
              aria-label="Ask Bramwell"
            >
              <ChatIcon /> <span className="btn-label">Chat</span>
            </button>
          </div>
        </div>
      </header>
      <hr className="rule" />

      <div className="app-grid">
        {/* Desktop-only: the Arch mark as a full-height watermark behind the
            board column, favouring the right so the greeting keeps the left.
            Pinned in .app-grid (which doesn't scroll) so its apex stays under
            the header and never scrolls away. Mobile keeps the small corner
            peek in .home-greet instead (this is hidden ≤860px). */}
        <div className="home-arch" aria-hidden="true">
          <svg viewBox="0 0 430 620" fill="none" preserveAspectRatio="xMidYMid meet">
            <defs>
              <linearGradient id="archFull" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="1" />
                <stop offset="0.55" stopColor="currentColor" stopOpacity="0.62" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0.07" />
              </linearGradient>
            </defs>
            <path d="M40 620 L40 215 A175 175 0 0 1 390 215 L390 620" stroke="url(#archFull)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
            <path d="M98 620 L98 235 A117 117 0 0 1 332 235 L332 620" stroke="url(#archFull)" strokeWidth="2" opacity="0.6" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        <section className={`conv-pane${chatOpen ? " open" : ""}`} aria-label="Conversation">
          <div className="conv-drawer-head">
            <span className="small state-note">Ask Bramwell</span>
            <button type="button" className="chip" onClick={() => setChatOpen(false)}>Done</button>
          </div>
          <Conversation messages={messages} working={working} />
          <Composer
            onSend={handleSend}
            awaitingChoice={awaitingChoice}
            showSuggestions={!messages.some((m) => m.from === "user")}
            voice={{
              available: voice.available,
              enabled: voice.enabled,
              listening: voice.listening,
              speaking: voice.speaking,
              onToggle: voice.toggle,
            }}
          />
        </section>

        <div className="screen-pane">
          {/* home-stack is transparent to layout (display:contents), so on
              desktop the board stays a direct child of .screen-pane exactly as
              before. The greeting sits above the board on BOTH desktop and
              mobile; the portfolio-value hero is mobile-only (the board's
              Portfolio card leads on desktop). */}
          <div className="home-stack">
            <div className="home-greet">
              <span className="home-greet-peek" aria-hidden="true">
                <svg viewBox="0 0 200 230" fill="none">
                  <defs>
                    <linearGradient id="archPeek" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="currentColor" stopOpacity="1" />
                      <stop offset="1" stopColor="currentColor" stopOpacity="0.05" />
                    </linearGradient>
                  </defs>
                  <path d="M20 230 L20 90 A80 80 0 0 1 180 90 L180 230" stroke="url(#archPeek)" strokeWidth="2.5" />
                  <path d="M48 230 L48 96 A52 52 0 0 1 152 96 L152 230" stroke="url(#archPeek)" strokeWidth="1.5" opacity="0.6" />
                </svg>
              </span>
              {(() => {
                const name = getProfile().name.trim();
                const tier = getTier();
                return (
                  <>
                    <h2 className="home-greet-hi">
                      {timeGreeting()},
                      {name ? <>{" "}<span className="home-greet-name">{name}</span></> : null}
                    </h2>
                    {name ? (
                      <div className="home-greet-id">
                        <span className="greet-chip" data-tier={tier}>
                          <span className="greet-chip-mk" aria-hidden="true">
                            <svg width="17" height="17" viewBox="0 0 32 32" fill="none">
                              <path
                                d="M7 23 L7 15 A9 9 0 0 1 25 15 L25 23 L20.5 23 L20.5 15 A4.5 4.5 0 0 0 11.5 15 L11.5 23 Z"
                                fill="currentColor"
                              />
                              <rect x="4" y="23.4" width="24" height="2.7" rx="1.35" fill="currentColor" />
                            </svg>
                          </span>
                          <b className="greet-chip-label">{TIER_META[tier].label}</b>
                        </span>
                        <span className="home-greet-since">since &rsquo;{joinYear()}</span>
                      </div>
                    ) : null}
                  </>
                );
              })()}
            </div>
            {(() => {
              if (checklistHidden) return null;
              const steps = [
                { key: "hold", label: "Add a holding", sub: "Tell Bramwell “I own 100 NVDA at 150”.", done: cardCtx.portfolio.all().length > 0, onAct: () => setAccountOpen(true) },
                { key: "alert", label: "Set an alert", sub: "“Tell me if NVDA drops below 200.”", done: cardCtx.triggers.all().length > 0, onAct: () => setAccountOpen(true) },
                { key: "ask", label: "Ask Bramwell", sub: "“What’s moving today?” — type or speak.", done: messages.some((m) => m.from === "user"), onAct: () => setChatOpen(true) },
              ];
              if (steps.every((s) => s.done)) return null;
              return (
                <FirstRunChecklist
                  steps={steps}
                  onDismiss={() => {
                    dismissChecklist();
                    setChecklistHidden(true);
                  }}
                />
              );
            })()}
            <div className="m-hero-wrap">
              <PortfolioSummary ctx={cardCtx} />
            </div>
            <div className="board-wrap">
              <CardBoard ctx={cardCtx} />
            </div>
          </div>
          <div className="holdings-stack">
            <HoldingsView ctx={cardCtx} />
          </div>
          <div className="markets-stack">
            <MarketsView ctx={cardCtx} onOpen={(s) => setDetailSymbol(s)} />
          </div>
        </div>
      </div>

      <MobileTabBar
        active={mobileView}
        showStudy={conciergeEnabled()}
        onHome={() => {
          setAccountOpen(false);
          setChatOpen(false);
          setAnalyticOpen(false);
          setDetailSymbol(null);
          setMobileView("home");
        }}
        onHoldings={() => {
          setAccountOpen(false);
          setChatOpen(false);
          setAnalyticOpen(false);
          setDetailSymbol(null);
          setMobileView("holdings");
        }}
        onAsk={() => setChatOpen(true)}
        onMarkets={() => {
          setAccountOpen(false);
          setChatOpen(false);
          setAnalyticOpen(false);
          setDetailSymbol(null);
          setMobileView("markets");
        }}
        onStudy={() => setAnalyticOpen(true)}
      />

      {/* Mobile-only: the Bramwell orb floats bottom-right and starts voice. */}
      {voice.available && !voice.enabled && !chatOpen && !accountOpen && !analyticOpen && !detailSymbol && !showWelcome ? (
        <button
          type="button"
          className="orb-fab"
          onClick={() => voice.toggle()}
          aria-label="Talk to Bramwell"
          title="Talk to Bramwell"
        >
          <VoiceOrb speaking={voice.speaking} working={working} listening={voice.listening} />
        </button>
      ) : null}

      {analyticOpen ? (
        <AnalyticView ctx={cardCtx} onClose={() => setAnalyticOpen(false)} />
      ) : null}

      {detailSymbol ? (
        <TickerDetail
          symbol={detailSymbol}
          market={market}
          position={(() => {
            const p = portfolioStore.all().find((x) => x.symbol === detailSymbol);
            if (!p) return null;
            const i = market.bySymbol(detailSymbol);
            return valuePosition(p, {
              price: i?.basePrice ?? 0,
              changePct: i?.changePct ?? 0,
              name: i?.name ?? detailSymbol,
            });
          })()}
          onEdit={() => setAccountOpen(true)}
          loadProfile={(s) =>
            feedRef.current.profile?.(s) ?? Promise.resolve(null)
          }
          loadNews={(s) => feedRef.current.news?.(s) ?? Promise.resolve([])}
          loadEvents={(symbols) =>
            feedRef.current.events?.(symbols) ?? Promise.resolve([])
          }
          onSetTargetAlert={(sym, name, target) => {
            const price = market.bySymbol(sym)?.basePrice ?? target;
            triggerStore.add({
              symbol: sym,
              name,
              kind: target >= price ? "above" : "below",
              value: target,
            });
            requestNotify().then(() => forceRender((n) => n + 1));
            forceRender((n) => n + 1);
          }}
          onClose={() => setDetailSymbol(null)}
        />
      ) : null}

      {showWelcome ? (
        <Welcome
          onClose={() => {
            markWelcomed();
            setShowWelcome(false);
          }}
          onConnect={() => {
            markWelcomed();
            setShowWelcome(false);
            setAccountOpen(true);
          }}
        />
      ) : null}

      {accountOpen ? (
        <AccountPanel
          ctx={cardCtx}
          onClose={() => setAccountOpen(false)}
          onResetWelcome={() => {
            clearWelcomed();
            setAccountOpen(false);
            setShowWelcome(true);
          }}
        />
      ) : null}

      <CommandBar
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        ctx={cardCtx}
        onJumpSymbol={(symbol) => {
          setCmdkOpen(false);
          setDetailSymbol(symbol);
        }}
        onOpenStudy={
          conciergeEnabled()
            ? () => {
                setCmdkOpen(false);
                setAnalyticOpen(true);
              }
            : undefined
        }
        onOpenAccount={() => {
          setCmdkOpen(false);
          setAccountOpen(true);
        }}
        onAsk={(text) => {
          setCmdkOpen(false);
          setChatOpen(true);
          dispatchRef.current(text);
        }}
      />

      {voice.enabled ? (
        <VoiceOverlay
          interim={voice.interim}
          error={voice.error}
          working={working}
          speaking={voice.speaking}
          lastReply={lastReply}
          onExit={voice.toggle}
        />
      ) : null}
    </div>
  );
}

/** A speech-bubble glyph for the mobile "Chat" button. */
function ChatIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 5.5h16a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H9l-4 3.5V17H4a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

/** A small person glyph for the header Account button. */
function AccountIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.4" fill="currentColor" />
      <path
        d="M5 19.5a7 7 0 0 1 14 0"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

/** Today's date as YYYY-MM-DD (local), for the once-a-day briefing guard. */
function isoToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const BRIEFED_KEY = "bramwell.briefedOn";

/** The date Bramwell last gave the morning briefing, if any. */
function loadBriefedOn(): string | null {
  try {
    return window.localStorage.getItem(BRIEFED_KEY);
  } catch {
    return null;
  }
}

function saveBriefedOn(date: string): void {
  try {
    window.localStorage.setItem(BRIEFED_KEY, date);
  } catch {
    /* private mode or storage full — the briefing simply repeats next load */
  }
}

/** Whether the message is asking about dividends / dividend income. */
function isDividendQuery(text: string): boolean {
  return /\b(dividends?|payouts?|dividend income|div(?:vy| yield)?)\b/i.test(text);
}

/** "September 28" from a YYYY-MM-DD string, for a spoken line. */
function spokenDate(iso: string): string {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  if (!y || !m || !d) return iso;
  const months = [
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
  ];
  return `${months[m - 1]} ${d}`;
}

/** "A", "A and B", "A, B and C". */
function listPhrase(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A plausible ticker from typed text (e.g. "googl" → "GOOGL", "brk.b" → "BRK.B"). */
function symbolCandidate(text: string): string | null {
  const m = text.trim().toUpperCase().match(/^[A-Z][A-Z.]{0,5}$/);
  return m ? m[0] : null;
}

/** Capitalize the first letter, leaving the rest of the name as-is. */
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "100" or "12.5" shares — drop a trailing ".0". */
function trimShares(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}

/** A short relative time for a headline: "12m ago", "3h ago", "yesterday". */
function relTime(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const d = Math.round(s / 86400);
  return d <= 1 ? "yesterday" : `${d}d ago`;
}
