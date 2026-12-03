import { describe, it, expect } from "vitest";
import {
  isPortfolioValueQuery,
  looseIntent,
  parse,
  parseNews,
  parsePosition,
  parseTrigger,
  watchTarget,
} from "./nlu";

/*
 * The command layer: conversational "add / watch" phrasings must classify as a
 * watch intent, and the name has to survive the scaffolding around it. This is
 * the bug behind "I heard CAN." — the whole sentence reached the resolver.
 */
describe("parse — watch intent", () => {
  const adds = [
    "add Shell to my stock",
    "can you add Shell to my stock",
    "ADD SHELL STOCK TO MY LIST",
    "watch Tesla",
    "please follow Palantir",
    "keep an eye on Nvidia",
  ];
  for (const u of adds) {
    it(`classifies "${u}" as watch`, () => {
      expect(parse(u).kind).toBe("watch");
    });
  }

  it("classifies removal as unwatch, not watch", () => {
    expect(parse("stop watching Apple").kind).toBe("unwatch");
    expect(parse("remove Tesla from my list").kind).toBe("unwatch");
  });

  it("classifies briefing, compare, and why", () => {
    expect(parse("catch me up").kind).toBe("brief");
    expect(parse("NVDA vs AMD").kind).toBe("compare");
    expect(parse("why?").kind).toBe("why");
  });

  it("reads 'now' as today, so 'how about now?' is a follow-up", () => {
    expect(parse("how about now?").day).toBe("today");
  });
});

describe("parse — my top/highest performers reads the watchlist", () => {
  it("classifies 'my highest performing stocks' as watchlist gainers", () => {
    const i = parse("tell me my highest performing stocks of the day");
    expect(i.kind).toBe("query");
    expect(i.metric).toBe("gainers");
    expect(i.universe).toBe("watchlist");
  });

  it("handles 'my best performers today' and 'my top movers'", () => {
    expect(parse("what are my best performers today")).toMatchObject({ metric: "gainers", universe: "watchlist" });
    expect(parse("show my strongest names")).toMatchObject({ metric: "gainers", universe: "watchlist" });
  });

  it("still reads whole-market gainers when not possessive", () => {
    const i = parse("who are today's top performers");
    expect(i.metric).toBe("gainers");
    expect(i.universe).toBeUndefined();
  });
});

// Regression: varied holdings questions used to all collapse to a "status" read,
// so different requests repeated the same answer. Direction / superlative words
// within a scoped question now pick the right side.
describe("parse — varied holdings phrasings pick the right side", () => {
  const gainers = [
    "What are my best holdings?",
    "Which of my holdings are up?",
    "which of my stocks are green",
  ];
  for (const u of gainers) {
    it(`"${u}" → watchlist gainers`, () => {
      expect(parse(u)).toMatchObject({ metric: "gainers", universe: "watchlist" });
    });
  }

  const losers = ["Which of my stocks are down?", "what's red in my book", "my worst positions"];
  for (const u of losers) {
    it(`"${u}" → watchlist losers`, () => {
      expect(parse(u)).toMatchObject({ metric: "losers", universe: "watchlist" });
    });
  }

  it("a plain health question stays a status read", () => {
    expect(parse("how are my holdings?")).toMatchObject({ metric: "status", universe: "watchlist" });
    expect(parse("how is my portfolio doing?")).toMatchObject({ metric: "status", universe: "watchlist" });
  });

  it("a bare quote question is not swept into a list", () => {
    expect(parse("is NVDA up 5%?").metric).toBeUndefined();
  });
});

// "Top holding" means the biggest position by value — not the biggest % gainer.
describe("parse — largest holding by value", () => {
  const largest = [
    "What is my top holding?",
    "What is my top holding in my portfolio?",
    "what's my biggest position",
    "my largest stake",
    "my main holding",
    "my top positions",
  ];
  for (const u of largest) {
    it(`"${u}" → largest / watchlist`, () => {
      expect(parse(u)).toMatchObject({ metric: "largest", universe: "watchlist" });
    });
  }

  it("does not catch top/best performers (those stay gainers)", () => {
    expect(parse("my top performers").metric).toBe("gainers");
    expect(parse("my best performing stocks").metric).toBe("gainers");
  });
});

describe("looseIntent — forgiving fallback for unfamiliar phrasing", () => {
  it("routes 'any stocks I should be keeping my eyes out on?' to the day's leaders", () => {
    expect(looseIntent("any stocks I should be keeping my eyes out on?")).toMatchObject({ metric: "gainers" });
  });

  it("reads colloquial up/down phrasings", () => {
    expect(looseIntent("what's ripping today")).toMatchObject({ metric: "gainers" });
    expect(looseIntent("anything getting crushed")).toMatchObject({ metric: "losers" });
    expect(looseIntent("what's tanking")).toMatchObject({ metric: "losers" });
  });

  it("reads a health check on my book", () => {
    expect(looseIntent("how's my book holding up")).toMatchObject({ metric: "status", universe: "watchlist" });
  });

  it("returns null for a genuinely unknown, non-market question", () => {
    expect(looseIntent("what is the wash sale rule")).toBeNull();
    expect(looseIntent("what's the capital of France")).toBeNull();
  });
});

describe("watchTarget — name extraction", () => {
  const cases: Array<[string, string]> = [
    ["can you add Shell to my stock", "Shell"],
    ["ADD SHELL STOCK TO MY LIST", "SHELL"],
    ["add Shell stock", "Shell"],
    ["watch Tesla", "Tesla"],
    ["please follow Palantir", "Palantir"],
    ["remove Apple from my watchlist", "Apple"],
    ["keep an eye on Nvidia", "Nvidia"],
  ];
  for (const [input, want] of cases) {
    it(`"${input}" → "${want}"`, () => {
      expect(watchTarget(input)).toBe(want);
    });
  }

  it("returns empty when only filler survives", () => {
    expect(watchTarget("add it to my list")).toBe("");
    expect(watchTarget("add that")).toBe("");
  });
});

describe("parseTrigger — setting an alert", () => {
  it("parses a below-price alert", () => {
    const t = parseTrigger("alert me if NVDA drops below 200");
    expect(t).toEqual({ namePhrase: "NVDA", kind: "below", value: 200 });
  });

  it("parses an above-price alert", () => {
    const t = parseTrigger("tell me when Tesla is above 300");
    expect(t).toEqual({ namePhrase: "Tesla", kind: "above", value: 300 });
  });

  it("parses a percent-move alert", () => {
    const t = parseTrigger("notify me if Apple moves 5%");
    expect(t).toEqual({ namePhrase: "Apple", kind: "move", value: 5 });
  });

  it("treats hits/reaches as a direction-agnostic cross", () => {
    const t = parseTrigger("let me know when NVDA hits 250");
    expect(t?.kind).toBe("cross");
    expect(t?.value).toBe(250);
    expect(t?.namePhrase).toBe("NVDA");
  });

  it("does not fire on ordinary questions", () => {
    expect(parseTrigger("how's NVDA?")).toBeNull();
    expect(parseTrigger("what about the losers?")).toBeNull();
    expect(parseTrigger("is NVDA up 5%?")).toBeNull(); // a move needs an alert verb
  });
});

describe("parsePosition — recording a holding", () => {
  it("parses shares and cost", () => {
    expect(parsePosition("I own 100 shares of NVDA at 150")).toEqual({
      namePhrase: "NVDA",
      shares: 100,
      cost: 150,
    });
    expect(parsePosition("bought 10 AAPL @ 180")).toEqual({
      namePhrase: "AAPL",
      shares: 10,
      cost: 180,
    });
  });

  it("allows an omitted cost (basis filled later)", () => {
    expect(parsePosition("I hold 50 Tesla")).toEqual({
      namePhrase: "Tesla",
      shares: 50,
      cost: 0,
    });
  });

  it("ignores non-position sentences", () => {
    expect(parsePosition("how's NVDA?")).toBeNull();
    expect(parsePosition("I have a question about Tesla")).toBeNull(); // no share count
  });
});

describe("parseNews — asking for company news", () => {
  it("pulls the company from common phrasings", () => {
    expect(parseNews("what is the recent news on Palantir")?.namePhrase).toBe("Palantir");
    expect(parseNews("Hey Bramwell, any headlines for Tesla")?.namePhrase).toBe("Tesla");
    expect(parseNews("what's the latest on NVDA")?.namePhrase).toBe("NVDA");
    expect(parseNews("what's new with Apple")?.namePhrase).toBe("Apple");
  });

  it("ignores non-news questions and news with no company", () => {
    expect(parseNews("how's NVDA?")).toBeNull();
    expect(parseNews("what's the news today")).toBeNull();
  });
});

describe("isPortfolioValueQuery", () => {
  it("matches value/P&L questions", () => {
    expect(isPortfolioValueQuery("what's my portfolio worth?")).toBe(true);
    expect(isPortfolioValueQuery("how much is my book up?")).toBe(true);
  });

  it("treats the wellbeing form ('doing') as a value question", () => {
    expect(isPortfolioValueQuery("how's my portfolio doing?")).toBe(true);
    expect(isPortfolioValueQuery("how are my holdings doing today?")).toBe(true);
    expect(isPortfolioValueQuery("how's my book looking?")).toBe(true);
    expect(isPortfolioValueQuery("how are my positions faring?")).toBe(true);
  });

  it("treats a bare 'how's my portfolio' as a value question", () => {
    expect(isPortfolioValueQuery("how's my portfolio?")).toBe(true);
    expect(isPortfolioValueQuery("how are my holdings?")).toBe(true);
    expect(isPortfolioValueQuery("how's the book?")).toBe(true);
    expect(isPortfolioValueQuery("so how's my portfolio today?")).toBe(true);
  });

  it("does not hijack intents that carry a specific angle", () => {
    // Diversification keeps its own intent even when it mentions the book.
    expect(isPortfolioValueQuery("how concentrated is my portfolio?")).toBe(false);
    // Performer stays with the performer intent.
    expect(isPortfolioValueQuery("what's my best performing holding?")).toBe(false);
    expect(isPortfolioValueQuery("how are my holdings performing?")).toBe(false);
    // "holding up" is the largest holding's direction, not the book's value.
    expect(isPortfolioValueQuery("is my biggest holding up today?")).toBe(false);
    // A non-"how" subject question without a value word is still not value.
    expect(isPortfolioValueQuery("what's in my portfolio?")).toBe(false);
  });
});

describe("parse — diversification is its own intent, not a ticker", () => {
  const qs = [
    "rate my diversification",
    "how well is my book diversified?",
    "diversification rating?",
    "am I too concentrated?",
    "is my book balanced?",
  ];
  for (const q of qs) {
    it(`"${q}" → diversify`, () => {
      expect(parse(q).kind).toBe("diversify");
    });
  }
});

describe("parse — sector exposure and single-position questions", () => {
  const sector = ["what's my sector exposure?", "sector breakdown", "how much is in tech?", "which sectors am I in?"];
  for (const q of sector) {
    it(`"${q}" → sector`, () => expect(parse(q).kind).toBe("sector"));
  }
  const position = [
    "how much am I up on NVDA?",
    "what's my Apple worth?",
    "how many shares of Tesla do I have?",
    "my Lilly position",
    "my gain on Microsoft",
  ];
  for (const q of position) {
    it(`"${q}" → position`, () => expect(parse(q).kind).toBe("position"));
  }
  it("still declines genuine advice", () => {
    expect(parse("should I buy more Nvidia?").kind).toBe("advice");
  });
});

describe("parse — best/worst performing holding is a single-name performer", () => {
  it("routes singular 'performing holding' to performer, plural list stays gainers", () => {
    expect(parse("what is my best performing holding?").kind).toBe("performer");
    expect(parse("my worst performing position").kind).toBe("performer");
    expect(parse("which of my holdings is doing best?").kind).toBe("performer");
    // a plural performers list is still the watchlist gainers
    expect(parse("what are my best performers today?")).toMatchObject({ metric: "gainers" });
  });
});
