import { useEffect, useRef } from "react";
import "../styles/voice.css";

/*
 * The voice orb — "Drift": Bramwell's presence as a smooth ombre sphere in the
 * Meridian palette. Soft bands of navy, steel-blue and periwinkle turn slowly
 * behind a glassy shell, blurred into a single gradient. It breathes and
 * brightens by state — a slow breath when idle, a steady pulse while listening,
 * a quicker churn while thinking, a lively swell while speaking — and the bands
 * quicken to match. Intensity is driven by state, never a second microphone
 * capture, so it can't fight speech recognition. Pure CSS (no canvas/WebGL);
 * reduced motion holds it still.
 */

type Phase = "speaking" | "working" | "listening" | "idle";

const BASE: Record<Phase, number> = { idle: 0.13, listening: 0.5, working: 0.4, speaking: 0.66 };

/** The live pulse shape for each phase — a signed value added to the baseline. */
function pulse(p: Phase, t: number): number {
  switch (p) {
    case "idle":
      return 0.05 * Math.sin(t * 0.95); // slow, faint breath
    case "listening":
      return 0.12 * Math.sin(t * 2.3); // steady, attentive
    case "working":
      return 0.1 * Math.sin(t * 3.7) + 0.06 * Math.sin(t * 6.3 + 1); // quicker, busy
    case "speaking":
      return 0.26 * (Math.abs(Math.sin(t * 7)) * (0.55 + 0.45 * Math.sin(t * 4 + 1)) - 0.5); // lively
  }
}

export function VoiceOrb({
  speaking,
  working,
  listening,
}: {
  speaking: boolean;
  working: boolean;
  listening: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const state = useRef({ speaking, working, listening });
  state.current = { speaking, working, listening };

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let raf = 0;
    let t0 = 0;
    let base = 0.3; // eased baseline energy; the pulse rides live on top

    const phaseOf = (): Phase => {
      const s = state.current;
      return s.speaking ? "speaking" : s.working ? "working" : s.listening ? "listening" : "idle";
    };

    const draw = (ts: number) => {
      if (!t0) t0 = ts;
      const t = (ts - t0) / 1000;
      const p = phaseOf();
      base += (BASE[p] - base) * 0.08;
      let e = reduced ? Math.max(base, 0.34) : base + pulse(p, t);
      e = Math.max(0, Math.min(1, e));
      root.style.setProperty("--e", e.toFixed(3));
      if (root.dataset.phase !== p) root.dataset.phase = p;
      if (!reduced) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    if (reduced) draw(0);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div ref={rootRef} className="voice-orb-canvas voice-orb" data-phase="idle" aria-hidden="true">
      <div className="vo-core">
        <span className="vo-bloom" />
        <div className="vo-sphere">
          <div className="vo-bands" />
          <div className="vo-shade" />
          <div className="vo-gloss" />
        </div>
      </div>
    </div>
  );
}
