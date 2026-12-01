import { useEffect, useState } from "react";

/**
 * True while the viewport is at or below `px` wide, kept live as the window
 * resizes or rotates. SSR-safe (returns false when there's no `matchMedia`).
 *
 * The app's chrome is otherwise CSS-breakpoint driven; The Study needs this in
 * JS because it renders a different tree on the phone (the A-hybrid) rather
 * than reflowing the desktop cockpit with CSS.
 */
export function useIsNarrow(px = 860): boolean {
  const query = `(max-width: ${px}px)`;
  const [narrow, setNarrow] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return narrow;
}
