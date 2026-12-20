import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Gauge,
  Repeat,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { computeStats, realizedEquityCurve } from "../../metrics/catalog.js";
import { buildExplorer } from "../../metrics/dimensions.js";
import { calendarByLocalMonth } from "../../metrics/local-calendar.js";
import { bucketBySession, sessionForEntry } from "../../metrics/sessions.js";
import { tagFamily } from "../../taxonomy/tags.js";
import { fmtCurrency } from "../format-money.js";
import { validateNumericClaims } from "../numeric-validator.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { LearnCallout } from "../components/LearnCallout.js";
import { RulesDisciplineCard } from "../components/RulesDisciplineCard.js";
import { ReportExplorer } from "../components/ReportExplorer.js";
import { AskPanel } from "../components/AskPanel.js";
import { StrategyTable } from "../components/StrategyTable.js";
import { ShareButton } from "../components/ShareButton.js";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import { habitCard } from "../share/card-model.js";
import { askAnswers } from "../report/ask.js";
import { explorerRows, strategyRows } from "../report/explorer-rows.js";
import type {
  ComputedPersonaState,
  PaletteId,
  ReceiptsSelection,
} from "../types.js";

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

export function HabitReportView({
  persona,
  palette,
  learnMode,
  onInspectReceipts,
  setups,
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
  learnMode: boolean;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
  setups: PlaybookSetup[];
}) {
  const currency = persona.meta.account.currency;
  const { tagPerf, mistakes, conviction, revenge, afterLoss, escalations, tilt } =
    persona.behavioral;

  const defaultExcluded = useMemo(
    () =>
      mistakes
        .filter((m) => m.totalCost < 0)
        .slice(0, 2)
        .map((m) => m.tag),
    [mistakes],
  );
  const [excludedTags, setExcludedTags] = useState<string[]>(defaultExcluded);
  const [injectHallucination, setInjectHallucination] = useState(false);

  function toggleExcluded(tag: string) {
    setExcludedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function tradeIdsForTag(tag: string): string[] {
    return persona.trades
      .filter((t) => (persona.tradeTags.get(t.id) ?? []).includes(tag))
      .map((t) => t.id);
  }

  const explorer = useMemo(() => buildExplorer(explorerRows(persona, setups)), [persona, setups]);
  const strategies = useMemo(() => strategyRows(persona, setups), [persona, setups]);
  const answers = useMemo(
    () =>
      askAnswers({
        currency,
        tagCells: tagPerf.cells,
        mistakes,
        conviction,
        strategies,
        sessions: bucketBySession(persona.trades),
        months: calendarByLocalMonth(persona.calendarDays),
        tradeIdsForTag: (tag) =>
          persona.trades
            .filter((t) => (persona.tradeTags.get(t.id) ?? []).includes(tag))
            .map((t) => t.id),
        tradeIdsForSession: (session) =>
          persona.trades.filter((t) => sessionForEntry(t.entryTs) === session).map((t) => t.id),
        tradeIdsForMonth: (month) =>
          persona.trades
            .filter((t) => persona.tradeLocalDates.get(t.id)?.startsWith(month) ?? false)
            .map((t) => t.id),
      }),
    [persona, currency, tagPerf, mistakes, conviction, strategies],
  );

  // Interactive What-If Mistake Elimination Simulator
  const simulator = useMemo(() => {
    const removedIds: string[] = [];
    const kept = persona.trades.filter((t) => {
      const tags = persona.tradeTags.get(t.id) ?? [];
      if (excludedTags.some((ex) => tags.includes(ex))) {
        removedIds.push(t.id);
        return false;
      }
      return true;
    });
    const simStats = computeStats(kept);
    const simCurve = realizedEquityCurve(
      kept,
      [],
      persona.meta.account.startingBalance,
    ).map((pt) => ({ ts: pt.ts.toISOString(), equity: pt.equity }));
    const actualCurve = persona.equityCurve.map((pt) => ({
      ts: pt.ts.toISOString(),
      equity: pt.equity,
    }));
    return {
      removedIds,
      simStats,
      simCurve,
      actualCurve,
      pnlDelta: simStats.netPnl - persona.stats.netPnl,
    };
  }, [persona, excludedTags]);

  // Deterministic Context Pack + Live validateNumericClaims AI Guardrail Playground
  const guardrailDemo = useMemo(() => {
    const topMistake = mistakes[0];
    const pack = {
      kind: "behavioral_habit_pack_v1",
      account: persona.meta.account.name,
      closedTrades: persona.stats.count,
      netPnl: Number(persona.stats.netPnl.toFixed(2)),
      winRatePct: Number(((persona.stats.winRate ?? 0) * 100).toFixed(1)),
      profitFactor: Number((persona.stats.profitFactor ?? 0).toFixed(2)),
      tiltScore: Number(tilt.score.toFixed(0)),
      topMistake: topMistake
        ? {
            tag: topMistake.tag,
            occurrences: topMistake.occurrences,
            totalCost: Number(topMistake.totalCost.toFixed(2)),
          }
        : null,
      provenanceTradeIds: topMistake ? tradeIdsForTag(topMistake.tag).slice(0, 4) : [],
    };

    const allowlist: number[] = [
      pack.closedTrades,
      pack.netPnl,
      pack.winRatePct,
      pack.profitFactor,
      pack.tiltScore,
    ];
    if (pack.topMistake) {
      allowlist.push(pack.topMistake.occurrences, pack.topMistake.totalCost);
    }

    const groundedNarrative = pack.topMistake
      ? `Across ${pack.closedTrades} closed trades, net realized P&L is ${fmtCurrency(pack.netPnl, currency, { signed: true })} with a ${pack.winRatePct}% win rate and ${pack.profitFactor} profit factor (heuristic tilt score ${pack.tiltScore}). Trades tagged "${pack.topMistake.tag}" (${pack.topMistake.occurrences} occurrences) accounted for ${fmtCurrency(pack.topMistake.totalCost, currency, { signed: true })}. Statistics on past trades only — not investment advice.`
      : `Across ${pack.closedTrades} closed trades, net realized P&L is ${fmtCurrency(pack.netPnl, currency, { signed: true })} with a ${pack.winRatePct}% win rate and ${pack.profitFactor} profit factor. Statistics on past trades only — not investment advice.`;

    // Simulated LLM hallucination: subtly fabricates inflated P&L and win rate
    const hallucinatedWinRate = Number(Math.min(94.5, pack.winRatePct + 14.8).toFixed(1));
    const hallucinatedPnl = Number((pack.netPnl + 3450).toFixed(2));
    const tamperedNarrative = groundedNarrative
      .replace(`${pack.winRatePct}%`, `${hallucinatedWinRate}%`)
      .replace(
        fmtCurrency(pack.netPnl, currency, { signed: true }),
        fmtCurrency(hallucinatedPnl, currency, { signed: true }),
      );

    const activeText = injectHallucination ? tamperedNarrative : groundedNarrative;
    const validation = validateNumericClaims(activeText, allowlist);
    return { pack, activeText, validation };
  }, [persona, mistakes, tilt.score, currency, injectHallucination]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Behavioral Habit Report
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Mechanically derived from {persona.trades.length} closed trades and{" "}
            {persona.journal.length} structured journal entries. Click any row to
            open its source-trade receipts.
          </p>
        </div>
        <span className="rounded border border-warning/40 bg-warning/10 px-2.5 py-1 font-mono text-[11px] text-warning">
          Heuristic analysis — not a diagnosis · min-N guardrails active
        </span>
      </div>

      <LearnCallout
        show={learnMode}
        title="Turn recurring leaks into measurable fixes"
        body="Most traders don't lack a strategy — they leak money through 1 or 2 emotional habits (revenge trading after a loss, sizing up on tilt, or chasing entries). Toggle mistake tags in the What-If simulator or adjust your personal trading rules below to see the exact dollar impact."
      />

      {/* Interactive What-If Mistake Simulator */}
      <div className="rounded border border-primary/40 bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Interactive What-If Mistake Elimination Simulator
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {simulator.removedIds.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  onInspectReceipts({
                    title: `Simulated Excluded Trades (${excludedTags.join(", ")})`,
                    subtitle: `${simulator.removedIds.length} source trades excluded in the What-If curve`,
                    tradeIds: simulator.removedIds,
                  })
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-2.5 py-1 font-mono text-xs text-primary hover:border-primary"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                Inspect {simulator.removedIds.length} Excluded Trades
              </button>
            ) : null}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          {mistakes.map((m) => {
            const checked = excludedTags.includes(m.tag);
            return (
              <button
                key={m.tag}
                type="button"
                onClick={() => toggleExcluded(m.tag)}
                className={`cursor-pointer rounded border px-2.5 py-1 font-mono text-xs transition-colors ${
                  checked
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                }`}
              >
                {checked ? "✓ Skip " : "+ Skip "}
                {m.tag} ({m.occurrences} · {fmtCurrency(m.totalCost, currency, { signed: true })})
              </button>
            );
          })}
        </div>

        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="text-[11px] text-muted-foreground">Actual Net P&L</div>
            <div className="font-mono text-base font-semibold tnum">
              {fmtCurrency(persona.stats.netPnl, currency, { signed: true })}
            </div>
          </div>
          <div className="rounded border border-primary/40 bg-primary/5 p-2.5">
            <div className="text-[11px] text-primary">Simulated Without Selected</div>
            <div
              className={`font-mono text-base font-semibold tnum ${
                simulator.simStats.netPnl >= 0 ? "text-up" : "text-down"
              }`}
            >
              {fmtCurrency(simulator.simStats.netPnl, currency, { signed: true })}
            </div>
          </div>
          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="text-[11px] text-muted-foreground">P&L Improvement</div>
            <div
              className={`font-mono text-base font-semibold tnum ${
                simulator.pnlDelta >= 0 ? "text-up" : "text-down"
              }`}
            >
              {fmtCurrency(simulator.pnlDelta, currency, { signed: true })}
            </div>
          </div>
          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="text-[11px] text-muted-foreground">Win Rate Shift</div>
            <div className="font-mono text-base font-semibold tnum">
              {pct(persona.stats.winRate)} →{" "}
              <span className="text-up">{pct(simulator.simStats.winRate)}</span>
            </div>
          </div>
        </div>

        <EquityCurveChart
          equity={simulator.actualCurve}
          baseline={persona.meta.account.startingBalance}
          benchmark={simulator.removedIds.length > 0 ? simulator.simCurve : undefined}
          benchmarkAccent="primary"
          palette={palette}
          height={185}
        />
      </div>

      {/* Personal Trading Rules, Compliance Replay & Discipline Rank */}
      <RulesDisciplineCard
        persona={persona}
        learnMode={learnMode}
        onInspectReceipts={onInspectReceipts}
      />

      {/* AI Coaching Summary (raw context pack and guardrail demo) */}
      <div className="space-y-3 rounded border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {guardrailDemo.validation.valid ? (
              <ShieldCheck className="h-4 w-4 text-up" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-down" aria-hidden="true" />
            )}
            <h2 className="text-base font-semibold">AI Coaching Summary</h2>
          </div>
          {guardrailDemo.validation.valid ? (
            <span className="inline-flex items-center gap-1 rounded bg-up/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-up">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {guardrailDemo.validation.checkedCount} numeric claims matched source values
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded bg-down/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-down">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              REJECTED BY VALIDATOR ({guardrailDemo.validation.violations.length} ungrounded)
            </span>
          )}
        </div>

        <p className="rounded border border-border bg-surface-raised p-3 text-sm leading-relaxed text-foreground">
          {guardrailDemo.activeText}
        </p>

        {!guardrailDemo.validation.valid ? (
          <div className="space-y-1 rounded border border-down/50 bg-down/15 p-2.5 font-mono text-xs text-down">
            <div className="font-semibold">
              Blocked before display — ungrounded numeric claims detected:
            </div>
            {guardrailDemo.validation.violations.map((v, i) => (
              <div key={i} className="text-[11px]">
                • {v.reason}
              </div>
            ))}
          </div>
        ) : null}

        <details className="rounded border border-border bg-surface-raised p-3">
          <summary className="flex cursor-pointer items-center justify-between gap-2 font-mono text-xs text-muted-foreground hover:text-foreground">
            <span>Technical Audit: Inspect Context Pack JSON &amp; Test Guardrail</span>
            <span className="text-[10px]">Optional inspection</span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-muted-foreground">
                Every numeric figure in the narrative is checked against this deterministic allowlist:
              </span>
              <button
                type="button"
                onClick={() => setInjectHallucination((v) => !v)}
                className={`cursor-pointer rounded border px-3 py-1 font-mono text-xs font-medium transition-colors ${
                  injectHallucination
                    ? "border-up bg-up/15 text-up"
                    : "border-down/60 bg-down/10 text-down hover:bg-down/20"
                }`}
              >
                {injectHallucination
                  ? "Restore Verified Summary"
                  : "Simulate Bad AI Output (Test Guardrail)"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground/90">
              {JSON.stringify(guardrailDemo.pack, null, 2)}
            </pre>
          </div>
        </details>
      </div>

      {/* Top Heuristic Summary Row */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Tilt Score (0–100)</span>
            <Gauge className="h-3.5 w-3.5 text-warning" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold tnum ${
                tilt.score >= 50
                  ? "text-down"
                  : tilt.score >= 25
                    ? "text-warning"
                    : "text-up"
              }`}
            >
              {tilt.score.toFixed(0)}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              heuristic · not a diagnosis
            </span>
          </div>
          <div className="mt-2 space-y-0.5 font-mono text-[11px] text-muted-foreground tnum">
            <div>
              revenge {tilt.revengeComponent.toFixed(0)} · escalation{" "}
              {tilt.escalationComponent.toFixed(0)}
            </div>
            <div>
              after-loss {tilt.afterLossComponent.toFixed(0)} · mistakes{" "}
              {tilt.mistakeComponent.toFixed(0)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onInspectReceipts({
              title: "Revenge-Window Entries",
              subtitle:
                "Entries taken within 10 minutes of a prior loss with size-up (≥1.25×) or revenge-trade tag",
              tradeIds: revenge.map((r) => r.tradeId),
            })
          }
          className="cursor-pointer rounded border border-border bg-card p-4 text-left hover:border-primary"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Revenge Flags (&lt;10m post-loss)</span>
            <Repeat className="h-3.5 w-3.5 text-down" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tnum">
            {revenge.length}
          </div>
          <div className="mt-2 font-mono text-[11px] text-muted-foreground">
            {revenge.filter((r) => r.flagged).length} confirmed ·{" "}
            {revenge.filter((r) => r.watch).length} watch · click for receipts
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onInspectReceipts({
              title: "Size Escalation Trades",
              subtitle:
                "Entries sized ≥1.5× rolling 20-trade same-instrument median",
              tradeIds: escalations.escalations.map((e) => e.tradeId),
            })
          }
          className="cursor-pointer rounded border border-border bg-card p-4 text-left hover:border-primary"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Size Escalations (≥1.5× median)</span>
            <Scale className="h-3.5 w-3.5 text-warning" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tnum">
              {escalations.escalations.length}
            </span>
            {escalations.patternAlert ? (
              <span className="rounded bg-down/15 px-1.5 py-0.5 font-mono text-[10px] text-down">
                pattern alert
              </span>
            ) : null}
          </div>
          <div className="mt-2 font-mono text-[11px] text-muted-foreground">
            click to inspect escalated source trades
          </div>
        </button>

        <div className="rounded border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>After-Loss Split (&lt;60m)</span>
            <AlertTriangle className="h-3.5 w-3.5 text-primary" />
          </div>
          <div className="mt-2 space-y-1 font-mono text-xs tnum">
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                &lt;60m after loss (N={afterLoss.afterLoss.n})
              </span>
              <span
                className={
                  afterLoss.afterLoss.stats.netPnl >= 0 ? "text-up" : "text-down"
                }
              >
                {fmtCurrency(afterLoss.afterLoss.stats.netPnl, currency, {
                  signed: true,
                })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                All other trades (N={afterLoss.rest.n})
              </span>
              <span
                className={
                  afterLoss.rest.stats.netPnl >= 0 ? "text-up" : "text-down"
                }
              >
                {fmtCurrency(afterLoss.rest.stats.netPnl, currency, {
                  signed: true,
                })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mistake-Cost Table */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            Mistake-Cost Ledger (Ranked by Dollar Drag)
          </h2>
          <span className="font-mono text-xs text-muted-foreground">
            Click any row to open trade receipts
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3">Mistake Tag</th>
                <th scope="col" className="py-2 pr-3 text-right">Occurrences</th>
                <th scope="col" className="py-2 pr-3 text-right">Total Cost</th>
                <th scope="col" className="py-2 pr-3 text-right">Cost / Trade</th>
                <th scope="col" className="py-2 pr-3 text-right">% of Gross Losses</th>
                <th scope="col" className="py-2 pr-3 text-right">Receipts</th>
                <th scope="col" className="py-2 text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {mistakes.map((row) => (
                <tr
                  key={row.tag}
                  className="border-t border-border hover:bg-accent/40"
                >
                  <td className="py-2 pr-3 font-mono font-medium text-down">
                    {row.tag}
                    {row.occurrences < 10 ? (
                      <span className="ml-2 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning">
                        low sample
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono tnum">
                    {row.occurrences}
                  </td>
                  <td
                    className={`py-2 pr-3 text-right font-mono font-semibold tnum ${
                      row.totalCost >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(row.totalCost, currency, { signed: true })}
                  </td>
                  <td
                    className={`py-2 pr-3 text-right font-mono tnum ${
                      row.costPerOccurrence >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(row.costPerOccurrence, currency, { signed: true })}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-muted-foreground tnum">
                    {row.pctOfGrossLosses !== null
                      ? `${row.pctOfGrossLosses.toFixed(1)}%`
                      : "—"}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        onInspectReceipts({
                          title: `Mistake Tag: ${row.tag}`,
                          subtitle: `${row.occurrences} source trades · total impact ${fmtCurrency(row.totalCost, currency, { signed: true })}`,
                          tradeIds: tradeIdsForTag(row.tag),
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-primary hover:border-primary"
                    >
                      <FileCheck2 className="h-3 w-3" aria-hidden="true" />
                      Inspect ({row.occurrences})
                    </button>
                  </td>
                  <td className="py-2 text-right">
                    <ShareButton
                      label={`habit ${row.tag}`}
                      build={(opts) => habitCard(row, currency, opts)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AskPanel answers={answers} onInspectReceipts={onInspectReceipts} />

      <StrategyTable rows={strategies} currency={currency} onInspectReceipts={onInspectReceipts} />

      {/* Tag <-> Performance Table + Conviction */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded border border-border bg-card p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              Tag ↔ Performance & What-If Elimination
            </h2>
            <span className="font-mono text-[11px] text-muted-foreground">
              N&lt;3 pooled · N&lt;10 low sample
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3">Tag</th>
                  <th scope="col" className="py-2 pr-3 text-right">N</th>
                  <th scope="col" className="py-2 pr-3 text-right">Win Rate</th>
                  <th scope="col" className="py-2 pr-3 text-right">Net P&L</th>
                  <th scope="col" className="py-2 text-right">Exp / Trade</th>
                </tr>
              </thead>
              <tbody>
                {tagPerf.cells.map((cell) => {
                  const fam = tagFamily(cell.tag);
                  return (
                    <tr
                      key={cell.tag}
                      className="border-t border-border hover:bg-accent/40"
                    >
                      <td className="py-1.5 pr-3 font-mono font-medium">
                        <button
                          type="button"
                          onClick={() =>
                            onInspectReceipts({
                              title: `Tag Performance: ${cell.tag}`,
                              subtitle: `${cell.n} closed trades · win rate ${pct(cell.stats.winRate)} · net ${fmtCurrency(cell.stats.netPnl, currency, { signed: true })}`,
                              tradeIds: tradeIdsForTag(cell.tag),
                            })
                          }
                          className={`cursor-pointer hover:underline ${
                            fam === "mistake"
                              ? "text-down"
                              : fam === "discipline"
                                ? "text-up"
                                : "text-foreground"
                          }`}
                        >
                          {cell.tag}
                        </button>
                        {cell.lowSampleBadge ? (
                          <span className="ml-2 rounded bg-warning/15 px-1 py-0.5 text-[10px] text-warning">
                            low sample
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum">
                        {cell.n}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum">
                        {pct(cell.stats.winRate)}
                      </td>
                      <td
                        className={`py-1.5 pr-3 text-right font-mono font-semibold tnum ${
                          cell.stats.netPnl >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {fmtCurrency(cell.stats.netPnl, currency, { signed: true })}
                      </td>
                      <td className="py-1.5 text-right font-mono text-muted-foreground tnum">
                        {cell.stats.expectancyDollars === null
                          ? "—"
                          : fmtCurrency(cell.stats.expectancyDollars, currency, {
                              signed: true,
                            })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded border border-border bg-card p-4">
          <h2 className="mb-3 text-base font-semibold">Conviction Calibration</h2>
          <div className="space-y-2.5">
            {conviction.map((b) => (
              <div
                key={b.label}
                className="rounded border border-border bg-surface-raised p-3"
              >
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-muted-foreground">Conviction {b.label}</span>
                  <span className="text-[11px] text-muted-foreground">N={b.n}</span>
                </div>
                <div className="mt-1 font-mono text-lg font-semibold tnum">
                  {b.merged ? "pooled (<5)" : pct(b.winRate)}
                </div>
                {!b.merged && b.winRate !== null ? (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${(b.winRate * 100).toFixed(0)}%` }}
                    />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
      {explorer.map((section) => (
        <ReportExplorer
          key={section.currency}
          section={section}
          onInspectReceipts={onInspectReceipts}
        />
      ))}
    </section>
  );
}
