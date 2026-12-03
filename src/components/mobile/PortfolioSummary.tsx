import type { CardContext } from "../../cards/types";
import { valuePosition, portfolioTotals } from "../../portfolio/types";
import { money, signedMoney, TickNumber } from "../cards/parts";
import { marketStatus } from "../../market/hours";

/*
 * The mobile Home hero: the one figure you open the app for. The live book
 * value, today's move, and the overall gain, with the feed-state badge. Reads
 * the same portfolio maths the Portfolio card does, so the number always
 * agrees with it. Hidden on desktop (the board leads there); returns nothing
 * until there's a position to summarise.
 */
export function PortfolioSummary({ ctx }: { ctx: CardContext }) {
  const values = ctx.portfolio.all().map((p) => {
    const i = ctx.market.bySymbol(p.symbol);
    return valuePosition(p, {
      price: i?.basePrice ?? 0,
      changePct: i?.changePct ?? 0,
      name: i?.name ?? p.symbol,
    });
  });
  if (values.length === 0) return null;
  const totals = portfolioTotals(values);
  const live = ctx.live;
  const phase = marketStatus(new Date());
  const asOf = phase.phase === "open" ? "" : phase.phase === "closed" ? "market closed · as of 4:00 PM ET" : phase.label;

  return (
    <section className="m-hero" aria-label="Portfolio">
      <div className="m-hero-top">
        <span className="m-hero-label">Portfolio</span>
        {live ? (
          <span className={`data-live ${live.tone}`}>
            <span className="data-live-dot" aria-hidden="true" />
            {live.label}
          </span>
        ) : null}
        {asOf ? <span className="m-hero-asof">· {asOf}</span> : null}
      </div>
      <TickNumber className="m-hero-value" value={totals.marketValue}>
        {money(totals.marketValue)}
      </TickNumber>
      <div className="m-hero-rows">
        <span className="m-hero-chg" style={{ color: plColor(totals.dayAbs) }}>
          {signedMoney(totals.dayAbs)} <span className="m-hero-sub">today</span>
        </span>
        {totals.hasBasis ? (
          <span className="m-hero-chg sm" style={{ color: plColor(totals.plAbs) }}>
            {signedMoney(totals.plAbs)}{" "}
            <span className="m-hero-sub">
              overall · {totals.plPct >= 0 ? "+" : "−"}
              {Math.abs(totals.plPct).toFixed(1)}%
            </span>
          </span>
        ) : null}
      </div>
    </section>
  );
}

function plColor(n: number): string {
  return n > 0 ? "var(--data-up)" : n < 0 ? "var(--data-down)" : "var(--ink)";
}
