import type { CardContext } from "../../cards/types";
import { MoversCard, CausesCard } from "../cards/simpleCards";

/*
 * The mobile Markets tab: the broader picture. An index strip across the top,
 * then today's movers and the causes behind them — both drawn from the same
 * card bodies the board uses, so the data and the anti-fabrication rules are
 * identical. Mobile-only; shown when the Markets tab is active.
 */
export function MarketsView({ ctx, onOpen }: { ctx: CardContext; onOpen: (symbol: string) => void }) {
  const indices = ctx.market.all().filter((i) => i.kind === "index");

  return (
    <div className="m-markets">
      {indices.length > 0 ? (
        <div className="m-indices">
          {indices.map((i) => {
            const up = i.changePct >= 0;
            return (
              <div className="m-idx" key={i.symbol}>
                <div className="m-idx-nm">{i.name}</div>
                <div className="m-idx-lv">
                  {i.basePrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </div>
                <div className={`m-idx-ch ${up ? "up" : "down"}`}>
                  {up ? "+" : "−"}
                  {Math.abs(i.changePct).toFixed(2)}%
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <h3 className="m-sec">Today's movers</h3>
      <div className="m-card">
        <MoversCard market={ctx.market} size="lg" onOpen={onOpen} />
      </div>

      <h3 className="m-sec">Why things moved</h3>
      <div className="m-card">
        <CausesCard market={ctx.market} size="lg" onOpen={onOpen} />
      </div>
    </div>
  );
}
