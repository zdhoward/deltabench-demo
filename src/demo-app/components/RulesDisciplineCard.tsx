import { useMemo, useState } from "react";
import { Award, CheckCircle2, ShieldAlert } from "lucide-react";
import { replayCompliance } from "../../rules/replay.js";
import type { Rule } from "../../rules/engine.js";
import { computeDisciplineScore } from "../../discipline/score.js";
import { fmtCurrency } from "../format-money.js";
import { LearnCallout } from "./LearnCallout.js";
import type { ComputedPersonaState, ReceiptsSelection } from "../types.js";

export function RulesDisciplineCard({
  persona,
  learnMode,
  onInspectReceipts,
}: {
  persona: ComputedPersonaState;
  learnMode: boolean;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const currency = persona.meta.account.currency;

  const [maxTradesEnabled, setMaxTradesEnabled] = useState(true);
  const [maxTradesLimit, setMaxTradesLimit] = useState(3);
  const [maxLossEnabled, setMaxLossEnabled] = useState(true);
  const [maxLossLimit, setMaxLossLimit] = useState(
    persona.meta.account.kind === "prop" ? 600 : 1200,
  );
  const [cooldownEnabled, setCooldownEnabled] = useState(true);
  const [cooldownMins, setCooldownMins] = useState(10);
  const [maxOpenEnabled, setMaxOpenEnabled] = useState(true);
  const [maxOpenLimit, setMaxOpenLimit] = useState(
    persona.meta.account.kind === "prop" ? 2 : 5,
  );

  const { compliance, discipline, violatingIds } = useMemo(() => {
    const rules: Rule[] = [
      {
        id: "max-trades",
        kind: "max_trades_per_day",
        severity: "hard",
        weight: 1,
        params: { maxTrades: maxTradesLimit },
        enabled: maxTradesEnabled,
      },
      {
        id: "max-daily-loss",
        kind: "max_daily_loss",
        severity: "hard",
        weight: 1,
        params: { maxLoss: maxLossLimit },
        enabled: maxLossEnabled,
      },
      {
        id: "post-loss-cooldown",
        kind: "cooldown_after_losses",
        severity: "hard",
        weight: 1,
        params: { losses: 1, minutes: cooldownMins },
        enabled: cooldownEnabled,
      },
      {
        id: "max-open-positions",
        kind: "max_open_positions",
        severity: "soft",
        weight: 1,
        params: { maxPositions: maxOpenLimit },
        enabled: maxOpenEnabled,
      },
    ];

    const orderedTrades = [...persona.trades].sort(
      (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),
    );
    const posWindows = persona.positions.map((p) => ({
      openedAt: p.openedAt,
      closedAt: p.closedAt,
    }));

    const comp = replayCompliance(
      rules,
      orderedTrades,
      posWindows,
      persona.meta.account.timeZone,
    );

    const journalDays = new Set(persona.journal.map((j) => j.localDate)).size;
    const totalDays = Math.max(persona.calendarDays.length, 1);
    const taggedCount = persona.trades.filter(
      (t) => (persona.tradeTags.get(t.id)?.length ?? 0) > 0,
    ).length;

    const qtys = persona.trades.map((t) => t.qty);
    let sizeVariation: number | null = null;
    if (qtys.length >= 2) {
      const mean = qtys.reduce((s, q) => s + q, 0) / qtys.length;
      if (mean > 0) {
        const variance =
          qtys.reduce((s, q) => s + (q - mean) ** 2, 0) / qtys.length;
        sizeVariation = Math.sqrt(variance) / mean;
      }
    }

    const lossBreaches = comp.rows.filter((r) =>
      r.verdicts.some(
        (v) => v.kind === "max_daily_loss" && v.outcome === "violation",
      ),
    ).length;

    const disc = computeDisciplineScore({
      daysJournaled: journalDays,
      totalDays,
      debriefsCompleted: Math.min(persona.journal.length, 20),
      tradesTagged: taggedCount,
      totalTrades: persona.trades.length,
      rulesCompliantTrades: comp.compliantTrades,
      rulesBrokenTrades: comp.violatingTrades,
      journalingStreak: Math.min(journalDays, 14),
      dailyLossBreaches: Math.min(lossBreaches, 4),
      afterLossExpectancy:
        persona.behavioral.afterLoss.afterLoss.stats.expectancyDollars,
      restExpectancy: persona.behavioral.afterLoss.rest.stats.expectancyDollars,
      maxDrawdownFrac: persona.drawdown.maxDrawdown,
      sizeVariation,
    });

    const vIds = comp.rows
      .filter((r) => r.worst === "violation")
      .map((r) => r.tradeId);

    return { compliance: comp, discipline: disc, violatingIds: vIds };
  }, [
    persona,
    maxTradesEnabled,
    maxTradesLimit,
    maxLossEnabled,
    maxLossLimit,
    cooldownEnabled,
    cooldownMins,
    maxOpenEnabled,
    maxOpenLimit,
  ]);

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Award className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">
            Historical Rule Replay &amp; Discipline Rank
          </h2>
          <span className="rounded bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
            Hypothetical replay · separate from daily plan
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="rounded border border-primary/50 bg-primary/15 px-2.5 py-0.5 font-semibold text-primary">
            Rank {discipline.rank.level}: {discipline.rank.name}
          </span>
          <span className="text-muted-foreground tnum">
            {discipline.points} pts
            {discipline.rank.nextThreshold
              ? ` / ${discipline.rank.nextThreshold}`
              : ""}
          </span>
        </div>
      </div>

      <LearnCallout
        show={learnMode}
        title="Why Discipline Points reward process, not lucky profits"
        body="Winning while breaking your rules builds dangerous habits; losing a small planned stop while following your plan is good trading. Toggle the rules below to see how your actual P&L splits between compliant trades and rule-breaking trades."
      />

      {/* Interactive Rule Toggles */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center justify-between gap-2 rounded border border-border bg-surface-raised px-3 py-2 text-xs">
          <label htmlFor="rule-max-trades" className="flex cursor-pointer items-center gap-2">
            <input
              id="rule-max-trades"
              type="checkbox"
              checked={maxTradesEnabled}
              onChange={(e) => setMaxTradesEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>Max trades / day</span>
          </label>
          <input
            aria-label="Max trades per day limit"
            type="number"
            min={1}
            max={12}
            value={maxTradesLimit}
            onChange={(e) =>
              setMaxTradesLimit(Math.max(1, Math.min(12, Number(e.target.value) || 3)))
            }
            className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-2 rounded border border-border bg-surface-raised px-3 py-2 text-xs">
          <label htmlFor="rule-max-loss" className="flex cursor-pointer items-center gap-2">
            <input
              id="rule-max-loss"
              type="checkbox"
              checked={maxLossEnabled}
              onChange={(e) => setMaxLossEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>Daily loss cap</span>
          </label>
          <input
            aria-label="Daily loss limit"
            type="number"
            min={100}
            step={100}
            value={maxLossLimit}
            onChange={(e) =>
              setMaxLossLimit(Math.max(100, Number(e.target.value) || 600))
            }
            className="w-16 rounded border border-input bg-background px-1.5 py-0.5 text-right font-mono text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-2 rounded border border-border bg-surface-raised px-3 py-2 text-xs">
          <label htmlFor="rule-cooldown" className="flex cursor-pointer items-center gap-2">
            <input
              id="rule-cooldown"
              type="checkbox"
              checked={cooldownEnabled}
              onChange={(e) => setCooldownEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>Post-loss cooldown (m)</span>
          </label>
          <input
            aria-label="Cooldown minutes after loss"
            type="number"
            min={2}
            max={60}
            value={cooldownMins}
            onChange={(e) =>
              setCooldownMins(Math.max(2, Math.min(60, Number(e.target.value) || 10)))
            }
            className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-2 rounded border border-border bg-surface-raised px-3 py-2 text-xs">
          <label htmlFor="rule-max-open" className="flex cursor-pointer items-center gap-2">
            <input
              id="rule-max-open"
              type="checkbox"
              checked={maxOpenEnabled}
              onChange={(e) => setMaxOpenEnabled(e.target.checked)}
              className="accent-primary"
            />
            <span>Max open positions</span>
          </label>
          <input
            aria-label="Max open positions limit"
            type="number"
            min={1}
            max={15}
            value={maxOpenLimit}
            onChange={(e) =>
              setMaxOpenLimit(Math.max(1, Math.min(15, Number(e.target.value) || 2)))
            }
            className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs"
          />
        </div>
      </div>

      {/* Rules Followed vs Rules Broken + 5-Dimension Discipline Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded border border-border bg-surface-raised p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              Compliance Replay ({compliance.compliancePct.toFixed(1)}% followed)
            </span>
            {violatingIds.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  onInspectReceipts({
                    title: "Rule-Breaking Trades",
                    subtitle: `${violatingIds.length} trades that violated one or more enabled rules`,
                    tradeIds: violatingIds,
                  })
                }
                className="cursor-pointer font-mono text-[11px] text-primary hover:underline"
              >
                Inspect {violatingIds.length} Violations →
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded border border-up/30 bg-up/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-up">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Rules Followed ({compliance.compliantTrades})
              </div>
              <div
                className={`mt-1 font-mono text-lg font-semibold tnum ${
                  compliance.pnlCompliant >= 0 ? "text-up" : "text-down"
                }`}
              >
                {fmtCurrency(compliance.pnlCompliant, currency, { signed: true })}
              </div>
            </div>

            <div className="rounded border border-down/30 bg-down/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-down">
                <ShieldAlert className="h-3.5 w-3.5" />
                Rules Broken ({compliance.violatingTrades})
              </div>
              <div
                className={`mt-1 font-mono text-lg font-semibold tnum ${
                  compliance.pnlViolating >= 0 ? "text-up" : "text-down"
                }`}
              >
                {fmtCurrency(compliance.pnlViolating, currency, { signed: true })}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
              <span>Rank Progress → {discipline.rank.nextThreshold ? `Next tier (${discipline.rank.nextThreshold} pts)` : "Max Rank"}</span>
              <span>{Math.round(discipline.rank.progress * 100)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-background">
              <div
                className="h-full bg-primary"
                style={{ width: `${Math.round(discipline.rank.progress * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* 5-Dimension Discipline Radar Bars */}
        <div className="space-y-2 rounded border border-border bg-surface-raised p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              Composite Discipline Score
            </span>
            <span className="font-mono text-lg font-semibold text-primary tnum">
              {discipline.score} / 100
            </span>
          </div>
          <div className="space-y-2">
            {discipline.radar.map((dim) => (
              <div key={dim.key} className="space-y-0.5">
                <div className="flex justify-between font-mono text-[11px]">
                  <span className="text-muted-foreground">{dim.label}</span>
                  <span className="tnum">{dim.score}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-background">
                  <div
                    className={`h-full ${
                      dim.score >= 70
                        ? "bg-up"
                        : dim.score >= 45
                          ? "bg-primary"
                          : "bg-warning"
                    }`}
                    style={{ width: `${dim.score}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
