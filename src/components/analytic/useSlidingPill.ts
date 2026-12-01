import { useLayoutEffect, useRef } from "react";

/*
 * Drives a single pill element to sit over the active button in a tab group,
 * measuring that button so the pill both moves and resizes to it (the labels
 * differ in width). A change of active index glides — CSS tweens the pill's
 * transform and width; the first placement and any reflow (font load, zoom) snap
 * into place without a slide. Shared by the desktop Reading Room tabs and the
 * mobile Study tabs so both behave identically.
 *
 * Returns refs to attach: segRef on the tab container (its <button>s are
 * measured in order), pillRef on the absolutely-positioned pill element.
 */
export function useSlidingPill(activeIndex: number) {
  const segRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const placedRef = useRef(false);
  const idxRef = useRef(activeIndex);
  idxRef.current = activeIndex;

  const place = (animate: boolean) => {
    const seg = segRef.current;
    const pill = pillRef.current;
    if (!seg || !pill) return;
    const btn = seg.querySelectorAll<HTMLButtonElement>("button")[idxRef.current];
    if (!btn) return;
    if (!animate) pill.style.transition = "none";
    pill.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
    pill.style.width = `${btn.offsetWidth}px`;
    pill.style.height = `${btn.offsetHeight}px`;
    if (!animate) {
      void pill.offsetWidth; // commit the jump before restoring the transition
      pill.style.transition = "";
    }
  };

  // Glide to the active tab on change; snap into place the first time.
  useLayoutEffect(() => {
    place(placedRef.current);
    placedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  // Re-align on reflow without a slide. Set up once: a per-change observer would
  // snap mid-glide, because observe() fires its callback immediately.
  useLayoutEffect(() => {
    const seg = segRef.current;
    if (!seg || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(seg);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { segRef, pillRef };
}
