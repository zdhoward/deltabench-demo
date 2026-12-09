/**
 * Prop-firm guardrail monitors (v0.2-003): pure math over the
 * account's own trades in the active scope. Day math reuses the
 * dashboard calendar rule — every day is derived through localParts
 * on the trade's exit timestamp in the ACCOUNT's timezone (ADR 0002:
 * one day-derivation rule; futures sessions crossing midnight land
 * on the account-local day, never reinvented calendar math here).
 *
 * Honesty rules (§38/§56): states are OK / approaching (within 20% of
 * a limit) / breached — facts, never verdicts or advice. No pass/fail
 * projection (needs backtest math — v0.3), no payout tracking (v1-era).
 */
import { localParts } from "../lib/local-time.js";

export interface PropConfigRules {
  firmName: string;
  phase: "evaluation" | "funded";
  startingBalance: number;
  profitTarget: number;
  maxDailyLoss: number;
  drawdownType: "static" | "trailing";
  maxDrawdown: number;
  minTradingDays: number;
}

/** A closed trade as the monitor sees it. */
export interface MonitorTrade {
  /** realized P&L in the account's currency */
  netPnl: number;
  /** the UTC instant the trade closed — the day-bucketing instant,
   * exactly as the dashboard calendar derives it */
  exitTs: Date;
}

export type GuardrailState = "ok" | "approaching" | "breached";

export interface DailyLossMonitor {
  /** today's net P&L as derived on the account-local calendar */
  dayNet: number;
  /** loss used against the limit (0 when the day is net positive) */
  lossUsed: number;
  limit: number;
  state: GuardrailState;
}

export interface DrawdownMonitor {
  /** the configured measure: dollars below the reference (starting
   * balance for static, peak equity for trailing) */
  drawdown: number;
  limit: number;
  type: "static" | "trailing";
  state: GuardrailState;
}

export interface TradingDaysMonitor {
  count: number;
  minimum: number;
}

export interface PropMonitor {
  firmName: string;
  phase: "evaluation" | "funded";
  dailyLoss: DailyLossMonitor;
  drawdown: DrawdownMonitor;
  tradingDays: TradingDaysMonitor;
  /** profit target progress — a fact, not a verdict */
  netPnl: number;
  profitTarget: number;
}

/** Guardrail state from usage vs limit: breached at >= limit,
 * approaching within the last 20% of it. */
export function guardrailState(used: number, limit: number): GuardrailState {
  if (limit <= 0) return "ok";
  if (used >= limit) return "breached";
  if (used >= limit * 0.8) return "approaching";
  return "ok";
}

/** Distinct account-local trading days with at least one closed
 * trade, bucketed by the calendar rule (localParts on exitTs). */
export function tradingDays(
  trades: MonitorTrade[],
  timeZone: string,): Set<string> {
  const days = new Set<string>();
  for (const t of trades) {
    days.add(localParts(t.exitTs, timeZone).date);
  }
  return days;
}

/** The account-local date of an instant (ADR 0002 day rule). */
export function accountLocalDay(ts: Date, timeZone: string): string {
  return localParts(ts, timeZone).date;
}

/** Full guardrail state for one account, derived from its own closed
 * trades and the rules config active for the day being monitored. */
export function propMonitor(
  rules: PropConfigRules,
  trades: MonitorTrade[],
  timeZone: string,
  now: Date,): PropMonitor {
  const today = accountLocalDay(now, timeZone);

  // day P&L series by account-local calendar day (the dashboard
  // calendar rule: localParts on the trade's exitTs)
  const dayNet = new Map<string, number>();
  // equity path in trade order for drawdown
  let equity = rules.startingBalance;
  let peak = rules.startingBalance;
  let lowVsStart = 0;
  let lowVsPeak = 0;
  const ordered = [...trades].sort((a, b) => a.exitTs.getTime() - b.exitTs.getTime());
  for (const t of ordered) {
    const day = accountLocalDay(t.exitTs, timeZone);
    dayNet.set(day, (dayNet.get(day) ?? 0) + t.netPnl);
    equity += t.netPnl;
    if (equity > peak) peak = equity;
    lowVsStart = Math.max(lowVsStart, rules.startingBalance - equity);
    lowVsPeak = Math.max(lowVsPeak, peak - equity);
  }

  const todayNet = dayNet.get(today) ?? 0;
  const lossUsed = Math.max(0, -todayNet);

  return {
    firmName: rules.firmName,
    phase: rules.phase,
    dailyLoss: {
      dayNet: round2(todayNet),
      lossUsed: round2(lossUsed),
      limit: rules.maxDailyLoss,
      state: guardrailState(lossUsed, rules.maxDailyLoss),
    },
    drawdown: {
      drawdown: round2(rules.drawdownType === "static" ? lowVsStart : lowVsPeak),
      limit: rules.maxDrawdown,
      type: rules.drawdownType,
      state: guardrailState(
        rules.drawdownType === "static" ? lowVsStart : lowVsPeak,
        rules.maxDrawdown,),
    },
    tradingDays: {
      count: tradingDays(trades, timeZone).size,
      minimum: rules.minTradingDays,
    },
    netPnl: round2(equity - rules.startingBalance),
    profitTarget: rules.profitTarget,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
