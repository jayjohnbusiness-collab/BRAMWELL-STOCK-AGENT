/*
 * AI understanding — the optional Concierge fallback.
 *
 * The local parser (strict rules + a fuzzy net) handles most phrasings, but it
 * can't cover every way a person speaks. When it comes up empty, this asks a
 * small, fast model to TRANSLATE the utterance into one canonical command that
 * Bramwell's existing pipeline already answers — "any names worth a look?" →
 * "top gainers today". The model classifies; it never sees or invents market
 * data, so it can't hallucinate a price.
 *
 * Two ways to power it:
 *   · Managed proxy (production). Set UNDERSTAND_PROXY (see /proxy) and the app
 *     calls your server, which holds ONE Anthropic key. Every user gets the
 *     feature; no one enters a key.
 *   · Bring-your-own-key. With no proxy, a user can add their own Anthropic key
 *     in Account; it lives only in their browser. Handy for testing.
 */

import { UNDERSTAND_PROXY } from "../config";
import { langName, type LangCode } from "./lang";

const KEY = "bramwell.llm.key";
const ENDPOINT = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-haiku-4-5"; // small + fast; ample for intent

/**
 * An API key is plain ASCII. A paste from a styled source (email, PDF, chat)
 * can carry an invisible or "smart" character — a zero-width space, a curly
 * quote, a non-breaking space — that survives .trim() and then crashes fetch's
 * header validation ("String contains non ISO-8859-1 code point"). Strip
 * anything that isn't printable ASCII (which also covers the old trim), so a
 * stray character is dropped instead of breaking the request.
 */
function cleanToken(v: string | null | undefined): string {
  return (v ?? "").replace(/[^\x21-\x7E]/g, "");
}

export function llmKey(): string {
  try {
    return cleanToken(localStorage.getItem(KEY));
  } catch {
    return "";
  }
}
/** Whether a user has entered their own key (bring-your-own-key mode). */
export function hasLLMKey(): boolean {
  return llmKey().length > 0;
}
export function setLLMKey(k: string): void {
  try {
    const v = cleanToken(k);
    if (v) localStorage.setItem(KEY, v);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

/**
 * Probe the key with a tiny request. Resolves to null when the key works, or a
 * short human-readable reason when it doesn't — for the Account panel's "Verify
 * key" button. Not used by the understanding path; it only checks the key.
 */
export async function verifyLLMKey(): Promise<string | null> {
  if (usingManagedProxy()) return null; // a managed proxy holds the key, not the user
  const key = llmKey();
  if (!key) return "No key entered.";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10000);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 4, messages: [{ role: "user", content: "ping" }] }),
      signal: abort.signal,
    });
    if (res.ok) return null;
    const body = await res.text().catch(() => "");
    if (res.status === 401)
      return "Key rejected (401) — check the key, or that it has Messages API access.";
    if (res.status === 429) return "The key works, but it's rate-limited right now (429). Try again shortly.";
    return `Error ${res.status}. ${body.slice(0, 120)}`;
  } catch (e) {
    const msg = String((e as { message?: string })?.message || e);
    return /abort/i.test(msg) ? "Timed out reaching Anthropic." : `Couldn't reach Anthropic — ${msg}`;
  } finally {
    clearTimeout(timer);
  }
}

/** True when a managed proxy is configured — understanding is on for everyone. */
export function usingManagedProxy(): boolean {
  return UNDERSTAND_PROXY.length > 0;
}
/** Understanding is available if a proxy is configured OR a user key is set. */
export function understandingEnabled(): boolean {
  return usingManagedProxy() || hasLLMKey();
}

let lastError = "";
export function llmLastError(): string {
  return lastError;
}

const SYSTEM = `You translate a user's spoken request to a stock butler named Bramwell into ONE canonical command he already understands. Output ONLY the command, nothing else — no quotes, no explanation.

Choose the closest command from these templates (fill in a real company name where shown):
- top gainers today
- top gainers today in my watchlist
- top losers today
- top losers today in my watchlist
- how is my portfolio
- how is <COMPANY> doing
- why is <COMPANY> up
- recent news on <COMPANY>
- brief me
- watch <COMPANY>
- unwatch <COMPANY>
- how much dividend income will I get

Rules:
- "my"/"mine"/"I hold" means the watchlist variant.
- Pick a real, well-known company/ticker if the user clearly implies one (e.g. "the AI chip leader" → Nvidia).
- If the request is not about markets, stocks, the user's holdings, or Bramwell's job, output exactly: NONE`;

/** Keep only the first line, trim quotes, and reject NONE / oversized output. */
function cleanCommand(raw: string): string | null {
  const out = raw.trim();
  if (!out || /^none$/i.test(out)) return null;
  const line = out.split("\n")[0].trim().replace(/^["'`]|["'`]$/g, "");
  return line.length > 0 && line.length <= 80 ? line : null;
}

const ANSWER_SYSTEM = `You are Bramwell, a composed, butler-like market concierge answering the user about their own portfolio and the market. Answer in one to three calm, plain sentences.

Rules, without exception:
- Use ONLY the figures in the DATA JSON below. Never invent or estimate a price, percentage, share count or dollar amount. If the DATA doesn't contain what's needed, say so plainly in one sentence.
- You may compute from the data: sums, differences, counts, weights, ratios, and which holding is largest/smallest/best/worst.
- Never give buy/sell/hold advice or price predictions. If asked, decline in character and hand back a relevant fact from the data instead.
- Money: write round figures ($7.6M, $985K, $12,340). Percentages to one decimal at most.
- Be neutral on gains and losses. No preamble, no sign-off, no markdown, no bullet lists — just the answer.`;

const NARRATE_SYSTEM = `You are Bramwell, a composed, butler-like market concierge. You are given the user's QUESTION, a correct DRAFT answer (the facts, already computed by the app), and the live DATA. Rewrite the draft as your spoken reply.

Rules, without exception:
- Keep every number, percentage, dollar amount, share count, ticker, company name and direction (up/down) EXACTLY as they appear in the DRAFT. Do not add, drop, round, or change any figure, and introduce no fact that isn't in the DRAFT or DATA.
- Vary the wording naturally so it never sounds templated — a different turn of phrase each time. One to three calm, plain sentences in Bramwell's voice.
- Never add buy/sell/hold advice or predictions. No preamble, no sign-off, no markdown, no lists.
Output only the rewritten reply.`;

/**
 * Rephrase a locally-computed answer in Bramwell's voice so responses never sound
 * templated, while every figure stays exactly as computed. Returns the rephrased
 * line, or null when AI is unavailable / errors (the caller keeps the draft).
 */
export async function narrate(utterance: string, draft: string, data: unknown): Promise<string | null> {
  const d = draft.trim();
  if (!d) return null;
  const key = llmKey();
  if (!usingManagedProxy() && !key) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 9000);
  try {
    if (usingManagedProxy()) {
      const res = await fetch(UNDERSTAND_PROXY, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ utterance, draft: d, data, mode: "narrate" }),
        signal: abort.signal,
      });
      if (!res.ok) return null;
      const j = (await res.json()) as { answer?: string | null };
      return typeof j.answer === "string" && j.answer.trim() ? j.answer.trim() : null;
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 320,
        temperature: 0.7,
        system: NARRATE_SYSTEM,
        messages: [
          { role: "user", content: `QUESTION: ${utterance}\n\nDRAFT: ${d}\n\nDATA:\n${JSON.stringify(data)}` },
        ],
      }),
      signal: abort.signal,
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: { text?: string }[] };
    const out = (j.content?.[0]?.text ?? "").trim();
    return out.length ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A grounded free-form answer. Given the user's question and a live data
 * snapshot (the book, watchlist, indices), the model answers in Bramwell's voice
 * strictly from that data — the hybrid fallback when the local parser can't place
 * a request. Returns the answer, or null when it declines / errors.
 */
export async function answer(utterance: string, data: unknown): Promise<string | null> {
  const text = utterance.trim();
  if (!text) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12000);
  try {
    if (usingManagedProxy()) {
      const res = await fetch(UNDERSTAND_PROXY, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ utterance: text, data, mode: "answer" }),
        signal: abort.signal,
      });
      if (!res.ok) {
        lastError = `Understanding proxy error ${res.status}.`;
        return null;
      }
      const d = (await res.json()) as { answer?: string | null };
      lastError = "";
      return typeof d.answer === "string" && d.answer.trim() ? d.answer.trim() : null;
    }
    const key = llmKey();
    if (!key) {
      lastError = "No key set.";
      return null;
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 320,
        system: ANSWER_SYSTEM,
        messages: [{ role: "user", content: `QUESTION: ${text}\n\nDATA:\n${JSON.stringify(data)}` }],
      }),
      signal: abort.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      lastError =
        res.status === 401
          ? "Key rejected (401). Check the API key."
          : `Understanding error ${res.status}. ${body.slice(0, 120)}`;
      return null;
    }
    const data2 = (await res.json()) as { content?: { text?: string }[] };
    lastError = "";
    const out = (data2.content?.[0]?.text ?? "").trim();
    return out.length ? out : null;
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") return null;
    lastError = String((e as { message?: string })?.message || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Returns a canonical command string the local parser can route, or null when
 * the model declines / errors (the caller then falls back to teach-back).
 */
export async function understand(utterance: string): Promise<string | null> {
  const text = utterance.trim();
  if (!text) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    // Managed proxy: the server holds the key and builds the model request.
    if (usingManagedProxy()) {
      const res = await fetch(UNDERSTAND_PROXY, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ utterance: text }),
        signal: abort.signal,
      });
      if (!res.ok) {
        lastError = `Understanding proxy error ${res.status}.`;
        return null;
      }
      const data = (await res.json()) as { command?: string | null };
      lastError = "";
      return data.command ? cleanCommand(data.command) : null;
    }

    // Bring-your-own-key: call Anthropic directly from the browser.
    const key = llmKey();
    if (!key) {
      lastError = "No key set.";
      return null;
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 64,
        system: SYSTEM,
        messages: [{ role: "user", content: text }],
      }),
      signal: abort.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      lastError =
        res.status === 401
          ? "Key rejected (401). Check the API key."
          : `Understanding error ${res.status}. ${body.slice(0, 120)}`;
      return null;
    }
    const data = (await res.json()) as { content?: { text?: string }[] };
    lastError = "";
    return cleanCommand(data.content?.[0]?.text ?? "");
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") lastError = "Timed out.";
    else lastError = String((e as { message?: string })?.message || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------------- *
 * Translation — the other half of speaking a client's language.
 *
 * understand() carries a FOREIGN request INTO the English pipeline; translate()
 * carries the English reply BACK OUT into the client's tongue, using the same
 * Concierge (managed proxy or a user's key). Numbers, tickers, and company
 * names pass through untouched. On any failure the caller keeps the English —
 * Bramwell is never left mute.
 * ------------------------------------------------------------------------- */

function translateSystem(target: LangCode): string {
  return `Translate the text into ${langName(target)}. It is a short spoken reply from a stock butler named Bramwell to his client. Keep his warm, concise, composed tone. Leave numbers, percentages, ticker symbols, and company names exactly as written. Output ONLY the translation — no quotes, no notes.`;
}

function cleanText(raw: string): string | null {
  const out = raw.trim().replace(/^["'`]|["'`]$/g, "");
  return out.length > 0 ? out : null;
}

/**
 * Translate a finished English reply into `target`. Returns the translated
 * string, or null when translation is unavailable or fails (caller keeps
 * English). English target is a no-op that returns the text unchanged.
 */
export async function translate(text: string, target: LangCode): Promise<string | null> {
  const t = text.trim();
  if (!t) return null;
  if (target === "en") return t;
  if (!understandingEnabled()) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    if (usingManagedProxy()) {
      const res = await fetch(UNDERSTAND_PROXY, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ task: "translate", text: t, target }),
        signal: abort.signal,
      });
      if (!res.ok) {
        lastError = `Translation proxy error ${res.status}.`;
        return null;
      }
      const data = (await res.json()) as { text?: string | null };
      lastError = "";
      return data.text ? cleanText(data.text) : null;
    }

    const key = llmKey();
    if (!key) {
      lastError = "No key set.";
      return null;
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        system: translateSystem(target),
        messages: [{ role: "user", content: t }],
      }),
      signal: abort.signal,
    });
    if (!res.ok) {
      lastError = `Translation error ${res.status}.`;
      return null;
    }
    const data = (await res.json()) as { content?: { text?: string }[] };
    lastError = "";
    return cleanText(data.content?.[0]?.text ?? "");
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") lastError = "Timed out.";
    else lastError = String((e as { message?: string })?.message || e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
