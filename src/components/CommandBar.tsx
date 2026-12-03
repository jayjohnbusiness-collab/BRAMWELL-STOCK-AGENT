import { useEffect, useMemo, useRef, useState } from "react";
import type { CardContext } from "../cards/types";
import "../styles/command.css";

/*
 * The ⌘K command bar. One box to ASK Bramwell a question (routes into the
 * chat) or JUMP to a name or view. Opened with ⌘K / Ctrl-K or the header
 * search button; arrow keys move, Enter selects, Esc closes.
 */

type ViewItem = { type: "view"; key: string; label: string; sub: string; run: () => void };
type Item =
  | { type: "ask"; q: string }
  | { type: "name"; symbol: string; name: string }
  | ViewItem;

const GROUP: Record<Item["type"], string> = {
  ask: "Ask Bramwell",
  name: "Jump to a name",
  view: "Jump to a view",
};

export function CommandBar({
  open,
  onClose,
  ctx,
  onJumpSymbol,
  onOpenStudy,
  onOpenAccount,
  onAsk,
}: {
  open: boolean;
  onClose: () => void;
  ctx: CardContext;
  onJumpSymbol: (symbol: string) => void;
  onOpenStudy?: () => void;
  onOpenAccount: () => void;
  onAsk: (q: string) => void;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setSel(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  const names = useMemo(
    () =>
      ctx.market
        .all()
        .filter((i) => i.kind === "equity")
        .map((i) => ({ symbol: i.symbol, name: i.name })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx.market, ctx.version],
  );

  const views: ViewItem[] = useMemo(() => {
    const v: ViewItem[] = [];
    if (onOpenStudy) {
      v.push({ type: "view", key: "study", label: "The Study", sub: "Analytic desk — volatility, liquidity, correlation", run: onOpenStudy });
    }
    v.push({ type: "view", key: "account", label: "Account", sub: "Holdings, watchlist, alerts, settings", run: onOpenAccount });
    return v;
  }, [onOpenStudy, onOpenAccount]);

  const items: Item[] = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list: Item[] = [];
    if (ql) list.push({ type: "ask", q: q.trim() });
    for (const n of names.filter((n) => !ql || n.symbol.toLowerCase().includes(ql) || n.name.toLowerCase().includes(ql)).slice(0, 6)) {
      list.push({ type: "name", symbol: n.symbol, name: n.name });
    }
    for (const v of views.filter((v) => !ql || v.label.toLowerCase().includes(ql) || v.sub.toLowerCase().includes(ql))) {
      list.push(v);
    }
    return list;
  }, [q, names, views]);

  function choose(i: number) {
    const it = items[i];
    if (!it) return;
    if (it.type === "ask") onAsk(it.q);
    else if (it.type === "name") onJumpSymbol(it.symbol);
    else it.run();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSel((s) => Math.min(s + 1, items.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSel((s) => Math.max(s - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        choose(sel);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items, sel]);

  if (!open) return null;

  const safeSel = sel >= items.length ? 0 : sel;

  return (
    <div className="cmdk-scrim" onClick={onClose}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Command bar" onClick={(e) => e.stopPropagation()}>
        <div className="cmdk-in">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
            <path d="m20 20-3.2-3.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            placeholder="Ask Bramwell, or jump to a name or view…"
            autoComplete="off"
            spellCheck={false}
            aria-label="Ask Bramwell, or jump to a name or view"
          />
        </div>
        <div className="cmdk-list">
          {items.length === 0 ? (
            <div className="cmdk-group">No matches</div>
          ) : (
            items.map((it, i) => {
              const prev = items[i - 1];
              const showGroup = !prev || prev.type !== it.type;
              return (
                <div key={i}>
                  {showGroup ? <div className="cmdk-group">{GROUP[it.type]}</div> : null}
                  <button
                    type="button"
                    className="cmdk-opt"
                    aria-selected={i === safeSel}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => choose(i)}
                  >
                    <span className="cmdk-ic">
                      {it.type === "ask" ? "?" : it.type === "name" ? it.symbol[0] : "◈"}
                    </span>
                    <span className="cmdk-t">
                      <span className="cmdk-l">
                        {it.type === "ask" ? `“${it.q}”` : it.type === "name" ? it.symbol : it.label}
                      </span>
                      <span className="cmdk-s">
                        {it.type === "ask" ? "Ask Bramwell in chat" : it.type === "name" ? it.name : it.sub}
                      </span>
                    </span>
                    <span className="cmdk-go">↵</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="cmdk-foot">
          <span><span className="cmdk-kbd">↑↓</span> move</span>
          <span><span className="cmdk-kbd">↵</span> select</span>
          <span><span className="cmdk-kbd">esc</span> close</span>
        </div>
      </div>
    </div>
  );
}
