/**
 * Prop pass/fail projection (v0.3 slice 07): deterministic
 * pass/fail math over the SHIPPED monitor semantics (v0.2-003).
 *
 * The monitor is the evaluator: every checkpoint in the replay is a
 * direct `propMonitor` call on the trades closed through that day —
 * drift between monitor and projector is impossible by construction
 * (proof contract: "no drift between monitor and projector").
 *
 * Honesty laws held:
 * - §47 no silent approximation: verdicts come ONLY from the given
 *   trajectory. No forward extrapolation, no invented trades. When
 *   the trajectory ends without a verdict, that is what is reported.
 * - Ambiguous prop-contract points are displayed as assumptions in
 *   the receipt, never silent (each one traces to a choice the
 *   shipped monitor already makes).
 * - §38/§56 posture extends: states stay facts (ok/approaching/
 *   breached); the projection adds only what the trajectory itself
 *   resolves — pass/fail at a date the trades determine.
 * - ADR 0002: every day is derived through localParts on the trade's
 *   exit timestamp in the account's timezone. No new calendar math.
 * - C4 per-currency: P&L is consumed exactly as the monitor consumes
 *   it — account/challenge currency, no conversion invented here.
 */
import {
  accountLocalDay,
  propMonitor,
  type PropConfigRules,
  type MonitorTrade,
  type GuardrailState,
} from "./prop.js";

/** Every ambiguity the projection had to settle to name a verdict.
 * Each assumption restates a choice the SHIPPED monitor already
 * makes — there are no new rule interpretations here (SPEC req 2). */
export const PROJECTION_ASSUMPTIONS: { id: string; assumption: string }[] = [
  {
    id: "verdict-requires",
    assumption:
      "A pass requires the profit target AND the minimum trading days to hold on the same day; neither alone ends the challenge (the monitor tracks them as independent facts).",
  },
  {
    id: "daily-loss-basis",
    assumption:
      "Daily loss is the realized net P&L of CLOSED trades bucketed per account-local day (ADR 0002); unrealized or intraday loss is not monitored, so a breach is first visible at the close that crosses it.",
  },
  {
    id: "drawdown-basis",
    assumption:
      "Drawdown is dollars below the reference on the realized closed-trade path only: starting balance (static) or peak realized equity (trailing).",
  },
  {
    id: "breach-timing",
    assumption:
      "Rules are evaluated at each trade close; the verdict date is the account-local day of the close that first puts a rule at or over its limit (guardrailState breached is >= limit).",
  },
  {
    id: "trading-day-basis",
    assumption:
      "A trading day is a distinct account-local day with at least one closed trade (ADR 0002), exactly as the monitor counts them.",
  },
  {
    id: "open-position-basis",
    assumption:
      "An open position's unrealized P&L is not a closed trade and is not consumed, exactly as the monitor ignores open risk; when the source is a backtest with an open-at-end position, it is recorded in the receipt as a fact, not folded into the verdict.",
  },
  {
    id: "currency-basis",
    assumption:
      "All P&L is consumed as challenge currency exactly as the monitor consumes account-currency P&L (C4); no conversion is invented — a backtest's P&L is consumed as-is and must already be in the challenge currency.",
  },
];

export type ProjectionStatus = "pass" | "fail" | "in_progress";

/** The single rule the evidence most directly implicates:
 * for a fail, the breached rule; for a pass, the condition satisfied
 * last (the one that completed the verdict); while in progress, the
 * pass condition still standing between the trajectory and a pass. */
export type BindingConstraint =
  | "daily-loss"
  | "drawdown"
  | "profit-target"
  | "trading-days-minimum";

/** Rule-by-rule status as the monitor derives it at the verdict day
 * (or the trajectory's end when no verdict is reached). */
export interface ProjectionRuleStatus {
  dailyLoss: {
    /** net P&L of the verdict/end day */
    dayNet: number;
    lossUsed: number;
    limit: number;
    state: GuardrailState;
  };
  drawdown: {
    drawdown: number;
    limit: number;
    type: "static" | "trailing";
    state: GuardrailState;
  };
  tradingDays: { count: number; minimum: number };
  profitTarget: { netPnl: number; target: number; met: boolean };
}

/** One replay checkpoint: the full monitor state evaluated on the
 * trades closed through this day (the no-drift surface). */
export interface ProjectionDay {
  /** account-local day (ADR 0002) */
  date: string;
  /** net P&L realized on this day (rounded as the monitor rounds) */
  dayNet: number;
  /** cumulative net P&L through this day */
  cumNetPnl: number;
  /** trading days through this day */
  dayCount: number;
  /** drawdown measure through this day */
  drawdown: number;
  dailyLossState: GuardrailState;
  drawdownState: GuardrailState;
  /** this day's monitor evaluation, verbatim */
  monitor: ReturnType<typeof propMonitor>;
}

export interface ProjectionReceipt {
  /** the exact rules the projection ran under (config echo) */
  config: PropConfigRules;
  /** provenance of the consumed trades */
  source: {
    type: "journal" | "backtest";
    accountId: string;
    accountName: string;
    currency: string;
    timeZone: string;
    /** the dated config record used (INSERT-only chain: configId + effectiveDate) */
    configId: string;
    configEffectiveDate: string;
    /** backtest provenance, when the source is a backtest run */
    backtestRunId?: string;
    /** when the source backtest ended with an open position, the fact is recorded, never folded in */
    openAtEndUnrealized?: number;
  };
  /** every assumption the projection settled, displayed — never silent */
  assumptions: { id: string; assumption: string }[];
}

export interface ChallengeProjection {
  status: ProjectionStatus;
  bindingConstraint: BindingConstraint;
  /** account-local day the trajectory resolves the challenge, when it does */
  verdictDate: string | null;
  /** rule-by-rule facts at the verdict day / trajectory end */
  rulesStatus: ProjectionRuleStatus;
  /** the replay itself — every checkpoint is a real monitor evaluation */
  dayByDay: ProjectionDay[];
  input: {
    tradeCount: number;
    tradingDayCount: number;
    firstDay: string | null;
    lastDay: string | null;
  };
  /** what remains between the trajectory and a pass (facts, only when unresolved) */
  remaining: { profit: number; tradingDays: number } | null;
  receipt: ProjectionReceipt;
}

/** Group closed trades into account-local days, in exit order —
 * the same ordering and bucketing the monitor uses internally. */
function tradesByDay(
  trades: MonitorTrade[],
  timeZone: string,): Map<string, MonitorTrade[]> {
  const ordered = [...trades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
  const byDay = new Map<string, MonitorTrade[]>();
  for (const t of ordered) {
    const day = accountLocalDay(t.exitTs, timeZone);
    const bucket = byDay.get(day);
    if (bucket) bucket.push(t);
    else byDay.set(day, [t]);
  }
  return byDay;
}

/**
 * Project pass/fail of a challenge trajectory deterministically.
 * Pure: same rules + trades + timezone → byte-identical output.
 *
 * The replay evaluates the SHIPPED monitor at every day boundary on
 * the trades closed through that day; the first boundary where a
 * rule breaches (fail) or both pass conditions hold (pass) is the
 * verdict. A trajectory that ends unresolved reports exactly that.
 */
export function projectChallenge(
  rules: PropConfigRules,
  trades: MonitorTrade[],
  source: Omit<ProjectionReceipt["source"], "openAtEndUnrealized"> & {
    openAtEndUnrealized?: number;
  },): ChallengeProjection {
  const byDay = tradesByDay(trades, source.timeZone);
  const days = [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1));

  const dayByDay: ProjectionDay[] = [];
  let status: ProjectionStatus = "in_progress";
  let bindingConstraint: BindingConstraint = "profit-target";
  let verdictDate: string | null = null;
  /** satisfied flags for the pass conditions, in the order the
   * trajectory satisfies them (the LAST to complete names the
   * binding constraint of a pass) */
  let targetMetDay: string | null = null;
  let daysMetDay: string | null = null;

  const prefix: MonitorTrade[] = [];
  for (const [day, dayTrades] of days) {
    prefix.push(...dayTrades);
    // the monitor sees "today" through the last close of the day —
    // deterministic from the inputs (ADR 0002: localParts of the
    // exit instant IS this day by bucketing)
    const now = dayTrades[dayTrades.length - 1]!.exitTs;
    const monitor = propMonitor(rules, prefix, source.timeZone, now);
    dayByDay.push({
      date: day,
      dayNet: monitor.dailyLoss.dayNet,
      cumNetPnl: monitor.netPnl,
      dayCount: monitor.tradingDays.count,
      drawdown: monitor.drawdown.drawdown,
      dailyLossState: monitor.dailyLoss.state,
      drawdownState: monitor.drawdown.state,
      monitor,
    });

    // pass conditions, tracked as the trajectory satisfies them
    if (targetMetDay === null && monitor.netPnl >= rules.profitTarget) {
      targetMetDay = day;
    }
    if (
      daysMetDay === null &&
      monitor.tradingDays.count >= rules.minTradingDays) {
      daysMetDay = day;
    }

    // fail verdict: first rule at/over its limit
    if (monitor.dailyLoss.state === "breached") {
      status = "fail";
      bindingConstraint = "daily-loss";
      verdictDate = day;
      break;
    }
    if (monitor.drawdown.state === "breached") {
      status = "fail";
      bindingConstraint = "drawdown";
      verdictDate = day;
      break;
    }
    // pass verdict: both conditions hold on the same day
    if (targetMetDay !== null && daysMetDay !== null) {
      status = "pass";
      bindingConstraint =
        targetMetDay > daysMetDay ? "profit-target" : "trading-days-minimum";
      verdictDate = day;
      break;
    }
  }

  const last = dayByDay[dayByDay.length - 1]?.monitor ?? null;

  // when unresolved, the binding constraint is the pass condition
  // still standing between the trajectory and a pass
  if (status === "in_progress") {
    bindingConstraint =
      targetMetDay === null ? "profit-target" : "trading-days-minimum";
  }

  const remaining =
    status === "in_progress"
      ? {
          profit: Math.max(0, rules.profitTarget - (last?.netPnl ?? 0)),
          tradingDays: Math.max(
            0,
            rules.minTradingDays - (last?.tradingDays.count ?? 0),),
        }
 : null;

  const receipt: ProjectionReceipt = {
    config: { ...rules },
    source: {
      type: source.type,
      accountId: source.accountId,
      accountName: source.accountName,
      currency: source.currency,
      timeZone: source.timeZone,
      configId: source.configId,
      configEffectiveDate: source.configEffectiveDate,
      ...(source.backtestRunId !== undefined
        ? { backtestRunId: source.backtestRunId }
 : {}),
      ...(source.openAtEndUnrealized !== undefined
        ? { openAtEndUnrealized: source.openAtEndUnrealized }
 : {}),
    },
    assumptions: PROJECTION_ASSUMPTIONS,
  };

  return {
    status,
    bindingConstraint,
    verdictDate,
    rulesStatus: {
      dailyLoss: {
        dayNet: last ? last.dailyLoss.dayNet : 0,
        lossUsed: last ? last.dailyLoss.lossUsed : 0,
        limit: rules.maxDailyLoss,
        state: last ? last.dailyLoss.state : "ok",
      },
      drawdown: {
        drawdown: last ? last.drawdown.drawdown : 0,
        limit: rules.maxDrawdown,
        type: rules.drawdownType,
        state: last ? last.drawdown.state : "ok",
      },
      tradingDays: {
        count: last ? last.tradingDays.count : 0,
        minimum: rules.minTradingDays,
      },
      profitTarget: {
        netPnl: last ? last.netPnl : 0,
        target: rules.profitTarget,
        met: targetMetDay !== null,
      },
    },
    dayByDay,
    input: {
      tradeCount: trades.length,
      tradingDayCount: days.length,
      firstDay: days[0]?.[0] ?? null,
      lastDay: days[days.length - 1]?.[0] ?? null,
    },
    remaining,
    receipt,
  };
}
