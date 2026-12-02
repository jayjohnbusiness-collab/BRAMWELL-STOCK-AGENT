import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasLLMKey, llmKey, setLLMKey, translate, verifyLLMKey, answer, narrate } from "./understand";

class MemStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemStore() as unknown as Storage;

describe("understand — key config", () => {
  beforeEach(() => localStorage.clear());

  it("is off with no key", () => {
    expect(hasLLMKey()).toBe(false);
    expect(llmKey()).toBe("");
  });

  it("stores and trims a key, turning understanding on", () => {
    setLLMKey("  sk-ant-abc123  ");
    expect(llmKey()).toBe("sk-ant-abc123");
    expect(hasLLMKey()).toBe(true);
  });

  it("clears the key when set empty", () => {
    setLLMKey("sk-ant-abc123");
    setLLMKey("  ");
    expect(hasLLMKey()).toBe(false);
  });

  it("strips stray non-ASCII characters a paste can smuggle in", () => {
    // zero-width space, non-breaking space, curly quote
    setLLMKey("​sk-ant-abc 123’");
    expect(llmKey()).toBe("sk-ant-abc123");
    expect(hasLLMKey()).toBe(true);
  });

  it("sanitizes an already-stored key on read", () => {
    localStorage.setItem("bramwell.llm.key", "sk-ant-live​_42");
    expect(llmKey()).toBe("sk-ant-live_42");
  });

  it("verifyLLMKey reports when no key is entered", async () => {
    expect(await verifyLLMKey()).toMatch(/no key/i);
  });
});

describe("translate — reply localization (BYO key path)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("returns English text unchanged for the English target", async () => {
    setLLMKey("sk-ant-x");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await translate("Your book is up 1.2% today.", "en")).toBe("Your book is up 1.2% today.");
    expect(fetchSpy).not.toHaveBeenCalled(); // English is a no-op, no model call
  });

  it("returns null (English stands) when understanding is off", async () => {
    // no key set → understandingEnabled() is false
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await translate("Your book is up.", "es")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("translates to the target language via the model, stripping quotes", async () => {
    setLLMKey("sk-ant-x");
    const fetchSpy = vi.fn(async (_url: string, opts: { body: string }) => {
      const body = JSON.parse(opts.body);
      expect(body.system).toContain("Spanish");
      expect(body.messages[0].content).toBe("Meridian leads, up 3.2%.");
      return new Response(JSON.stringify({ content: [{ text: '"Meridian encabeza, sube 3,2%."' }] }), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchSpy);
    expect(await translate("Meridian leads, up 3.2%.", "es")).toBe("Meridian encabeza, sube 3,2%.");
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("returns null on an upstream error so the English reply stands", async () => {
    setLLMKey("sk-ant-x");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    expect(await translate("Your book is up.", "fr")).toBeNull();
  });
});

describe("answer — grounded free-form reply (hybrid fallback)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("returns null with no key and never calls the network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await answer("how concentrated am I?", { totalValue: 100 })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends the question and data, and returns the model's grounded text", async () => {
    setLLMKey("sk-ant-x");
    const fetchSpy = vi.fn(async (_url: string, opts: { body: string }) => {
      const body = JSON.parse(opts.body);
      expect(body.system).toMatch(/ONLY the figures/i);
      expect(body.messages[0].content).toContain("QUESTION: how am I doing?");
      expect(body.messages[0].content).toContain("DATA:");
      return new Response(JSON.stringify({ content: [{ text: "Your book is $100K, up 2% today." }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchSpy);
    expect(await answer("how am I doing?", { totalValue: 100000 })).toBe("Your book is $100K, up 2% today.");
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("returns null on an upstream error so the local reply stands", async () => {
    setLLMKey("sk-ant-x");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 500 })));
    expect(await answer("what's my alpha?", {})).toBeNull();
  });
});

describe("narrate — rephrase an exact draft (figures pinned)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("returns null with no key and never calls the network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await narrate("how am I doing?", "Your book is $100K.", {})).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns null for an empty draft without calling the network", async () => {
    setLLMKey("sk-ant-x");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await narrate("hi", "   ", {})).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends the draft to pin figures and returns the model's rephrasing", async () => {
    setLLMKey("sk-ant-x");
    const fetchSpy = vi.fn(async (_url: string, opts: { body: string }) => {
      const body = JSON.parse(opts.body);
      expect(body.system).toMatch(/EXACTLY/);
      expect(body.temperature).toBeGreaterThan(0);
      expect(body.messages[0].content).toContain("DRAFT: Your book is $100K.");
      expect(body.messages[0].content).toContain("QUESTION: how am I doing?");
      return new Response(
        JSON.stringify({ content: [{ text: "You're sitting on $100K at the moment." }] }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchSpy);
    expect(await narrate("how am I doing?", "Your book is $100K.", { totalValue: 100000 })).toBe(
      "You're sitting on $100K at the moment.",
    );
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("returns null on an upstream error so the local draft stands", async () => {
    setLLMKey("sk-ant-x");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 500 })));
    expect(await narrate("q", "a solid draft", {})).toBeNull();
  });
});
