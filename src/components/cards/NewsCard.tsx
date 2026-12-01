import { useEffect, useState } from "react";
import type { CardContext, CardSize } from "../../cards/types";
import { rowLimit } from "../../cards/types";
import type { NewsCardItem } from "../../feed/types";
import { isMajorSource } from "../../attribution/attribute";
import { Empty } from "./parts";

/*
 * Latest news: recent company headlines for the names the user follows, newest
 * first and de-duplicated across names. Each row shows the ticker, the headline,
 * the outlet, and how long ago — with a quiet "Reported" tag for major wires,
 * the same reported-vs-unconfirmed distinction the cause attribution uses.
 *
 * The news source is decoupled from the price feed (see feed/news.ts): it comes
 * from the Massive proxy whenever that's configured, even news-only. On any
 * error it shows an empty state rather than inventing a headline.
 */
export function NewsCard({ ctx, size }: { ctx: CardContext; size: CardSize }) {
  const held = ctx.market.held();
  const symbols = held.map((i) => i.symbol);
  const key = symbols.slice().sort().join(",");

  const [items, setItems] = useState<NewsCardItem[] | null>(null);
  useEffect(() => {
    let live = true;
    setItems(null);
    void ctx.news(symbols).then((n) => {
      if (live) setItems(n);
    });
    return () => {
      live = false;
    };
    // Refetch when the set of names changes. A slow 2-min refresh also rides the
    // version bump, so new stories land without the user doing anything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, Math.floor(ctx.version / 8)]);

  if (symbols.length === 0) {
    return <Empty>Follow a few names and I'll bring you their headlines here.</Empty>;
  }
  if (items === null) {
    return <Empty>Checking the wire…</Empty>;
  }
  if (items.length === 0) {
    return <Empty>Nothing on the wire for your names just now.</Empty>;
  }

  const now = Date.now();

  // Small: one headline, glanceable, with a "+N more" tail — no room for a list
  // in a third-width tile.
  if (size === "sm") {
    const top = items[0];
    const more = items.length - 1;
    const body = (
      <>
        <span
          style={{
            fontSize: "0.86rem",
            fontWeight: 600,
            lineHeight: 1.35,
            color: "var(--ink)",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {top.headline}
        </span>
        <span className="small" style={{ color: "var(--ink-soft)", marginTop: "6px" }}>
          {top.symbol} · {relativeTime(top.datetime, now)}
          {more > 0 ? ` · +${more} more` : ""}
        </span>
      </>
    );
    return (
      <div className="card-sm-stat">
        {top.url ? (
          <a
            href={top.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: "none", display: "flex", flexDirection: "column" }}
          >
            {body}
          </a>
        ) : (
          body
        )}
      </div>
    );
  }

  const limit = rowLimit(size, { sm: 3, md: 6, lg: 20 });
  const shown = items.slice(0, limit);
  const hidden = items.length - shown.length;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {shown.map((n, idx) => (
        <NewsRow key={(n.url ?? n.headline) + idx} item={n} now={now} onOpen={ctx.openDetail} />
      ))}
      {hidden > 0 ? (
        <p className="small" style={{ color: "var(--ink-soft)", margin: "var(--space-2) 0 0" }}>
          +{hidden} more — enlarge the card to see {hidden === 1 ? "it" : "them"}.
        </p>
      ) : null}
    </div>
  );
}

function NewsRow({
  item,
  now,
  onOpen,
}: {
  item: NewsCardItem;
  now: number;
  onOpen?: (symbol: string) => void;
}) {
  const major = isMajorSource(item.source);
  const rowStyle: React.CSSProperties = {
    display: "flex",
    gap: "var(--space-3)",
    padding: "var(--space-3) 0",
    borderTop: "var(--hairline) solid var(--rule)",
    textDecoration: "none",
    textAlign: "left",
    background: "none",
    border: "none",
    borderTopWidth: "var(--hairline)",
    borderTopStyle: "solid",
    borderTopColor: "var(--rule)",
    cursor: "pointer",
    font: "inherit",
    width: "100%",
  };

  const inner = (
    <>
      <span className="tkr-chip" style={{ flex: "none", alignSelf: "flex-start", marginTop: "1px" }}>
        {item.symbol}
      </span>
      <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
        <span
          style={{
            fontSize: "0.9rem",
            fontWeight: 600,
            lineHeight: 1.4,
            color: "var(--ink)",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {item.headline}
        </span>
        <span
          className="small"
          style={{ color: "var(--ink-soft)", display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}
        >
          <span style={{ fontWeight: 600 }}>{item.source}</span>
          {major ? <span className="news-reported">Reported</span> : null}
          <span style={{ opacity: 0.5 }}>·</span>
          <span>{relativeTime(item.datetime, now)}</span>
        </span>
      </span>
    </>
  );

  // A real article opens in a new tab; without a URL, fall back to the name's
  // detail drawer so the row still does something.
  if (item.url) {
    return (
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="news-row" style={rowStyle}>
        {inner}
      </a>
    );
  }
  return (
    <button type="button" className="news-row" style={rowStyle} onClick={() => onOpen?.(item.symbol)}>
      {inner}
    </button>
  );
}

/** "just now", "4m ago", "7h ago", "2d ago" — honest and compact. */
function relativeTime(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}
