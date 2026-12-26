import { useEffect, useMemo, useRef } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import {
  dailyExcursion,
  fillLadder,
  fillRole,
  localStamp,
  neighbours,
  orderedTradeIds,
  positionFills,
  signedPips,
  tradeChartBars,
} from "../trade-review/model.js";
import type { ComputedPersonaState, PaletteId } from "../types.js";
import type { Trade } from "../../domain/types.js";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import { StrategyPriceChart } from "../components/StrategyPriceChart.js";
import { ShareButton } from "../components/ShareButton.js";
import { TradeChecklistCard } from "../components/TradeChecklistCard.js";
import { TradeScreenshots } from "../components/TradeScreenshots.js";
import { tradeCard, dayCard, type CardTrade } from "../share/card-model.js";
import type { TradeGrades } from "../strategies/checklist.js";
import { setupForTrade } from "../strategies/model.js";
import type { SessionScreenshot } from "../trade-review/screenshots.js";

const TH = "px-3 py-2 text-left font-medium";
const TH_NUM = "px-3 py-2 text-right font-medium";
const TD = "px-3 py-1.5";
const TD_NUM = "px-3 py-1.5 text-right font-mono tnum";
const LINK_BTN =
  "inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function pnlClass(n: number): string {
  return n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted-foreground";
}

export function TradeReviewView({
  persona,
  tradeId,
  onBack,
  onOpenTrade,
  setups,
  grades,
  onGrade,
  screenshots,
  onScreenshotsChange,
  palette,
}: {
  persona: ComputedPersonaState;
  tradeId: string;
  onBack: () => void;
  onOpenTrade: (tradeId: string) => void;
  setups: PlaybookSetup[];
  grades: TradeGrades;
  onGrade: (itemKey: string, met: boolean | null) => void;
  screenshots: SessionScreenshot[];
  onScreenshotsChange: (next: SessionScreenshot[]) => void;
  palette: PaletteId;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tz = persona.meta.account.timeZone;
  const trade = persona.trades.find((t) => t.id === tradeId) ?? null;

  useEffect(() => {
    headingRef.current?.focus();
  }, [tradeId]);

  const nav = useMemo(() => neighbours(orderedTradeIds(persona.trades), tradeId), [persona.trades, tradeId]);

  const chart = useMemo(() => {
    if (trade === null) return null;
    const entryDate = localStamp(trade.entryTs, tz).date;
    const exitDate = localStamp(trade.exitTs, tz).date;
    const series = persona.bars.find((b) => b.symbol === trade.instrument)?.bars ?? null;
    const long = trade.direction === "long";
    return {
      bars: tradeChartBars(trade, series, entryDate, exitDate),
      fills: [
        { date: entryDate, side: long ? ("buy" as const) : ("sell" as const), seq: 0 },
        { date: exitDate, side: long ? ("sell" as const) : ("buy" as const), seq: 1 },
      ],
      priceLines: [
        { price: trade.entryPrice, title: "entry" },
        { price: trade.exitPrice, title: "exit" },
      ],
    };
  }, [persona.bars, trade, tz]);

  const backButton = (
    <button type="button" onClick={onBack} className={LINK_BTN}>
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
      Back to trades
    </button>
  );

  if (trade === null) {
    return (
      <article className="space-y-4">
        <nav aria-label="Trade navigation">{backButton}</nav>
        <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
          Trade not found
        </h1>
        <p className="text-sm text-muted-foreground">
          No trade with this link exists in the {persona.meta.account.name} sample account.
        </p>
      </article>
    );
  }

  const inst = persona.instruments.get(trade.instrument);
  const currency = inst?.currency ?? persona.meta.account.currency;
  const dec = inst?.assetClass === "forex" ? 4 : 2;
  const position = persona.positions.find((p) => p.id === trade.positionId) ?? null;
  const fills = position ? positionFills(persona.fills, position) : [];
  const positionTrades = persona.trades.filter((t) => t.positionId === trade.positionId);
  const ladder = fillLadder(fills, 0, positionTrades);
  const entry = localStamp(trade.entryTs, tz);
  const exit = localStamp(trade.exitTs, tz);
  const pips = inst?.assetClass === "forex" ? signedPips(trade) : null;
  const notes = persona.journal.filter((j) => j.tradeId === trade.id);
  const tags = persona.tradeTags.get(trade.id) ?? [];
  const bars = persona.bars.find((b) => b.symbol === trade.instrument)?.bars ?? null;
  const excursion = dailyExcursion(trade, entry.date, exit.date, bars);
  const costs = trade.commission + trade.fees;
  const money = (n: number, signed = false) => fmtCurrency(n, currency, { signed });
  const setup = setupForTrade(persona, setups, trade.id);
  const toCard = (t: Trade): CardTrade => ({
    instrument: t.instrument,
    direction: t.direction,
    qty: t.qty,
    entryPrice: t.entryPrice,
    exitPrice: t.exitPrice,
    netPnl: t.netPnl,
    rMultiple: t.rMultiple,
    currency: persona.instruments.get(t.instrument)?.currency ?? persona.meta.account.currency,
    localDate: persona.tradeLocalDates.get(t.id) ?? localStamp(t.exitTs, tz).date,
  });
  const thisCard = toCard(trade);
  const dayRows = persona.trades.map(toCard).filter((c) => c.localDate === thisCard.localDate);

  const summary: [string, React.ReactNode][] = [
    ["Account", persona.meta.account.name],
    ["Instrument", trade.instrument],
    ["Direction", trade.direction],
    ["Quantity", trade.qty],
    [
      "Entry",
      <>
        {trade.entryPrice.toFixed(dec)}
        <span className="block whitespace-nowrap text-xs text-muted-foreground">
          {entry.date} {entry.time}
        </span>
      </>,
    ],
    [
      "Exit",
      <>
        {trade.exitPrice.toFixed(dec)}
        <span className="block whitespace-nowrap text-xs text-muted-foreground">
          {exit.date} {exit.time}
        </span>
      </>,
    ],
    ["Gross P&L", <span className={pnlClass(trade.grossPnl)}>{money(trade.grossPnl, true)}</span>],
    ["Costs", money(costs)],
    ["Net P&L", <span className={pnlClass(trade.netPnl)}>{money(trade.netPnl, true)}</span>],
    pips !== null
      ? ["Pips", `${pips > 0 ? "+" : ""}${pips.toFixed(1)}p`]
      : ["R", trade.rMultiple !== null ? `${trade.rMultiple > 0 ? "+" : ""}${trade.rMultiple.toFixed(2)}R` : "no stop recorded"],
    ["Time zone", tz],
  ];

  return (
    <article className="min-w-0 space-y-8">
      <nav aria-label="Trade navigation" className="flex flex-wrap items-center justify-between gap-2">
        {backButton}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={nav.prev === null}
            onClick={() => nav.prev !== null && onOpenTrade(nav.prev)}
            className={`${LINK_BTN} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {nav.prev === null ? "No earlier trade" : "Previous trade"}
          </button>
          <button
            type="button"
            disabled={nav.next === null}
            onClick={() => nav.next !== null && onOpenTrade(nav.next)}
            className={`${LINK_BTN} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {nav.next === null ? "No later trade" : "Next trade"}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </nav>

      <header className="space-y-3">
        <h1 ref={headingRef} tabIndex={-1} className="break-words text-xl font-semibold outline-none">
          {trade.instrument} {trade.direction} ×{trade.qty}{" "}
          <span className="font-mono text-base text-muted-foreground tnum">
            {exit.date} {exit.time}
          </span>
        </h1>
        <div className="flex flex-wrap gap-2">
          <ShareButton label="trade" text="Share trade" build={(opts) => tradeCard(thisCard, opts)} />
          <ShareButton
            label="day"
            text="Share day"
            build={(opts) => dayCard(thisCard.localDate, thisCard.currency, dayRows, opts)}
          />
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-6">
          {summary.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words font-mono tnum">{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {chart !== null && chart.bars.length > 1 ? (
        <section aria-labelledby="chart-heading" className="space-y-2">
          <h2 id="chart-heading" className="text-base font-semibold">
            Price chart
          </h2>
          <p className="text-sm text-muted-foreground">
            Synthetic daily bars around the trade. The dashed lines are the entry and exit prices.
          </p>
          <div
            role="img"
            aria-label={`Daily price chart of ${trade.instrument} from ${chart.bars[0]!.date} to ${chart.bars.at(-1)!.date}: ${trade.direction} entry at ${trade.entryPrice.toFixed(dec)} on ${entry.date}, exit at ${trade.exitPrice.toFixed(dec)} on ${exit.date}`}
            className="min-w-0 rounded border border-border p-2"
          >
            <StrategyPriceChart
              bars={chart.bars}
              fills={chart.fills}
              priceLines={chart.priceLines}
              precision={dec}
              smaPeriod={0}
              direction={trade.direction}
              palette={palette}
              height={280}
            />
          </div>
        </section>
      ) : null}

      <section aria-labelledby="fills-heading" className="space-y-2">
        <h2 id="fills-heading" className="text-base font-semibold">
          Fills
        </h2>
        <p className="text-sm text-muted-foreground">
          Every fill of the position this trade belongs to, in {tz}. Realized P&amp;L sums the matched trades closed so far.
        </p>
        {ladder.length === 0 ? (
          <p className="text-sm text-muted-foreground">No fills are stored for this position.</p>
        ) : (
          <div
            role="region"
            aria-label="Fills table"
            tabIndex={0}
            className="overflow-x-auto rounded border border-border outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full text-xs">
              <thead className="border-b border-border bg-surface-raised text-muted-foreground">
                <tr>
                  <th scope="col" className={TH}>Time</th>
                  <th scope="col" className={TH}>Side</th>
                  <th scope="col" className={TH_NUM}>Qty</th>
                  <th scope="col" className={TH_NUM}>Price</th>
                  <th scope="col" className={TH_NUM}>Commission</th>
                  <th scope="col" className={TH_NUM}>Fees</th>
                  <th scope="col" className={TH_NUM}>Position</th>
                  <th scope="col" className={TH_NUM}>Realized P&amp;L</th>
                  <th scope="col" className={TH}>This trade</th>
                </tr>
              </thead>
              <tbody>
                {ladder.map((f) => {
                  const role = fillRole(f.ts, trade);
                  const stamp = localStamp(f.ts, tz);
                  return (
                    <tr key={f.id} className={`border-b border-border last:border-0 ${role !== "" ? "font-semibold" : ""}`}>
                      <td className={`${TD} whitespace-nowrap font-mono text-muted-foreground tnum`}>
                        {stamp.date} {stamp.time}
                      </td>
                      <td className={TD}>{f.side}</td>
                      <td className={TD_NUM}>{f.qty}</td>
                      <td className={TD_NUM}>{f.price.toFixed(dec)}</td>
                      <td className={TD_NUM}>{money(f.commission)}</td>
                      <td className={TD_NUM}>{money(f.fees)}</td>
                      <td className={TD_NUM}>{f.position}</td>
                      <td className={`${TD_NUM} ${pnlClass(f.realized)}`}>{money(f.realized, true)}</td>
                      <td className={`${TD} text-muted-foreground`}>{role === "" ? "—" : role}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="excursions-heading" className="space-y-3">
        <h2 id="excursions-heading" className="text-base font-semibold">
          Excursions
        </h2>
        <dl className="grid grid-cols-2 gap-3 font-mono text-sm tnum sm:grid-cols-4">
          <div>
            <dt className="font-sans text-xs text-muted-foreground">Recorded MFE (points)</dt>
            <dd>{trade.mfe !== null ? trade.mfe : "not recorded"}</dd>
          </div>
          <div>
            <dt className="font-sans text-xs text-muted-foreground">Recorded MAE (points)</dt>
            <dd>{trade.mae !== null ? trade.mae : "not recorded"}</dd>
          </div>
        </dl>
        {excursion.kind === "computed" ? (
          <div className="rounded border border-border p-3 font-mono text-xs tnum">
            <p className="font-sans text-muted-foreground">
              From the demo's synthetic daily bars (descriptive, not a diagnosis)
            </p>
            <p>
              MFE {excursion.mfe} · MAE {excursion.mae} · {excursion.barsFound}/{excursion.expectedTradingDays} weekday bars
              {excursion.gaps > 0 ? `, ${excursion.gaps} gap(s), partial coverage` : ""}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{excursion.reason}</p>
        )}
      </section>

      <TradeChecklistCard tradeId={trade.id} setup={setup} grades={grades} onGrade={onGrade} />

      <TradeScreenshots tradeId={trade.id} screenshots={screenshots} onChange={onScreenshotsChange} />

      <section aria-labelledby="journal-heading" className="space-y-3">
        <h2 id="journal-heading" className="text-base font-semibold">
          Journal
        </h2>
        <p className="text-sm">
          <span className="text-xs text-muted-foreground">Tags: </span>
          {tags.length === 0 ? "—" : tags.join(", ")}
        </p>
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No journal notes are linked to this trade.</p>
        ) : (
          <ul className="space-y-3">
            {notes.map((j) => {
              const stamp = localStamp(j.ts, tz);
              return (
                <li key={j.id} className="rounded border border-border p-3 text-sm">
                  <p className="font-mono text-xs text-muted-foreground tnum">
                    {stamp.date} {stamp.time}
                    {j.conviction !== null ? ` · conviction ${j.conviction}/10` : ""}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{j.body}</p>
                  {j.tags.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{j.tags.join(", ")}</p> : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </article>
  );
}
