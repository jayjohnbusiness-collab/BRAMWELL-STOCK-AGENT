import { beforeEach, describe, expect, it } from "vitest";
import { getMember } from "./member";

class MemStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemStore() as unknown as Storage;

describe("member", () => {
  beforeEach(() => localStorage.clear());

  it("mints a card-style reference with a four-digit year and number", () => {
    const m = getMember();
    expect(m.ref).toMatch(/^\d{4}·\d{4}$/);
    expect(m.since).toBe(new Date().getFullYear());
  });

  it("is stable across calls (persists the same reference)", () => {
    const a = getMember();
    const b = getMember();
    expect(b).toEqual(a);
  });

  it("carries no personal data — only digits and a separator", () => {
    const m = getMember();
    expect(m.ref.replace(/[\d·]/g, "")).toBe("");
  });

  it("re-mints when the stored value is malformed", () => {
    localStorage.setItem("bramwell.member.v1", "{not json");
    const m = getMember();
    expect(m.ref).toMatch(/^\d{4}·\d{4}$/);
  });
});
