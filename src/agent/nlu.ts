/*
 * A small, rules-based intent parser.
 *
 * This is deliberately not a language model. It is the seam where one would
 * go: it returns a structured intent, and the agent (bramwell.ts) turns that
 * into a reply. Follow-ups are represented as *partial* intents — a metric
 * with no universe, or a day with nothing else — and are merged against the
 * held subject upstream, which is exactly how "and yesterday" resolves.
 */

export type Metric = "gainers" | "losers" | "status" | "largest";
export type Universe = "nasdaq" | "watchlist";
export type Day = "today" | "yesterday";

export interface Intent {
  kind:
    | "wake"
    | "advice"
    | "help"
    | "query"
    | "watch"
    | "unwatch"
    | "brief"
    | "compare"
    | "why"
    | "diversify"
    | "sector"
    | "position"
    | "performer"
    | "unknown";
  metric?: Metric;
  universe?: Universe;
  day?: Day;
  /** True when the text carried any market direction of its own. */
  explicit: boolean;
  text: string;
}

const WAKE = /^\s*(hey\s+)?bramwell\b[\s,.:!?-]*/i;

// Remove is checked before add so "stop watching X" doesn't match "watch".
const UNWATCH =
  /\b(stop watching|stop following|unwatch|unfollow|remove|drop|take off|get rid of|no longer (watch|follow))\b/i;
const WATCH =
  /\b(watch|follow|add|keep an eye on|track|start watching)\b/i;

const ADVICE =
  /\b(should i|shall i|do i|is it a (good |bad )?(buy|sell|time)|worth (buying|selling|it)|good (entry|buy|price|time)|cheap|expensive|overvalued|undervalued|overdue|will it (go|rise|fall|drop|climb)|price target|target price|recommend|advice|hold or sell|buy or sell)\b/i;

const HELP =
  /\b(what can you do|who are you|what are you|how do you work|help me understand|what do you (do|watch|follow))\b/i;

// How spread out the book is — "rate my diversification", "how diversified am
// I?", "am I too concentrated?", "is my book balanced?".
const DIVERSIFY =
  /\bdiversif\w*\b|\bconcentrat\w*\b|\bbalanced\b|\blop[\s-]?sided\b|\bunbalanced\b|\bspread\s+out\b|\bsingle[\s-]?(?:stock|name)\s+risk\b/i;

// The book split by sector — "what's my sector exposure?", "sector breakdown",
// "how much is in tech?", "which sectors am I in?".
const SECTOR =
  /\bsectors?\b[\w\s'-]*\b(exposure|breakdown|mix|allocation|weighting|weight|split|concentration)\b|\b(exposure|breakdown|mix|allocation|weighting|split)\b[\w\s'-]*\bsectors?\b|\bby\s+sector\b|\bwhich\s+sectors?\b|\bhow\s+much[\w\s'-]*\bin\s+(tech\w*|pharma\w*|healthcare|health\s?care|energy|financ\w+|bank\w*|consumer|industrial\w*|utilit\w+|materials?|semi\w*|chips?|real\s?estate|retail)\b/i;

// The single best/worst-performing position the user OWNS — "what's my best
// performing holding?", "my worst position today", "which of my holdings is
// doing best?". Distinct from the gainers list (the watchlist names that are
// up): this names one name out of the user's own positions.
const PERFORMER =
  /\b(best|worst|top|strongest|weakest)[\s-]?performing\b[\w\s'-]*\b(holding|position|stock|share|name|stake)\b(?!s)|\bwhich\b[\w\s'-]*\b(holding|position|stock|name)s?\b[\w\s'-]*\b(doing|performing)\b[\w\s'-]*\b(best|worst)\b|\bmy\s+(best|worst)\s+(?:performing\s+)?(holding|position|stock|performer)\b(?!s)/i;

// A single named position — "how much am I up on NVDA?", "what's my Apple
// worth?", "how many shares of Tesla do I have?", "my Lilly position".
const POSITION =
  /\b(up|down)\s+on\s+[a-z]|\bhow\s+(much|many)\b[\w\s'.-]*\bdo\s+i\s+(have|own|hold)\b|\bmy\s+[\w\s.'-]+?\s+(position|stake)\b|\bhow\s+much\s+(?:is\s+)?my\s+[\w\s.'-]+?\s+worth\b|\bwhat('s| is)\s+my\s+[\w\s.'-]+?\s+worth\b|\bmy\s+(gain|loss|profit)\s+on\b/i;

const GAINERS =
  /\b(gainers?|top performers?|best performers?|highest[\s-]?performing|best[\s-]?performing|top[\s-]?performing|highest performers?|strongest|winners?|leading|leaders|carrying|who'?s up|up the most|biggest gains?|advancers?)\b/i;

const LOSERS =
  /\b(losers?|worst performers?|laggards?|falling|dragging|who'?s down|what'?s down|down the most|biggest (losses|drops)|decliners?)\b/i;

// Direction-agnostic "what's happening" — treated as the day's leaders.
const MOVERS =
  /\b(moving|movers?|what'?s happening|going on|what'?s new|anything moving|whats up|what'?s up)\b/i;

// A filter follow-up: keep the current metric, narrow to the watchlist.
const FILTER =
  /\b(just (the )?ones i (hold|own)|the ones i (hold|own)|just mine|only mine|ones i (hold|own))\b/i;

// A whole-portfolio question — a status read when no metric is present.
const PORTFOLIO =
  /\b(my (portfolio|holdings?|positions?|watchlist)|how('s| is| are) (my|things|we|the portfolio)|my (names?|stuff))\b/i;

// Possessive scoping: "my highest performing stocks", "my top names" — "my"
// followed (possibly with words between) by a holdings noun means the user's
// own watchlist, not the whole market.
const MINE =
  /\bmy\b[\w\s'-]*\b(stocks?|shares?|holdings?|portfolio|positions?|names?|watch\s?list|book|winners?|losers?|performers?|gainers?|movers?)\b/i;

// Plain direction and superlative words. Within a scoped question (the user's
// holdings, or a named market) these pick a side when the strict GAINERS/LOSERS
// patterns miss the phrasing — "which of my holdings are up?", "my best
// positions", "what's red in my book?", "my top names". Bare direction is kept
// out of GAINERS/LOSERS so a quote question ("is NVDA up 5%?") isn't swept in;
// here it only applies once a universe is established.
const DIR_UP = /\b(up|higher|gaining|green|rising|climbing|advancing|positive|in the black)\b/i;
const DIR_DOWN = /\b(down|lower|losing|red|falling|dropping|sinking|declining|slipping|negative|in the red)\b/i;
// "best" implies performance (→ gainers); "biggest/largest/top … holding" implies
// size by value (→ largest), handled by LARGEST below, so it is not here.
const SUP_UP = /\b(best|strongest|highest performing|top performing)\b/i;
const SUP_DOWN = /\b(worst|weakest)\b/i;

// The biggest position(s) by value — a holdings concept, distinct from the
// biggest % gainer: "my top holding", "what's my largest position", "my main
// stake", "what do I own the most of". A size word next to a holdings noun.
const LARGEST =
  /\b(biggest|largest|top|main|heaviest|number\s?one|#\s?1|most\s+valuable)\b[\w\s'-]{0,18}?\b(holding|position|stake|bet|weight|name|stock|share|chunk)s?\b/i;

const NASDAQ = /\b(nasdaq|the market|overall|broadly|today'?s market)\b/i;

const YESTERDAY = /\b(yesterday|prior session|last session|day before)\b/i;
const TODAY = /\b(today|now|currently|at the moment|right now|so far|this session)\b/i;

const MARKETY =
  /\b(up|down|percent|%|move|moving|movers?|price|trading|stock|shares?|index|indices|ticker|market|holdings?|portfolio|performers?)\b/i;

// Filler that is never itself the name being added/removed.
const TARGET_STOP = new Set([
  "it", "them", "that", "this", "these", "those", "one", "ones", "some",
  "the", "a", "an", "my", "our", "list", "stock", "stocks", "share", "shares",
]);

/**
 * Strip command scaffolding from a watch/unwatch utterance down to the bare
 * name. "can you add Shell to my stocks" → "Shell"; "add it" → "" (nothing
 * nameable). This is what the agent resolves against, so filler words like
 * "can" or "stock" can never be mistaken for the ticker.
 */
export function watchTarget(input: string): string {
  let s = input.trim().replace(WAKE, "");
  // Leading politeness: "can you", "could you please", "would you", "please".
  s = s.replace(/^\s*(can|could|would|will)\s+you\s+/i, " ");
  s = s.replace(/^\s*please\s+/i, " ");
  // Destination phrase and everything after it: "to my list", "from my stocks".
  s = s.replace(
    /\b(to|from|on|onto|into|in)\s+(the\s+|my\s+)?(watch\s?list|stock\s?list|stocks?|shares?|list|portfolio|holdings?|names?|positions?)\b.*$/i,
    " ",
  );
  // Command verbs, anywhere.
  s = s.replace(
    /\b(start watching|stop watching|stop following|keep an eye on|no longer (watch|follow)|watch|follow|track|add|remove|drop|unwatch|unfollow|take off|get rid of)\b/gi,
    " ",
  );
  // Any trailing "stock"/"shares"/"please" left dangling ("shell stock").
  s = s.replace(/\b(stock|stocks|shares?|please)\b/gi, " ");
  s = s.replace(/[?.!,]+/g, " ");
  const cleaned = s.replace(/\s+/g, " ").trim();

  // If nothing but filler survived, there's no name to act on.
  const words = cleaned.split(" ").filter(Boolean);
  if (words.length === 0) return "";
  if (words.every((w) => TARGET_STOP.has(w.toLowerCase()))) return "";
  return cleaned;
}

/*
 * Trigger phrasing: "alert me if NVDA drops below 200", "tell me when Tesla is
 * above 300", "notify me if Apple moves 5%". Returns the name to resolve, the
 * kind, and the threshold — or null when the text isn't setting an alert.
 * "cross" (hits/reaches N) is direction-agnostic; the app picks above/below by
 * comparing N to the current price.
 */
export interface TriggerSpec {
  namePhrase: string;
  kind: "above" | "below" | "move" | "cross";
  value: number;
}

const TRIGGER_VERB =
  /\b(alert|notify|tell|let me know|ping|warn|remind|watch .* (for|when|if))\b/i;
const T_BELOW = /\b(below|under|beneath|dips? below|less than|drops? (to|below)|falls? (to|below))\b/i;
const T_ABOVE =
  /\b(above|over|exceeds?|more than|greater than|rises? (to|above)|climbs? (to|above)|tops?)\b/i;
const T_CROSS = /\b(hits?|reaches?|reach|crosses?|touches?|gets? to)\b/i;
const T_MOVE = /\b(moves?|swings?|jumps?|by)\b/i;

export function parseTrigger(input: string): TriggerSpec | null {
  const text = input.trim();
  const num = text.match(/(-?\d+(?:\.\d+)?)\s*(%|percent)?/i);
  if (!num) return null;
  const value = Math.abs(parseFloat(num[1]));
  if (!Number.isFinite(value)) return null;
  const isPct = Boolean(num[2]);

  let kind: TriggerSpec["kind"];
  if (isPct || (T_MOVE.test(text) && !T_BELOW.test(text) && !T_ABOVE.test(text) && !T_CROSS.test(text))) {
    kind = "move";
  } else if (T_BELOW.test(text)) {
    kind = "below";
  } else if (T_ABOVE.test(text)) {
    kind = "above";
  } else if (T_CROSS.test(text)) {
    kind = "cross";
  } else {
    return null;
  }

  // A percent-move alert without an explicit verb is too easily a plain
  // question ("is NVDA up 5%?"); require the alerting intent there.
  if (kind === "move" && !TRIGGER_VERB.test(text)) return null;

  const namePhrase = text
    .replace(TRIGGER_VERB, " ")
    .replace(T_BELOW, " ")
    .replace(T_ABOVE, " ")
    .replace(T_CROSS, " ")
    .replace(T_MOVE, " ")
    .replace(/(-?\d+(?:\.\d+)?)\s*(%|percent|dollars?|\$)?/gi, " ")
    .replace(
      /\b(me|if|when|whenever|the|is|its|it'?s|it|to|for|that|a|an|of|price|stock|shares?|today|either way|up|down|gets?)\b/gi,
      " ",
    )
    .replace(/[^\w.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!namePhrase) return null;

  return { namePhrase, kind, value };
}

/*
 * Position phrasing: "I own 100 shares of NVDA at 150", "hold 50 Tesla at 250",
 * "bought 10 AAPL @ 180". Returns the name, share count, and cost (0 when the
 * user didn't state a price — the app fills the current price as the basis).
 */
export interface PositionSpec {
  namePhrase: string;
  shares: number;
  cost: number;
}

const POS_VERB = /\b(own|owns|hold|holds|holding|have|has|bought|buy|purchased|got)\b/i;
const POS_COST =
  /(?:\bat\b|@|\bfor\b|\beach\b|\bcost(?:s|ing)?\b|\bpaid\b|\baround\b|\bavg\b|\baverage\b)\s*\$?\s*(-?\d+(?:\.\d+)?)/i;

export function parsePosition(input: string): PositionSpec | null {
  const text = input.trim();
  if (!POS_VERB.test(text)) return null;

  // Pull the cost first, then remove it so the remaining number is the shares.
  let rest = text;
  const at = text.match(POS_COST);
  const cost = at ? Math.abs(parseFloat(at[1])) : 0;
  if (at && at.index != null) {
    rest = `${rest.slice(0, at.index)} ${rest.slice(at.index + at[0].length)}`;
  }

  const sh = rest.match(/(-?\d+(?:\.\d+)?)/);
  const shares = sh ? Math.abs(parseFloat(sh[1])) : NaN;
  if (!Number.isFinite(shares) || shares <= 0) return null;

  const namePhrase = rest
    .replace(POS_VERB, " ")
    .replace(/(-?\d+(?:\.\d+)?)/g, " ")
    .replace(/\b(shares?|units?|of|the|a|an|at|for|each|stock|my|i|to)\b/gi, " ")
    .replace(/[^\w.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!namePhrase) return null;

  return { namePhrase, shares, cost };
}

const PF_SUBJECT = /\b(portfolio|holdings?|positions?|book)\b/i;
const PF_ASK =
  /\b(worth|value|valued|balance|how much|p\s*&?\s*l|pnl|profit|gain|gains|loss|losses|net|total)\b/i;
// "How's my portfolio DOING" — a wellbeing phrasing that should lead with the
// book's value, not a watchlist status read. Kept off "performing" so the
// best/worst-performer intent ("my best performing holding") still wins.
const PF_HEALTH = /\b(doing|going|faring|looking|shaping up)\b/i;
// A bare "how's my portfolio" — a general question about the book with no
// value or wellbeing word — also leads with value.
const PF_BARE_HOW = /^\s*(?:so[,\s]+)?how(?:'s|s|\b)/i;
// …unless it carries a more specific angle, which has its own intent and must
// win: diversification, sector/exposure, the best/worst performer, the
// largest/smallest name, a direction, dividends, risk/allocation. Kept here so
// "how concentrated is my portfolio" and "how are my holdings performing" are
// not swallowed as a plain value question.
const PF_SPECIFIC =
  /\b(diversif\w*|concentrat\w*|spread|sector|exposure|perform\w*|best|worst|biggest|largest|smallest|top|bottom|up|down|gain\w*|los\w*|dividend\w*|yield|beta|risk\w*|allocat\w*|weight\w*)\b/i;

/**
 * "What's my portfolio worth", "how much am I up", "my holdings p&l", the
 * wellbeing form "how's my portfolio/book/holdings doing", and a bare "how's my
 * portfolio" — all lead with the book's value. A "how" question that carries a
 * more specific angle (diversification, sector, performer, a direction, …) is
 * left to its own intent.
 */
export function isPortfolioValueQuery(input: string): boolean {
  const t = input.trim();
  if (!PF_SUBJECT.test(t)) return false;
  if (PF_ASK.test(t) || PF_HEALTH.test(t)) return true;
  return PF_BARE_HOW.test(t) && !PF_SPECIFIC.test(t);
}

/*
 * News phrasing: "recent news on Palantir", "what's the latest on NVDA",
 * "any headlines for Tesla", "what's new with Apple". Returns the company to
 * look up, or null when it isn't a news request (or no name was given).
 */
const NEWS_WORD = /\b(news|headlines?|updates?|developments?|latest|what'?s new)\b/i;

export function parseNews(input: string): { namePhrase: string } | null {
  const t = input.trim().replace(WAKE, "");
  if (!NEWS_WORD.test(t)) return null;
  const namePhrase = t
    .replace(NEWS_WORD, " ")
    .replace(
      /\b(the|recent|any|some|on|about|for|with|of|regarding|around|what'?s|whats|what|is|are|there|me|give|tell|show|get|pull|find|please|latest|new|company|stock|shares?|today|now|currently|going on)\b/gi,
      " ",
    )
    .replace(/[^\w.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!namePhrase) return null;
  return { namePhrase };
}

// A request for the session summary.
const BRIEF =
  /\b(catch me up|catch up|brief me|briefing|the rundown|rundown|fill me in|what'?s the story|state of play|where (do|does) (things|we|it) stand|how'?s everything|how are things|give me the (rundown|summary|picture)|summar(y|ise|ize)|the picture|bring me up to speed)\b/i;

// "vs / versus / compare X and Y" — a head-to-head.
const COMPARE = /\b(vs\.?|versus|compared? (to|with|against)|compare)\b/i;

// A bare "why" follow-up ("why?", "what's driving it?", "how come?").
const WHY =
  /\b(why|why'?s|what'?s (driving|behind|going on with|causing)|how come|what happened (to|with)?)\b/i;

export function parse(input: string): Intent {
  const text = input.trim();
  const stripped = text.replace(WAKE, "").trim();

  // A bare wake word with nothing after it. A butler does not say "Yes?".
  if (WAKE.test(text) && stripped.length === 0) {
    return { kind: "wake", explicit: false, text };
  }

  const body = stripped.length ? stripped : text;

  if (BRIEF.test(body)) return { kind: "brief", explicit: false, text: body };
  if (COMPARE.test(body)) return { kind: "compare", explicit: false, text: body };
  // Portfolio-analysis intents go before ADVICE so a "do I have / own / hold"
  // position question isn't caught by the advice detector's bare "do i".
  if (SECTOR.test(body)) return { kind: "sector", explicit: false, text: body };
  // "best/worst performing holding" names one of the user's own positions —
  // checked before POSITION and the gainers list so it isn't caught by either.
  if (PERFORMER.test(body)) return { kind: "performer", explicit: false, text: body };
  // "my biggest/largest position" is the largest-holding query, not a single
  // named position — let those fall through to the metric path.
  if (POSITION.test(body) && !LARGEST.test(body))
    return { kind: "position", explicit: false, text: body };
  if (ADVICE.test(body)) return { kind: "advice", explicit: false, text: body };
  if (HELP.test(body)) return { kind: "help", explicit: false, text: body };
  if (DIVERSIFY.test(body)) return { kind: "diversify", explicit: false, text: body };
  if (UNWATCH.test(body)) return { kind: "unwatch", explicit: false, text: body };
  if (WATCH.test(body)) return { kind: "watch", explicit: false, text: body };
  // "Why?" and its kin — resolved against the current subject (or a named one).
  if (WHY.test(body)) return { kind: "why", explicit: false, text: body };

  let metric: Metric | undefined = GAINERS.test(body)
    ? "gainers"
    : LOSERS.test(body)
      ? "losers"
      : undefined;

  // The biggest position by value — checked before the direction words so "top
  // holding" reads as size, not as a gainer.
  if (!metric && LARGEST.test(body)) metric = "largest";

  const filter = FILTER.test(body);
  const portfolio = PORTFOLIO.test(body) || MINE.test(body);
  const universe: Universe | undefined =
    filter || portfolio || metric === "largest"
      ? "watchlist"
      : NASDAQ.test(body)
        ? "nasdaq"
        : undefined;

  // "What's moving?" with no explicit direction → the day's leaders.
  if (!metric && MOVERS.test(body)) metric = "gainers";

  // Within a scoped question, resolve the direction / superlative words the
  // strict gainers/losers patterns miss — "which of my holdings are up?", "my
  // best positions", "what's down in my book?". Only once a universe is set, so
  // a bare quote question stays a quote.
  if (!metric && universe) {
    if (DIR_DOWN.test(body) || SUP_DOWN.test(body)) metric = "losers";
    else if (DIR_UP.test(body) || SUP_UP.test(body)) metric = "gainers";
  }

  // A whole-portfolio question with no metric and no filter → a status read.
  if (!metric && portfolio && !filter) metric = "status";

  const day: Day | undefined = YESTERDAY.test(body)
    ? "yesterday"
    : TODAY.test(body)
      ? "today"
      : undefined;

  const explicit = Boolean(metric || universe || day);
  if (explicit) return { kind: "query", metric, universe, day, explicit, text: body };

  // Nothing structural. Still let the agent try to resolve an instrument.
  if (MARKETY.test(body)) return { kind: "query", explicit: false, text: body };

  return { kind: "unknown", explicit: false, text: body };
}

/*
 * A forgiving fallback classifier.
 *
 * The strict parser above is precise but literal; users phrase the same request
 * a hundred ways ("what's ripping today", "any names worth watching", "how's my
 * book holding up"). Rather than make them learn Bramwell's wording, this scores
 * an utterance against the vocabulary of the things he can ALREADY answer and
 * routes to the closest one. It's only consulted after the strict parse and a
 * ticker lookup both come up empty, so a real quote or command is never
 * second-guessed. Returns null when nothing scores — then it's genuinely unknown.
 */
// Bare "up"/"down" are intentionally NOT here — they appear in non-directional
// phrases ("holding up", "what's up") and the strict parser already catches the
// real movers wordings. The fuzzy net leans on richer, less ambiguous words.
const LOOSE_UP =
  /\b(gain(?:ing|ers|ed|s)?|best|top|highest|winning|winners?|lead(?:ing|ers)?|strong(?:est)?|soar(?:ing)?|surg(?:e|ing)|ripping|rally(?:ing)?|green|flying|climb(?:ing)?|moon(?:ing)?|pump(?:ing)?|outperform(?:ing|ers)?|standouts?|crushing it|killing it|on fire|rocketing|popping)\b/gi;
const LOOSE_DOWN =
  /\b(los(?:ing|ers|es|s|t)?|worst|laggards?|weak(?:est)?|tank(?:ing|ed)?|drop(?:ping|ped|s)?|fall(?:ing|en)?|sink(?:ing)?|slid(?:e|ing)?|bleed(?:ing)?|dump(?:ing|ed)?|crash(?:ing|ed)?|plung(?:e|ing)?|underperform(?:ing|ers)?|strugg(?:le|ling)|hurting|crushed|hammered|smashed|slaughtered|getting killed|selling off|sell-?off)\b/gi;
// "What's worth watching?" — a request for the day's notable names.
const LOOSE_NOTABLE =
  /\b(keep(?:ing)? (?:an? )?eye|eyes? (?:out|on|peeled)|watch(?:ing)? (?:out|for)|worth watching|on (?:my|your|the) radar|notable|interesting|standouts?|anything (?:worth|good|interesting|happening|moving)|any (?:ideas?|plays?|names?|stocks?|opportunit)|opportunit(?:y|ies)|should i (?:watch|look at|keep)|what should i|look out for)\b/gi;
const LOOSE_STATUS =
  /\b(portfolio|holdings?|positions?|my book|watchlist|overall|everything|how(?:'?s| is| are| am| do)|doing|standing|holding up|looking|shaping up|my (?:stocks?|names?|stuff|account|money))\b/gi;

function hits(re: RegExp, s: string): number {
  return (s.match(re) || []).length;
}

export function looseIntent(text: string): { metric?: Metric; universe?: Universe } | null {
  const t = text.toLowerCase();
  const up = hits(LOOSE_UP, t);
  const down = hits(LOOSE_DOWN, t);
  const notable = hits(LOOSE_NOTABLE, t);
  const status = hits(LOOSE_STATUS, t);

  const universe: Universe | undefined = MINE.test(text)
    ? "watchlist"
    : NASDAQ.test(text)
      ? "nasdaq"
      : undefined;

  // Pick the strongest signal. Notable/"worth watching" reads as the day's
  // leaders. A status/portfolio question with no direction is a health read.
  if (down > up && down > 0) return { metric: "losers", universe };
  if (up > 0) return { metric: "gainers", universe };
  if (notable > 0) return { metric: "gainers", universe };
  if (status > 0) return { metric: "status", universe: universe ?? "watchlist" };
  return null;
}
