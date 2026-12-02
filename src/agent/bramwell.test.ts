import { describe, it, expect } from "vitest";
import { Bramwell } from "./bramwell";
import { Market } from "./market";
import { FIXTURE } from "../test/fixture";

/*
 * Behavior tests for the butler brain (conversation spec §3–§11). These lock
 * in the voice: an LLM swap behind nlu.ts must keep every one of these green.
 */
function mk() {
  return new Bramwell(new Market(FIXTURE));
}

describe("summaries, not leaderboards (§3)", () => {
  it("names the shape, gives three, and offers the connective tissue", () => {
    const r = mk().respond("Hey Bramwell, what's moving on the Nasdaq today?");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).toContain("carrying it");
    // Top three are all semiconductors → one sector story.
    expect(r.spoken).toMatch(/sector story/i);
    // A summary, not a recital: the fourth name is never read aloud.
    expect(r.spoken).not.toContain("Biocorp");
    expect(r.screen?.kind).toBe("table");
  });

  it("caps the spoken list at three items", () => {
    const r = mk().respond("What's moving today?");
    const named = ["Sunrise Micro", "Moon Systems", "Star Logic", "Biocorp"].filter((n) =>
      r.spoken.includes(n),
    );
    expect(named.length).toBeLessThanOrEqual(3);
  });
});

describe("subject memory across follow-ups (§6)", () => {
  it("holds the universe, then the metric, then narrows to the watchlist", () => {
    const b = mk();
    b.respond("What's moving on the Nasdaq today?");

    const losers = b.respond("What about the losers?");
    expect(losers.spoken).toContain("Autohaus");
    expect(losers.spoken.toLowerCase()).toContain("down");

    const mine = b.respond("Just the ones I hold.");
    expect(mine.spoken).toContain("Autohaus");
    expect(mine.spoken).toContain("Wheelworks");
    // The watchlist losers only — the Delta names are not held.
    expect(mine.spoken).not.toContain("Delta");
  });
});

describe("ticker recognition (§5)", () => {
  it("resolves out loud: says the company, not the symbol", () => {
    const r = mk().respond("How's SUN?");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).toContain("up eight percent");
    expect(r.screen?.kind).toBe("quote");
  });

  it("proposes an either/or on genuine ambiguity, then resolves it", () => {
    const b = mk();
    const ask = b.respond("How's Delta?");
    expect(ask.awaitingChoice).toBe(true);
    expect(ask.spoken).toContain("Delta Air Lines");
    expect(ask.spoken).toContain("Delta Apparel");

    const pick = b.respond("The airline.");
    expect(pick.spoken).toContain("Delta Air Lines");
    expect(pick.spoken.toLowerCase()).toContain("down");
  });
});

describe("day-shift follow-up (§6)", () => {
  it("re-prices the held name for the prior session", () => {
    const b = mk();
    b.respond("How's SUN?");
    const y = b.respond("And yesterday?");
    expect(y.spoken).toContain("Sunrise Micro");
    expect(y.spoken).toContain("yesterday");
    expect(y.spoken).toContain("one percent");
  });

  it("a named instrument with a day word quotes the name, not the held list", () => {
    const b = mk();
    // A prior movers question leaves a list subject (metric = gainers).
    b.respond("What's moving on the Nasdaq today?");
    // Naming an instrument must win over that subject, despite the "today".
    const r = b.respond("How's Sunrise Micro's performance today?");
    expect(r.screen?.kind).toBe("quote");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).not.toMatch(/carrying it/i); // not a movers list
  });
});

describe("conversational depth (category 3)", () => {
  it("catches me up: breadth plus the standout mover each way, with cause", () => {
    const r = mk().respond("catch me up");
    expect(r.spoken.toLowerCase()).toContain("names you follow");
    // SUN is held and up 8% with a Reuters cause; AUTO is held and down 4%.
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).toContain("Autohaus");
    expect(r.screen?.kind).toBe("table");
  });

  it("compares two names side by side, naming the stronger", () => {
    const r = mk().respond("Sunrise Micro vs Autohaus");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).toContain("Autohaus");
    expect(r.spoken).toMatch(/better of it/i);
    // SUN (+8%) beats AUTO (−4%).
    expect(r.spoken).toMatch(/Sunrise Micro has the better of it/i);
    expect(r.screen?.kind).toBe("table");
  });

  it("answers a bare 'why?' against the held subject", () => {
    const b = mk();
    b.respond("How's SUN?"); // subject becomes SUN
    const why = b.respond("why?");
    expect(why.spoken).toContain("Sunrise Micro");
    expect(why.spoken.toLowerCase()).toContain("supply agreement"); // its cause
  });

  it("answers 'why is X down?' by naming that instrument's cause", () => {
    const r = mk().respond("why is Autohaus down?");
    expect(r.spoken).toContain("Autohaus");
    expect(r.spoken.toLowerCase()).toContain("delivery"); // autos cause
  });

  it("a named 'why' resolves the name even vowel-dropped, never a leaderboard", () => {
    const b = mk();
    b.respond("What's moving on the Nasdaq today?"); // leaves a list subject
    const r = b.respond("bcrp why?"); // Biocorp, vowels dropped
    expect(r.spoken).toContain("Biocorp");
    expect(r.spoken).not.toMatch(/carrying it/i); // not the movers list
  });

  it("a named 'why' that can't resolve is answered honestly, not with a list", () => {
    const b = mk();
    b.respond("What's moving on the Nasdaq today?");
    const r = b.respond("why is Xyzzy down?");
    expect(r.spoken).not.toMatch(/carrying it/i);
    expect(r.spoken.toLowerCase()).toMatch(/don't have anything|outside what/);
  });

  it("'how about now?' re-quotes the held single-name subject", () => {
    const b = mk();
    b.respond("How's SUN?");
    const r = b.respond("how about now?");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.screen?.kind).toBe("quote");
  });

  it("'how about now?' re-runs a held list subject", () => {
    const b = mk();
    b.respond("What's moving on the Nasdaq today?");
    const r = b.respond("how about now?");
    expect(r.screen?.kind).toBe("table");
    expect(r.spoken).toContain("Sunrise Micro"); // the leader again
  });
});

describe("uncertainty is stated, never invented (§7)", () => {
  it("admits it has no cause for a notable move", () => {
    const r = mk().respond("How's Biocorp?");
    expect(r.spoken).toMatch(/don't have a reason/i);
  });
});

describe("requests for advice are declined in character (§8)", () => {
  it("declines, then hands back the facts, with no recommendation", () => {
    const r = mk().respond("Should I buy Autohaus?");
    expect(r.spoken).toMatch(/not mine to say/i);
    expect(r.spoken).toContain("Autohaus");
    expect(r.spoken).not.toMatch(/\byou should\b/i);
    expect(r.spoken).not.toMatch(/recommend/i);
  });
});

describe("failure and scope states (§10)", () => {
  it("declines out-of-scope briefly, without a capability list", () => {
    const r = mk().respond("What's the weather?");
    expect(r.spoken).toMatch(/outside what I follow/i);
  });

  it("repeats what it heard rather than asking to repeat", () => {
    const r = mk().respond("How's Meridian?");
    expect(r.spoken).toContain('I heard "Meridian"');
  });

  it("echoes a lowercase voice mishear that's close to a name", () => {
    // No capital to key off — the resolver's near-miss drives the echo.
    const r = mk().respond("how's biocrop");
    expect(r.spoken).toContain('I heard "Biocrop"');
  });
});

describe("the wake word is acknowledged silently (§2)", () => {
  it("says nothing to a bare wake word", () => {
    const r = mk().respond("Bramwell");
    expect(r.spoken).toBe("");
  });
});

describe("largest holding — by value, not by the day's move", () => {
  it("names the biggest position by value (not the biggest gainer)", () => {
    const market = new Market(FIXTURE);
    market.setPositionsProvider(() => [
      { symbol: "SUN", shares: 50 }, // $5,000 — the day's top gainer
      { symbol: "WHEEL", shares: 1000 }, // $20,000 — the largest holding
      { symbol: "MOON", shares: 100 }, // $5,000
    ]);
    const r = new Bramwell(market).respond("what's my top holding?");
    expect(r.spoken).toContain("Wheelworks");
    expect(r.spoken).not.toMatch(/^Sunrise/);
    expect(r.spoken).toMatch(/largest holding/i);
    expect(r.spoken).toContain("67 percent");
    expect(r.screen?.kind).toBe("table");
  });

  it("asks for positions when none are recorded", () => {
    const r = mk().respond("what is my biggest position?");
    expect(r.spoken).toMatch(/position sizes|add your holdings/i);
  });
});

describe("diversification read (concentration, not a ticker)", () => {
  it("describes the book's concentration from position weights", () => {
    const market = new Market(FIXTURE);
    market.setPositionsProvider(() => [
      { symbol: "SUN", shares: 55 }, // 55%
      { symbol: "MOON", shares: 70 }, // 35%
      { symbol: "STAR", shares: 13 }, // ~10%
    ]);
    const r = new Bramwell(market).respond("rate my diversification");
    expect(r.spoken).toMatch(/concentrated/i);
    expect(r.spoken).toContain("55 percent");
    expect(r.spoken).not.toMatch(/I heard/); // never treated as a ticker
    expect(r.screen?.kind).toBe("table");
  });

  it("asks for positions when none are recorded", () => {
    const r = mk().respond("how diversified am I?");
    expect(r.spoken).toMatch(/positions|add your holdings/i);
  });
});

describe("sector exposure and single positions", () => {
  function held() {
    const m = new Market(FIXTURE);
    m.setPositionsProvider(() => [
      { symbol: "SUN", shares: 55, cost: 60 }, // semiconductors
      { symbol: "AUTO", shares: 50, cost: 30 }, // autos
      { symbol: "BIO", shares: 40, cost: 20 }, // biotech
      { symbol: "DAL", shares: 30, cost: 50 }, // airlines
    ]);
    return new Bramwell(m);
  }

  it("names every sector, not just the top few", () => {
    const r = held().respond("what's my sector exposure?");
    for (const s of ["semiconductors", "autos", "biotech", "airlines"]) {
      expect(r.spoken).toMatch(new RegExp(s, "i"));
    }
    expect(r.spoken).toMatch(/percent/);
  });

  it("reports a single position's value and gain against cost", () => {
    const r = held().respond("how much am I up on SUN?");
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).toMatch(/55 shares/);
    expect(r.spoken).toMatch(/up 67 percent/);
    expect(r.spoken).not.toMatch(/not mine to say/); // not treated as advice
  });

  it("says plainly when the user holds none of a real name", () => {
    const r = held().respond("how much am I up on MOON?");
    expect(r.spoken).toMatch(/not holding Moon Systems/i);
  });
});

describe("best/worst performer names one owned position", () => {
  function held() {
    const m = new Market(FIXTURE);
    m.setPositionsProvider(() => [
      { symbol: "SUN", shares: 50 }, // +8% today
      { symbol: "AUTO", shares: 50 }, // -4% today
    ]);
    return new Bramwell(m);
  }
  it("names the single best performer from holdings, with its cause", () => {
    const r = held().respond("what is my best performing holding?");
    expect(r.spoken).toMatch(/best performer/i);
    expect(r.spoken).toContain("Sunrise Micro");
    expect(r.spoken).not.toContain("Autohaus"); // one name, not a list
  });
  it("names the weakest for a worst query", () => {
    const r = held().respond("my worst performing position");
    expect(r.spoken).toMatch(/weakest performer/i);
    expect(r.spoken).toContain("Autohaus");
  });
});

describe("market snapshot (grounding for the AI fallback)", () => {
  it("summarizes holdings, watchlist and indices with real figures only", () => {
    const m = new Market(FIXTURE);
    m.setPositionsProvider(() => [{ symbol: "SUN", shares: 50, cost: 60 }]);
    const s = m.snapshot();
    expect(s.totalValue).toBeGreaterThan(0);
    expect(s.holdings[0]).toMatchObject({ symbol: "SUN", name: "Sunrise Micro" });
    expect(typeof s.holdings[0].value).toBe("number");
    expect(Array.isArray(s.watchlist)).toBe(true);
    expect(Array.isArray(s.indices)).toBe(true);
  });
});
