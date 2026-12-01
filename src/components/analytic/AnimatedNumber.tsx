import { useEffect, useRef, useState } from "react";

/*
 * Count-up / count-down animation for the Study's figure values.
 *
 * Figures reach us as already-formatted strings — "$48.0M", "0.82", "+12% bid",
 * "45/32k", "—". We animate every numeric run inside the string and leave the
 * characters around it (currency marks, signs, units, separators) untouched, so
 * the value rolls to its target while keeping its exact formatting.
 *
 * On first load each number counts from zero toward its value — positive values
 * climb, negative values descend. When a value later changes in place (a live
 * tick, or focusing another name) it tweens from the number already shown to the
 * new one, so it settles rather than snapping back to zero. "—" and other
 * number-free strings render as-is, and reduced-motion users skip straight to
 * the final value.
 */

const DURATION = 750; // ms
// A numeric run: optional leading minus, digits with optional thousands commas,
// optional decimal part. The sign "+" and units stay as surrounding literals.
const NUM_RE = /-?\d[\d,]*(?:\.\d+)?/g;

interface Tok {
  value: number;
  decimals: number;
  group: boolean; // had thousands separators in the source
}

function parseTokens(text: string): Tok[] {
  const matches = text.match(NUM_RE);
  if (!matches) return [];
  return matches.map((m) => {
    const dot = m.indexOf(".");
    return {
      value: parseFloat(m.replace(/,/g, "")),
      decimals: dot === -1 ? 0 : m.length - dot - 1,
      group: m.includes(","),
    };
  });
}

function fmt(n: number, t: Tok): string {
  const s = n.toFixed(t.decimals);
  if (!t.group) return s;
  const neg = s.startsWith("-");
  const body = neg ? s.slice(1) : s;
  const [int, frac] = body.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + grouped + (frac ? "." + frac : "");
}

/** Rebuild `text` with each numeric run replaced by `pick(i)`, formatted like it. */
function render(text: string, toks: Tok[], pick: (i: number) => number): string {
  let i = 0;
  return text.replace(NUM_RE, () => fmt(pick(i), toks[i++]));
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function prefersReduced(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

export function AnimatedNumber({ text }: { text: string }): JSX.Element {
  // Start at zero so the first paint never flashes the final value before the
  // count begins (reduced motion / number-free strings show the value at once).
  const [shown, setShown] = useState<string>(() => {
    const target = parseTokens(text);
    if (target.length === 0 || prefersReduced()) return text;
    return render(text, target, () => 0);
  });
  const fromRef = useRef<Tok[]>([]); // the numbers currently on screen
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const target = parseTokens(text);
    if (target.length === 0 || prefersReduced()) {
      setShown(text);
      fromRef.current = target;
      return;
    }
    // Climb from the values already shown when the shape matches (a live update
    // or focus change); otherwise count up from zero (a fresh load).
    const prev = fromRef.current;
    const from =
      prev.length === target.length ? prev.map((t) => t.value) : target.map(() => 0);

    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / DURATION);
      const e = easeOut(p);
      setShown(render(text, target, (i) => from[i] + (target[i].value - from[i]) * e));
      if (p < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [text]);

  return <>{shown}</>;
}
