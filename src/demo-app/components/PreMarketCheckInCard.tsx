import { useState } from "react";
import { CheckCircle2, ClipboardList, ShieldCheck } from "lucide-react";
import { fmtCurrency } from "../format-money.js";

export interface SessionRiskPlan {
  checkedIn: boolean;
  sleepScore: number; // 1-5
  focusScore: number; // 1-5
  mood: "calm" | "focused" | "anxious" | "rushed";
  maxDailyLoss: number;
  maxTrades: number;
  perTradeRiskPct: number;
  planNote: string;
}

export function defaultSessionRiskPlan(
  accountKind: string,
  startingBalance: number,
): SessionRiskPlan {
  return {
    checkedIn: false,
    sleepScore: 4,
    focusScore: 4,
    mood: "calm",
    maxDailyLoss: accountKind === "prop" ? 600 : Math.round(startingBalance * 0.02),
    maxTrades: accountKind === "prop" ? 3 : 4,
    perTradeRiskPct: accountKind === "prop" ? 0.75 : 1.0,
    planNote: "",
  };
}

export function PreMarketCheckInCard({
  plan,
  currency,
  onChange,
  onOpenSizer,
}: {
  plan: SessionRiskPlan;
  currency: string;
  onChange: (next: SessionRiskPlan) => void;
  onOpenSizer: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const readinessScore = Math.round(((plan.sleepScore + plan.focusScore) / 10) * 100);
  const caution =
    plan.sleepScore <= 2 ||
    plan.focusScore <= 2 ||
    plan.mood === "anxious" ||
    plan.mood === "rushed";

  return (
    <div className="rounded border border-border bg-card p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {plan.checkedIn ? (
            <CheckCircle2 className="h-4 w-4 text-up" />
          ) : (
            <ClipboardList className="h-4 w-4 text-primary" />
          )}
          <span className="text-sm font-semibold">
            Daily Pre-Session Check-In &amp; Risk Budget
          </span>
          {plan.checkedIn ? (
            <span
              className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                caution
                  ? "bg-warning/20 text-warning"
                  : "bg-up/20 text-up"
              }`}
            >
              {caution
                ? `READY WITH CAUTION (${readinessScore}% · ${plan.mood})`
                : `LOCKED IN (${readinessScore}% · ${plan.mood})`}
            </span>
          ) : (
            <span className="rounded bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
              15-sec guardrail · syncs to Position Sizer
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-muted-foreground tnum">
            Max Loss {fmtCurrency(plan.maxDailyLoss, currency)} · {plan.maxTrades} trades ·{" "}
            {plan.perTradeRiskPct}%/trade
          </span>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
            className="cursor-pointer rounded border border-border bg-surface-raised px-2 py-0.5 text-foreground hover:border-primary"
          >
            {expanded ? "Hide" : plan.checkedIn ? "Edit Plan" : "Check In"}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="flex justify-between">
                <span>Sleep</span>
                <span className="font-mono text-foreground">{plan.sleepScore}/5</span>
              </span>
              <input
                type="range"
                min={1}
                max={5}
                value={plan.sleepScore}
                onChange={(e) =>
                  onChange({ ...plan, sleepScore: Number(e.target.value) })
                }
                className="w-full accent-primary"
              />
            </label>

            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="flex justify-between">
                <span>Focus</span>
                <span className="font-mono text-foreground">{plan.focusScore}/5</span>
              </span>
              <input
                type="range"
                min={1}
                max={5}
                value={plan.focusScore}
                onChange={(e) =>
                  onChange({ ...plan, focusScore: Number(e.target.value) })
                }
                className="w-full accent-primary"
              />
            </label>

            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Mindset</span>
              <select
                value={plan.mood}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    mood: e.target.value as SessionRiskPlan["mood"],
                  })
                }
                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              >
                <option value="calm">Calm &amp; Patient</option>
                <option value="focused">Focused</option>
                <option value="anxious">Anxious (Size Down)</option>
                <option value="rushed">Rushed (Caution)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Daily Loss Cap ({currency})</span>
              <input
                type="number"
                min={50}
                step={50}
                value={plan.maxDailyLoss}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    maxDailyLoss: Math.max(50, Number(e.target.value) || 500),
                  })
                }
                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>

            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Max Risk / Trade (%)</span>
              <input
                type="number"
                min={0.25}
                max={5}
                step={0.25}
                value={plan.perTradeRiskPct}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    perTradeRiskPct: Math.max(
                      0.25,
                      Math.min(5, Number(e.target.value) || 1),
                    ),
                  })
                }
                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={plan.planNote}
              onChange={(e) => onChange({ ...plan, planNote: e.target.value })}
              placeholder="One-line session rule (e.g., No entries in first 5 mins; stop after 2 losses)"
              className="min-w-[260px] flex-1 rounded border border-input bg-background px-2.5 py-1.5 text-xs"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenSizer}
                className="cursor-pointer rounded border border-border bg-surface-raised px-3 py-1.5 font-mono text-xs text-foreground hover:border-primary"
              >
                Open Position Sizer
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange({ ...plan, checkedIn: true });
                  setExpanded(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Lock In Session Budget
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
