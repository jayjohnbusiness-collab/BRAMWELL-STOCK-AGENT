import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getTier, setTier, TIER_META } from "./tier";

class MemStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemStore() as unknown as Storage;

describe("tier", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    delete (globalThis as unknown as { location?: unknown }).location;
  });

  it("defaults to free with nothing stored", () => {
    expect(getTier()).toBe("free");
  });

  it("round-trips a stored tier", () => {
    setTier("concierge");
    expect(getTier()).toBe("concierge");
    setTier("office");
    expect(getTier()).toBe("office");
  });

  it("ignores an unknown stored value and falls back to free", () => {
    localStorage.setItem("bramwell.tier.v1", "platinum");
    expect(getTier()).toBe("free");
  });

  it("lets a ?tier= query override the stored value", () => {
    setTier("free");
    (globalThis as unknown as { location: { search: string } }).location = { search: "?tier=office" };
    expect(getTier()).toBe("office");
  });

  it("ignores an unknown ?tier= value", () => {
    setTier("concierge");
    (globalThis as unknown as { location: { search: string } }).location = { search: "?tier=gold" };
    expect(getTier()).toBe("concierge");
  });

  it("gives the dev account the Private Office tier", () => {
    localStorage.setItem("bramwell.dev.v1", "1");
    expect(getTier()).toBe("office");
  });

  it("lets a ?tier= preview override the dev account", () => {
    localStorage.setItem("bramwell.dev.v1", "1");
    (globalThis as unknown as { location: { search: string } }).location = { search: "?tier=free" };
    expect(getTier()).toBe("free");
  });

  it("ranks the dev account above a stored tier", () => {
    localStorage.setItem("bramwell.dev.v1", "1");
    setTier("concierge");
    expect(getTier()).toBe("office");
  });

  it("has a stamped label for every tier", () => {
    expect(TIER_META.free.label).toBe("Member");
    expect(TIER_META.concierge.label).toBe("Concierge");
    expect(TIER_META.office.label).toBe("Private Office");
  });
});
