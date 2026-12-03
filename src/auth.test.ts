import { beforeEach, describe, expect, it } from "vitest";
import { checkLogin, clearDev, DEV_USER, isDev, markDev } from "./auth";

class MemStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemStore() as unknown as Storage;

describe("checkLogin", () => {
  it("accepts the dev credentials", async () => {
    expect(await checkLogin("dev", "bramwell2026")).toBe(true);
  });

  it("is case-insensitive and trims the username", async () => {
    expect(await checkLogin("  DEV ", "bramwell2026")).toBe(true);
  });

  it("rejects a wrong password", async () => {
    expect(await checkLogin("dev", "wrong")).toBe(false);
    expect(await checkLogin("dev", "")).toBe(false);
  });

  it("rejects an unknown username", async () => {
    expect(await checkLogin("admin", "bramwell2026")).toBe(false);
  });

  it("exposes the dev username", () => {
    expect(DEV_USER).toBe("dev");
  });
});

describe("dev session flag", () => {
  beforeEach(() => localStorage.clear());

  it("is off until marked", () => {
    expect(isDev()).toBe(false);
  });

  it("turns on when marked and off when cleared", () => {
    markDev();
    expect(isDev()).toBe(true);
    clearDev();
    expect(isDev()).toBe(false);
  });
});
