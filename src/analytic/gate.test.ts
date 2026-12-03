import { beforeEach, describe, expect, it } from "vitest";
import { conciergeEnabled } from "./gate";

class MemStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemStore() as unknown as Storage;

describe("conciergeEnabled", () => {
  beforeEach(() => localStorage.clear());

  it("is on by default (owner preview)", () => {
    expect(conciergeEnabled()).toBe(true);
  });

  it("is off when explicitly disabled", () => {
    localStorage.setItem("bramwell.concierge.v1", "0");
    expect(conciergeEnabled()).toBe(false);
  });

  it("stays on for the dev account even when the flag is off", () => {
    localStorage.setItem("bramwell.concierge.v1", "0");
    localStorage.setItem("bramwell.dev.v1", "1");
    expect(conciergeEnabled()).toBe(true);
  });
});
