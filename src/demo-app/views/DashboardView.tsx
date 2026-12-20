import { useMemo, useState } from "react";
import {
  FileCheck2,
  Layers,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  computeStats,
  drawdownStats,
  realizedEquityCurve,
} from "../../metrics/catalog.js";
import { calendarByLocalDay } from "../../metrics/local-calendar.js";
import { pipDistance } from "../../forex/pips.js";
import { fmtCurrency } from "../format-money.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { CalendarHeatmap } from "../components/CalendarHeatmap.js";
import { SessionPnlChart } from "../components/SessionPnlChart.js";
import { LearnCallout } from "../components/LearnCallout.js";
import {
  PreMarketCheckInCard,
  type SessionRiskPlan,
} from "../components/PreMarketCheckInCard.js";
import { WatchlistRegimeCard } from "../components/WatchlistRegimeCard.js";
import type {
  ComputedPersonaState,
  NavTab,
  PaletteId,
  PortfolioSubTab,
  ReceiptsSelection,
} from "../types.js";

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

export function DashboardView({
  persona,
  palette,
  learnMode,
  unjournaledCount,
  sessionPlan,
  onSessionPlanChange,
  onOpenSizer,
  onNavigate,
  onInspectReceipts,
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
  learnMode: boolean;
  unjournaledCount: number;
  sessionPlan: SessionRiskPlan;
  onSessionPlanChange: (next: SessionRiskPlan) => void;
  onOpenSizer: () => void;
  onNavigate: (tab: NavTab, sub?: PortfolioSubTab) => void;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showCounterfactual, setShowCounterfactual] = useState<boolean>(true);
  const [windowDays, setWindowDays] = useState<"all" | 60 | 30>("all");
  const [symbolFilter, setSymbolFilter] = useState<string>("all");
  const currency = persona.meta.account.currency;

  const symbols = useMemo(
    () => ["all", ...[...new Set(persona.trades.map((t) => t.instrument))].sort()],
    [persona.trades],
  );

  const scoped = useMemo(() => {
    const latestMs =
      persona.trades.length > 0
        ? Math.max(...persona.trades.map((t) => t.exitTs.getTime()))
        : 0;
    const cutoffMs =
      windowDays === "all" ? 0 : latestMs - windowDays * 24 * 60 * 60 * 1000;

    const trades = persona.trades.filter((t) => {
      if (symbolFilter !== "all" && t.instrument !== symbolFilter) return false;
      if (cutoffMs > 0 && t.exitTs.getTime() < cutoffMs) return false;
      return true;
    });

    const stats = computeStats(trades);
    const eq = realizedEquityCurve(
      trades,
      [],
      persona.meta.account.startingBalance,
    );
    const dd = drawdownStats(eq);
    const calendarDays = calendarByLocalDay(
      trades.map((t) => ({
        localDate: persona.tradeLocalDates.get(t.id) ?? "",
        netPnl: t.netPnl,
      })),
    );
    return { trades, stats, equityCurve: eq, drawdown: dd, calendarDays };
  }, [persona, windowDays, symbolFilter]);

  const equityInput = useMemo(
    () =>
      scoped.equityCurve.map((pt) => ({
        ts: pt.ts.toISOString(),
        equity: pt.equity,
      })),
    [scoped.equityCurve],
  );

  // Compute counterfactual equity curve skipping all trades tagged with top negative mistake tags
  const counterfactual = useMemo(() => {
    const negMistakeTags = persona.behavioral.mistakes
      .filter((m) => m.totalCost < 0)
      .slice(0, 2)
      .map((m) => m.tag);
    if (negMistakeTags.length === 0) return null;

    const removedIds: string[] = [];
    const keptTrades = scoped.trades.filter((t) => {
      const tags = persona.tradeTags.get(t.id) ?? [];
      const hasMistake = negMistakeTags.some((mt) => tags.includes(mt));
      if (hasMistake) {
        removedIds.push(t.id);
        return false;
      }
      return true;
    });
    if (removedIds.length === 0) return null;

    const cfNet = keptTrades.reduce((s, t) => s + t.netPnl, 0);
    const delta = cfNet - scoped.stats.netPnl;
    const cfCurve = realizedEquityCurve(
      keptTrades,
      [],
      persona.meta.account.startingBalance,
    ).map((pt) => ({
      ts: pt.ts.toISOString(),
      equity: pt.equity,
    }));

    return {
      tags: negMistakeTags,
      removedIds,
      cfNet,
      delta,
      cfCurve,
    };
  }, [persona, scoped]);

  const selectedDayTrades = useMemo(() => {
    if (!selectedDay) return [];
    return scoped.trades.filter(
      (t) => persona.tradeLocalDates.get(t.id) === selectedDay,
    );
  }, [scoped.trades, persona.tradeLocalDates, selectedDay]);

  const assetBreakdown = useMemo(() => {
    const counts = new Map<string, { trades: number; netPnl: number }>();
    for (const t of scoped.trades) {
      const ac = persona.instruments.get(t.instrument)?.assetClass ?? "other";
      const cur = counts.get(ac) ?? { trades: 0, netPnl: 0 };
      cur.trades += 1;
      cur.netPnl += t.netPnl;
      counts.set(ac, cur);
    }
    return [...counts.entries()].sort((a, b) => b[1].trades - a[1].trades);
  }, [scoped.trades, persona.instruments]);

  const pfDisplay =
    scoped.stats.profitFactor === null
      ? "—"
      : scoped.stats.profitFactor === Infinity
        ? "∞"
        : scoped.stats.profitFactor.toFixed(2);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {persona.meta.account.name}
            </h1>
            <span className="rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
              {persona.meta.account.kind} · {currency} · {persona.meta.account.timeZone}
            </span>
          </div>
        </div>

        {/* Inline Scope Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded border border-border bg-card p-1">
            {(
              [
                { id: "all", label: "All" },
                { id: 60, label: "60d" },
                { id: 30, label: "30d" },
              ] as const
            ).map((r) => (
              <button
                key={String(r.id)}
                type="button"
                aria-pressed={windowDays === r.id}
                onClick={() => {
                  setWindowDays(r.id);
                  setSelectedDay(null);
                }}
                className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[11px] ${
                  windowDays === r.id
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded border border-border bg-card p-1">
            {symbols.map((sym) => (
              <button
                key={sym}
                type="button"
                aria-pressed={symbolFilter === sym}
                onClick={() => {
                  setSymbolFilter(sym);
                  setSelectedDay(null);
                }}
                className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[11px] ${
                  symbolFilter === sym
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {sym === "all" ? "All Symbols" : sym.split("@")[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Single Primary Next Action Strip (UX-01) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded border border-primary/40 bg-primary/10 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          {unjournaledCount > 0 ? (
            <span>
              <strong className="text-foreground">
                {unjournaledCount} trade{unjournaledCount === 1 ? "" : "s"} waiting for review.
              </strong>
              {counterfactual && counterfactual.delta > 0 ? (
                <span className="ml-1.5 text-muted-foreground">
                  Tagged mistakes ({counterfactual.tags.join(", ")}) account for{" "}
                  <span className="font-mono font-semibold text-down tnum">
                    {fmtCurrency(-counterfactual.delta, currency, { signed: true })}
                  </span>{" "}
                  across {counterfactual.removedIds.length} trades.
                </span>
              ) : null}
            </span>
          ) : counterfactual && counterfactual.delta > 0 ? (
            <span>
              <strong className="text-foreground">What-If Mistake Impact: </strong>
              Excluding {counterfactual.removedIds.length} trades tagged{" "}
              <span className="font-mono text-xs text-down">
                {counterfactual.tags.join(" / ")}
              </span>{" "}
              shifts historical Net P&amp;L by{" "}
              <span className="font-mono font-semibold text-up tnum">
                {fmtCurrency(counterfactual.delta, currency, { signed: true })}
              </span>
              .
            </span>
          ) : (
            <span className="text-foreground">
              All closed trades reviewed — import new fills or inspect your Habit Report.
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {counterfactual && counterfactual.delta > 0 ? (
            <button
              type="button"
              onClick={() =>
                onInspectReceipts({
                  title: `Mistake Drag Receipts (${counterfactual.tags.join(", ")})`,
                  subtitle: `${counterfactual.removedIds.length} source trades costing ${fmtCurrency(-counterfactual.delta, currency, { signed: true })}`,
                  tradeIds: counterfactual.removedIds,
                })
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-primary/50 bg-background px-2.5 py-1 font-mono text-[11px] text-primary hover:bg-accent"
            >
              <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect {counterfactual.removedIds.length} Trades
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onNavigate(unjournaledCount > 0 ? "journal" : "report")}
            className="cursor-pointer rounded bg-primary px-3 py-1 font-mono text-[11px] font-medium text-primary-foreground hover:opacity-90"
          >
            {unjournaledCount > 0 ? `Review ${unjournaledCount} Trades →` : "Open Habit Report →"}
          </button>
        </div>
      </div>

      <LearnCallout
        show={learnMode}
        title="How to read your Dashboard"
        body="Profit Factor (gross wins ÷ gross losses) above 1.5 indicates positive historical reward relative to loss. Toggle the dashed What-If overlay on the equity curve to compare realized P&L against results excluding your top tagged mistakes."
      />

      {/* KPI Strip — First Viewport Priority (UX-01) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Realized Net P&L</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tnum ${
              scoped.stats.netPnl >= 0 ? "text-up" : "text-down"
            }`}
          >
            {fmtCurrency(scoped.stats.netPnl, currency, { signed: true })}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tnum">
            gross {fmtCurrency(scoped.stats.grossPnl, currency, { signed: true })}
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Win Rate</div>
          <div className="mt-1 font-mono text-lg font-semibold tnum">
            {pct(scoped.stats.winRate)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {scoped.stats.wins}W · {scoped.stats.losses}L · {scoped.stats.scratches}S
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Profit Factor</div>
          <div className="mt-1 font-mono text-lg font-semibold tnum">
            {pfDisplay}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tnum">
            exp{" "}
            {scoped.stats.expectancyDollars === null
              ? "—"
              : fmtCurrency(scoped.stats.expectancyDollars, currency, { signed: true })}
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Max Drawdown</div>
          <div className="mt-1 font-mono text-lg font-semibold text-down tnum">
            -{fmtCurrency(scoped.drawdown.maxDrawdownAbs, currency)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {(scoped.drawdown.maxDrawdown * 100).toFixed(2)}% peak-to-trough
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Closed Trades</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono text-lg font-semibold tnum">
            <span>{scoped.stats.count}</span>
            {scoped.stats.count < 30 ? (
              <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning">
                low N
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {persona.fills.length} fills derived
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Open Holdings</div>
          <div className="mt-1 font-mono text-lg font-semibold tnum">
            {persona.openHoldings.length}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {persona.journal.length} journal notes
          </div>
        </div>
      </div>

      {/* Prop Monitor Guardrails with visual progress meters */}
      {persona.propStatus ? (
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-warning" />
              <h2 className="text-sm font-semibold">
                Prop Firm Guardrail Monitor ({persona.propStatus.firmName})
              </h2>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              Mechanical state: OK / approaching (≥80%) / breached — facts only
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div className="space-y-1.5 rounded border border-border bg-surface-raised p-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Trailing Drawdown</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    persona.propStatus.drawdown.state === "breached"
                      ? "bg-down/20 text-down"
                      : persona.propStatus.drawdown.state === "approaching"
                        ? "bg-warning/20 text-warning"
                        : "bg-up/20 text-up"
                  }`}
                >
                  {persona.propStatus.drawdown.state}
                </span>
              </div>
              <div className="font-mono text-sm tnum">
                {fmtCurrency(persona.propStatus.drawdown.drawdown, currency)} /{" "}
                {fmtCurrency(persona.propStatus.drawdown.limit, currency)}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-background">
                <div
                  className={
                    persona.propStatus.drawdown.state === "breached"
                      ? "h-full bg-down"
                      : persona.propStatus.drawdown.state === "approaching"
                        ? "h-full bg-warning"
                        : "h-full bg-up"
                  }
                  style={{
                    width: `${Math.min(
                      100,
                      (persona.propStatus.drawdown.drawdown /
                        Math.max(1, persona.propStatus.drawdown.limit)) *
                        100,
                    ).toFixed(0)}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5 rounded border border-border bg-surface-raised p-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Latest Session Loss</span>
                <span className="rounded bg-up/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-up">
                  {persona.propStatus.dailyLoss.state}
                </span>
              </div>
              <div className="font-mono text-sm tnum">
                {fmtCurrency(persona.propStatus.dailyLoss.lossUsed, currency)} /{" "}
                {fmtCurrency(persona.propStatus.dailyLoss.limit, currency)}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-background">
                <div
                  className="h-full bg-up"
                  style={{
                    width: `${Math.min(
                      100,
                      (persona.propStatus.dailyLoss.lossUsed /
                        Math.max(1, persona.propStatus.dailyLoss.limit)) *
                        100,
                    ).toFixed(0)}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5 rounded border border-border bg-surface-raised p-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Profit Target</span>
                <span className="rounded bg-up/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-up">
                  {persona.propStatus.netPnl >= persona.propStatus.profitTarget
                    ? "reached"
                    : "in progress"}
                </span>
              </div>
              <div className="font-mono text-sm tnum">
                <span
                  className={
                    persona.propStatus.netPnl >= 0 ? "text-up" : "text-down"
                  }
                >
                  {fmtCurrency(persona.propStatus.netPnl, currency, { signed: true })}
                </span>{" "}
                / {fmtCurrency(persona.propStatus.profitTarget, currency)}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-background">
                <div
                  className="h-full bg-up"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        0,
                        (persona.propStatus.netPnl /
                          Math.max(1, persona.propStatus.profitTarget)) *
                          100,
                      ),
                    ).toFixed(0)}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5 rounded border border-border bg-surface-raised p-3">
              <div className="text-xs text-muted-foreground">Active Trading Days</div>
              <div className="font-mono text-sm tnum">
                {persona.propStatus.tradingDays.count} /{" "}
                {persona.propStatus.tradingDays.minimum} min
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                derived via localParts(exitTs)
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Realized Equity Curve + Counterfactual Overlay + Underwater Drawdown */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Realized Equity Curve & Underwater Drawdown
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {counterfactual ? (
              <label
                htmlFor="toggle-counterfactual"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-surface-raised px-2.5 py-1 font-mono text-[11px]"
              >
                <input
                  id="toggle-counterfactual"
                  name="toggle-counterfactual"
                  type="checkbox"
                  checked={showCounterfactual}
                  onChange={(e) => setShowCounterfactual(e.target.checked)}
                  className="accent-primary"
                />
                <span className="text-primary">
                  Overlay &quot;Without Top Mistakes&quot; (dashed)
                </span>
              </label>
            ) : null}
            <div className="font-mono text-xs text-muted-foreground tnum">
              {fmtCurrency(persona.meta.account.startingBalance, currency)} →{" "}
              <strong className="text-foreground">
                {fmtCurrency(
                  persona.meta.account.startingBalance + scoped.stats.netPnl,
                  currency,
                )}
              </strong>
            </div>
          </div>
        </div>
        <EquityCurveChart
          equity={equityInput}
          baseline={persona.meta.account.startingBalance}
          benchmark={
            showCounterfactual && counterfactual
              ? counterfactual.cfCurve
              : undefined
          }
          benchmarkAccent="primary"
          palette={palette}
          height={220}
          showUnderwater={true}
        />
      </div>

      {/* Secondary Daily Tools — Below Primary Answer (UX-01 & UX-06) */}
      <PreMarketCheckInCard
        plan={sessionPlan}
        currency={currency}
        onChange={onSessionPlanChange}
        onOpenSizer={onOpenSizer}
      />

      <WatchlistRegimeCard
        compact={true}
        onOpenWatchlist={() => onNavigate("portfolio", "watchlist")}
        onOpenRebalancer={() => onNavigate("portfolio", "rebalance")}
      />

      {/* Session / Time-of-Day & Day-of-Week P&L Charts */}
      <SessionPnlChart
        trades={scoped.trades}
        timeZone={persona.meta.account.timeZone}
        currency={currency}
      />

      {/* Full-Cell Calendar Heatmap + Weekly Subtotals */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            Local-Day P&L Calendar ({persona.meta.account.timeZone})
          </h2>
          <span className="font-mono text-xs text-muted-foreground">
            Click any trading day to inspect exact closed trades
          </span>
        </div>
        <CalendarHeatmap
          calendar={scoped.calendarDays}
          currency={currency}
          selectedDate={selectedDay}
          onSelect={(date) =>
            setSelectedDay((prev) => (prev === date ? null : date))
          }
        />
        {selectedDay ? (
          <div className="mt-4 rounded border border-border bg-surface-raised p-3">
            <div className="mb-2 flex items-center justify-between font-mono text-xs">
              <span className="font-semibold text-foreground">
                Closed trades on {selectedDay} ({selectedDayTrades.length})
              </span>
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3">Instrument</th>
                    <th className="py-1 pr-3">Dir</th>
                    <th className="py-1 pr-3">Qty</th>
                    <th className="py-1 pr-3">Entry → Exit</th>
                    <th className="py-1 text-right">Net P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedDayTrades.map((t) => (
                    <tr key={t.id} className="border-t border-border font-mono">
                      <td className="py-1.5 pr-3">{t.instrument}</td>
                      <td className="py-1.5 pr-3 uppercase">{t.direction}</td>
                      <td className="py-1.5 pr-3 tnum">{t.qty}</td>
                      <td className="py-1.5 pr-3 tnum">
                        {t.entryPrice} → {t.exitPrice}
                      </td>
                      <td
                        className={`py-1.5 text-right tnum ${
                          t.netPnl >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {fmtCurrency(t.netPnl, currency, { signed: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom 2-col: Open Holdings / Asset Classes + Multi-Currency Cash Ledger */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">
                Holdings & Multi-Asset Exposure
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("portfolio")}
              className="cursor-pointer font-mono text-xs text-primary hover:underline"
            >
              Portfolio & Benchmark →
            </button>
          </div>

          {persona.openHoldings.length > 0 ? (
            <div
              tabIndex={0}
              role="region"
              aria-label="Open positions"
              className="mb-4 overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div className="mb-1.5 font-mono text-[11px] uppercase text-muted-foreground">
                Open Positions (Derived via FIFO)
              </div>
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2">Instrument</th>
                    <th className="py-1 pr-2">Class</th>
                    <th className="py-1 pr-2 text-right">Qty</th>
                    <th className="py-1 pr-2 text-right">Avg Entry</th>
                    <th className="py-1 text-right">Notional</th>
                  </tr>
                </thead>
                <tbody>
                  {persona.openHoldings.map((h) => (
                    <tr
                      key={h.position.id}
                      className="border-t border-border font-mono"
                    >
                      <td className="py-1.5 pr-2 font-medium">
                        {h.position.instrument}
                      </td>
                      <td className="py-1.5 pr-2">
                        <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                          {h.instrument.assetClass}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 text-right tnum">
                        {h.position.qtyOpen}
                      </td>
                      <td className="py-1.5 pr-2 text-right tnum">
                        {h.instrument.assetClass === "forex"
                          ? h.position.avgEntry.toFixed(4)
                          : h.position.avgEntry.toFixed(2)}
                      </td>
                      <td className="py-1.5 text-right tnum">
                        {fmtCurrency(h.notionalValue, h.instrument.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mb-4 rounded bg-surface-raised p-2.5 text-xs text-muted-foreground">
              Account is currently flat (0 open positions). Switch to{" "}
              <strong>Maya Chen</strong> or <strong>Jordan Patel</strong> in the
              sidebar to inspect live equities, options, ETF, and FX holdings.
            </p>
          )}

          <div className="space-y-1.5">
            <div className="font-mono text-[11px] uppercase text-muted-foreground">
              Closed Trades by Asset Class
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {assetBreakdown.map(([ac, data]) => (
                <div
                  key={ac}
                  className="rounded border border-border bg-surface-raised p-2.5"
                >
                  <div className="font-mono text-[10px] uppercase text-muted-foreground">
                    {ac} ({data.trades})
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-semibold tnum ${
                      data.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(data.netPnl, currency, { signed: true })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {persona.trades.some((t) => t.instrument.endsWith("@FX")) ? (
            <div className="mt-3 rounded border border-border bg-surface-raised p-2.5 font-mono text-xs">
              <span className="text-muted-foreground">FX Pip Ledger: </span>
              {persona.trades
                .filter((t) => t.instrument.endsWith("@FX"))
                .slice(0, 3)
                .map((t) => {
                  const pair = t.instrument.replace("@FX", "");
                  const dist = pipDistance(t.entryPrice, t.exitPrice, pair);
                  const signed =
                    dist === null
                      ? null
                      : t.direction === "long"
                        ? t.exitPrice >= t.entryPrice
                          ? dist
                          : -dist
                        : t.exitPrice <= t.entryPrice
                          ? dist
                          : -dist;
                  return (
                    <span
                      key={t.id}
                      className={`mr-3 tnum ${
                        (signed ?? 0) >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {pair}:{" "}
                      {signed !== null
                        ? `${signed > 0 ? "+" : ""}${signed.toFixed(1)} pips`
                        : "—"}
                    </span>
                  );
                })}
            </div>
          ) : null}
        </div>

        {/* Multi-Currency Cash Ledger */}
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">
                Cash Flows & Dividends (Per-Currency)
              </h2>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              Never summed across currencies
            </span>
          </div>

          <div className="space-y-4">
            {persona.cashByCurrency.map((group) => (
              <div
                key={group.currency}
                className="space-y-2 rounded border border-border bg-surface-raised p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold uppercase text-primary">
                    {group.currency} Sleeve
                  </span>
                  <span className="font-mono text-xs tnum">
                    Net Flows:{" "}
                    <strong>{fmtCurrency(group.netCashFlow, group.currency)}</strong>
                    {group.dividends > 0 ? (
                      <span className="ml-2 text-up">
                        Divs {fmtCurrency(group.dividends, group.currency)}
                      </span>
                    ) : null}
                  </span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="py-1 pr-2">Date</th>
                      <th className="py-1 pr-2">Note</th>
                      <th className="py-1 pr-2 text-right">Amount</th>
                      <th className="py-1 text-right">Running</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.ledger.slice(0, 6).map((row) => (
                      <tr
                        key={row.movement.id}
                        className="border-t border-border font-mono"
                      >
                        <td className="py-1 pr-2 text-muted-foreground">
                          {row.movement.ts.toISOString().slice(0, 10)}
                        </td>
                        <td className="py-1 pr-2 font-sans text-foreground/90">
                          {row.movement.note}
                        </td>
                        <td
                          className={`py-1 pr-2 text-right tnum ${
                            row.movement.amount >= 0 ? "text-up" : "text-down"
                          }`}
                        >
                          {fmtCurrency(row.movement.amount, group.currency, {
                            signed: true,
                          })}
                        </td>
                        <td className="py-1 text-right text-muted-foreground tnum">
                          {fmtCurrency(row.runningBalance, group.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
