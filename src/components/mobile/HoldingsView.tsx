import type { CardContext } from "../../cards/types";
import { valuePosition, portfolioTotals } from "../../portfolio/types";
import { money, signedMoney } from "../cards/parts";

/*
 * The mobile Holdings tab: every position with its weight in the book. A
 * summary band, an allocation bar, then a tappable row per position (into its
 * detail). Editing lives in the Account panel, reached from "Manage". Reuses
 * the same portfolio maths as the hero and the Portfolio card. Mobile-only.
 */
const PALETTE = ["#5f93cf", "#46c98a", "#82abdc", "#c9a24b", "#7a9bbf", "#5b6672"];

export function HoldingsView({ ctx }: { ctx: CardContext }) {
  const values = ctx.portfolio
    .all()
    .map((p) => {
      const i = ctx.market.bySymbol(p.symbol);
      return valuePosition(p, {
        price: i?.basePrice ?? 0,
        changePct: i?.changePct ?? 0,
        name: i?.name ?? p.symbol,
      });
    })
    .sort((a, b) => b.marketValue - a.marketValue);

  if (values.length === 0) {
    return (
      <div className="m-holdings">
        <div className="m-hd-top">
          <h2 className="m-hd-title">Holdings</h2>
        </div>
        <div className="m-hd-empty">
          <p>No positions yet.</p>
          <button type="button" className="m-hd-add" onClick={ctx.openAccount}>
            + Add your first position
          </button>
        </div>
      </div>
    );
  }

  const totals = portfolioTotals(values);
  const live = ctx.live;
  const alloc = values.map((v, idx) => ({
    sym: v.symbol,
    pct: totals.marketValue > 0 ? (v.marketValue / totals.marketValue) * 100 : 0,
    color: PALETTE[idx % PALETTE.length],
  }));

  return (
    <div className="m-holdings">
      <div className="m-hd-top">
        <h2 className="m-hd-title">Holdings</h2>
        <button type="button" className="m-hd-add" onClick={ctx.openAccount}>
          + Add
        </button>
      </div>

      <div className="m-hd-sum">
        <span className="v">{money(totals.marketValue)}</span>
        <span className="pill" style={{ color: plColor(totals.dayAbs) }}>
          {signedMoney(totals.dayAbs)} today
        </span>
        {live ? (
          <span className={`data-live ${live.tone}`} style={{ marginLeft: "auto" }}>
            <span className="data-live-dot" aria-hidden="true" />
            {live.label}
          </span>
        ) : null}
      </div>

      <div className="m-alloc" aria-hidden="true">
        {alloc.map((a) => (
          <span key={a.sym} style={{ width: `${a.pct}%`, background: a.color }} />
        ))}
      </div>
      <div className="m-legend">
        {alloc.slice(0, 4).map((a) => (
          <span className="lg" key={a.sym}>
            <i style={{ background: a.color }} />
            {a.sym} {a.pct.toFixed(0)}%
          </span>
        ))}
      </div>

      <div className="m-sortrow">
        <span className="cnt">
          {values.length} position{values.length === 1 ? "" : "s"}
        </span>
        <span className="sort">By value</span>
      </div>

      <div className="m-list">
        {values.map((v) => (
          <button
            type="button"
            className="m-hold"
            key={v.symbol}
            onClick={() => ctx.openDetail(v.symbol)}
          >
            <span className="l">
              <span className="s">{v.symbol}</span>
              <span className="nm">{v.name}</span>
              <span className="meta">
                {trim(v.shares)} sh{v.hasBasis ? ` @ ${v.cost.toFixed(2)}` : ""}
              </span>
            </span>
            <span className="r">
              <span className="val">{money(v.marketValue)}</span>
              {v.hasBasis ? (
                <span className="vchg" style={{ color: plColor(v.plAbs) }}>
                  {v.plPct >= 0 ? "+" : "−"}
                  {Math.abs(v.plPct).toFixed(v.plPct >= 1000 ? 0 : 1)}%
                </span>
              ) : (
                <span className="vchg" style={{ color: "var(--ink-soft)" }}>
                  —
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function plColor(n: number): string {
  return n > 0 ? "var(--data-up)" : n < 0 ? "var(--data-down)" : "var(--ink)";
}

function trim(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString() : String(Number(n.toFixed(4)));
}
