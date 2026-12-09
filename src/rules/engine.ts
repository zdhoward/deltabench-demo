/**
 * Rules & prop-firm guardrails — pure computation core (PRODUCT_SPEC §3.10).
 *
 * DD7 (rules & prop mode deep-dive) is still open; this implements only the
 * mechanical parts the spec already commits to:
 *  - 10 rule types with evaluation against a trade + account context
 *  - pre-trade flags (entry-time warnings) + post-trade compliance
 *  - weighted discipline score per trade/day
 *  - prop monitors: daily loss, drawdown (static/trailing), consistency,
 *    min trading days, and pass/fail pace projection
 *
 * Journal-informed rules (conditioning on AI journal state / tilt) are left as
 * a typed hook: the engine accepts a `journalState` input so the DIVE5/6
 * layers can feed it without the engine knowing about AI internals.
 */
import type { Trade } from "../domain/types.js";

// ---------------------------------------------------------------------------
// Rule definitions
// ---------------------------------------------------------------------------

export type RuleKind =
  | "max_risk_per_trade" // % of equity risked per trade (needs stop)
  | "max_daily_loss" // $ or % daily loss limit
  | "max_position_size" // max qty per trade
  | "min_rr" // minimum planned risk:reward
  | "max_trades_per_day"
  | "session_window" // only trade within [startMin, endMin] local
  | "cooldown_after_losses" // N losses → wait M minutes
  | "max_consecutive_losses" // stop after N losses in a row
  | "max_mistake_tags" // ≤ N trades/day may carry mistake tags
  | "journal_condition" // hook: rule on AI/journal state (e.g. sentiment)
  // v0.3 roster additions (rules-engine-composition, DB.0.3.0.6):
  | "drawdown_cap" // static (from session start) or trailing (from peak) equity drawdown
  | "instrument_restriction" // only/except an instrument list
  | "profit_target" // stop for the day once the target is reached
  // the own-trades trader-rules roster addition —
  // count of positions open at the candidate's entry, from the account's
  // own position windows (no market state).
  | "max_open_positions";

export type RuleSeverity = "hard" | "soft";

export interface Rule {
  id: string;
  kind: RuleKind;
  severity: RuleSeverity;
  weight: number; // discipline-score weight (sum normalized at scoring time)
  /** Kind-specific params, e.g. { maxPct: 1.0 } or { minutes: 30 } */
  params: Record<string, number | string>;
  enabled: boolean;
}

export const RULE_KINDS: readonly RuleKind[] = [
  "max_risk_per_trade",
  "max_daily_loss",
  "max_position_size",
  "min_rr",
  "max_trades_per_day",
  "session_window",
  "cooldown_after_losses",
  "max_consecutive_losses",
  "max_mistake_tags",
  "journal_condition",
  "drawdown_cap",
  "instrument_restriction",
  "profit_target",
  "max_open_positions",
];

/** Journal-state hook input — supplied by the DIVE5/6 layers at eval time. */
export interface JournalState {
  /** Negative-sentiment entries in the lookback window, per spec example: 30 min. */
  recentNegativeEntries: number;
  lookbackMinutes: number;
  /** Behavioral-engine tilt score if computed, else null. */
  tiltScore: number | null;
}

export interface RuleContext {
  /** Closed trades for the account, ordered by exit time (for streaks/cooldowns). */
  closedTrades: Trade[];
  /** Today's realized net P&L (recomputed from fills upstream). */
  dayPnl: number;
  /** Current account equity (for %-based rules). */
  equity: number;
  /** Local session minute-of-day for pre-trade checks (e.g. 9:31 = 571). */
  localSessionMinute: number;
  /** Mistake-tagged trade count today (from the correlation engine's tag store). */
  mistakeTradesToday: number;
  journalState: JournalState | null;
  /** Wall clock at evaluation time (pre-trade checks use the real now). */
  now: Date;
  // v0.3 roster inputs (rules-engine-composition). Optional: a
  // context that cannot supply them gets a LOUD warn (never a
  // silent pass — §47); the rules needing them say so.
  /** The instrument the candidate trade is on (instrument_restriction). */
  instrument?: string;
  /** Equity at the account-day's start (drawdown_cap, static mode). */
  dayStartEquity?: number;
  /** Session-bound seam UPGRADE (slice-02): exchange-calendar truth
   * from the calendar service replaces the ADR 0002 account-day
   * first pass for session-relative evaluation. Absent (or
   * "closed") → the rule falls back to its configured static
   * window — the verdict's sessionBound label says which truth was
   * used, never silently one or the other. */
  exchangeSession?:
    | { open: Date; close: Date; source: string }
    | { closed: true; source: string };
  /** Peak equity within the evaluation window (drawdown_cap, trailing). */
  peakEquity?: number;
  /** Own-data open-position count at the candidate's entry time
   * (max_open_positions,. Absent → LOUD warn (never a
   * silent pass — the §47 law). */
  openPositionsAtEntry?: number;
}

export type RuleVerdict =
  | { kind: RuleKind; ruleId: string; outcome: "pass" }
  | {
      kind: RuleKind;
      ruleId: string;
      outcome: "warn" | "violation";
      detail: string;
    };

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

function lossStreak(closedTrades: Trade[]): number {
  const byExit = [...closedTrades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
  let streak = 0;
  for (let i = byExit.length - 1; i >= 0; i--) {
    const t = byExit[i]!;
    if (t.netPnl < 0) streak++;
    else if (t.netPnl > 0) break;
    // scratches do not break a loss streak (DIVE3 scratch semantics)
  }
  return streak;
}

function lastLossClose(closedTrades: Trade[]): Date | null {
  const byExit = [...closedTrades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
  for (let i = byExit.length - 1; i >= 0; i--) {
    if (byExit[i]!.netPnl < 0) return byExit[i]!.exitTs;
  }
  return null;
}

/**
 * Evaluate one rule against the pre-trade context.
 * `plannedRisk` and `plannedRr` come from the pre-trade plan (if any);
 * post-trade evaluation passes the executed trade's values instead.
 */
export function evaluateRule(
  rule: Rule,
  ctx: RuleContext,
  trade: {
    qty: number;
    riskDollars: number | null;
    rr: number | null;
  },): RuleVerdict {
  if (!rule.enabled) return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
  const p = rule.params;

  switch (rule.kind) {
    case "max_risk_per_trade": {
      const maxPct = Number(p["maxPct"] ?? 0);
      if (trade.riskDollars === null || ctx.equity <= 0)
        return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      const pct = (trade.riskDollars / ctx.equity) * 100;
      return pct <= maxPct
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `risking ${pct.toFixed(2)}% of equity, limit ${maxPct}%`,
          };
    }
    case "max_daily_loss": {
      const maxLoss = Number(p["maxLoss"] ?? 0);
      if (ctx.dayPnl >= -maxLoss)
        return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      return {
        kind: rule.kind,
        ruleId: rule.id,
        outcome: "violation",
        detail: `day P&L ${ctx.dayPnl.toFixed(0)} beyond limit -${maxLoss}`,
      };
    }
    case "max_position_size": {
      const maxQty = Number(p["maxQty"] ?? 0);
      return trade.qty <= maxQty
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `size ${trade.qty} exceeds max ${maxQty}`,
          };
    }
    case "min_rr": {
      const minRr = Number(p["minRr"] ?? 0);
      if (trade.rr === null)
        return {
          kind: rule.kind,
          ruleId: rule.id,
          outcome: "warn",
          detail: "no planned R:R provided — cannot verify",
        };
      return trade.rr >= minRr
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `planned R:R ${trade.rr} below min ${minRr}`,
          };
    }
    case "max_trades_per_day": {
      const maxTrades = Number(p["maxTrades"] ?? 0);
      const todayCount = ctx.closedTrades.length; // caller filters to today upstream
      return todayCount < maxTrades
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `trade #${todayCount + 1} of max ${maxTrades} today`,
          };
    }
    case "session_window": {
      // Session-bound seam (slice-02 upgrade): exchange-calendar
      // truth REPLACES the ADR 0002 account-day first pass when the
      // context carries it. Absent → the configured static window
      // (the first-pass behavior, unchanged for back-compat).
      if (ctx.exchangeSession !== undefined) {
        if ("closed" in ctx.exchangeSession) {
          return {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `exchange closed per ${ctx.exchangeSession.source} — no session to trade`,
          };
        }
        const s = ctx.exchangeSession;
        const inSession = ctx.now >= s.open && ctx.now < s.close;
        return inSession
          ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
              kind: rule.kind,
              ruleId: rule.id,
              outcome: "violation",
              detail: `outside exchange session ${s.open.toISOString()}–${s.close.toISOString()} (${s.source})`,
            };
      }
      const start = Number(p["startMinute"] ?? 0);
      const end = Number(p["endMinute"] ?? 1440);
      const m = ctx.localSessionMinute;
      return m >= start && m <= end
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `outside allowed session window ${start}–${end} (account-day window per ADR 0002; static params)`,
          };
    }
    case "max_open_positions": {
      const maxPositions = Number(p["maxPositions"] ?? 0);
      if (ctx.openPositionsAtEntry === undefined) {
        return {
          kind: rule.kind,
          ruleId: rule.id,
          outcome: "warn",
          detail: "open-position count absent — rule not evaluated",
        };
      }
      return ctx.openPositionsAtEntry <= maxPositions
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `${ctx.openPositionsAtEntry} positions open at entry, max ${maxPositions}`,
          };
    }
    case "cooldown_after_losses": {
      const n = Number(p["losses"] ?? 0);
      const minutes = Number(p["minutes"] ?? 0);
      const streak = lossStreak(ctx.closedTrades);
      if (streak < n) return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      const lastLoss = lastLossClose(ctx.closedTrades);
      if (lastLoss === null)
        return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      // cooldown elapsed = last loss close + minutes is in the past relative
      // to the prospective entry (ctx.localSessionMinute is today's clock; we
      // compare wall-clock via the last closed trade's exit ts)
      const cooldownEnd = lastLoss.getTime() + minutes * 60_000;
      const now = ctx.now.getTime();
      if (now >= cooldownEnd)
        return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      return {
        kind: rule.kind,
        ruleId: rule.id,
        outcome: "violation",
        detail: `cooldown active: ${streak} losses in a row, wait until ${new Date(cooldownEnd).toISOString()}`,
      };
    }
    case "max_consecutive_losses": {
      const max = Number(p["max"] ?? 0);
      const streak = lossStreak(ctx.closedTrades);
      return streak <= max
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `${streak} consecutive losses, max allowed ${max}`,
          };
    }
    case "max_mistake_tags": {
      const max = Number(p["max"] ?? 0);
      return ctx.mistakeTradesToday <= max
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `${ctx.mistakeTradesToday} mistake-tagged trades today, max ${max}`,
          };
    }
    // v0.3 roster additions (rules-engine-composition) — absence of
    // the needed context input is a LOUD warn, never a silent pass
    case "drawdown_cap": {
      const maxPct = Number(p["maxPct"] ?? 0);
      const mode = String(p["mode"] ?? "static");
      const base = mode === "trailing" ? ctx.peakEquity : ctx.dayStartEquity;
      if (base === undefined || base <= 0) {
        return {
          kind: rule.kind,
          ruleId: rule.id,
          outcome: "warn",
          detail: `equity ${mode === "trailing" ? "peak" : "session-start"} absent — rule not evaluated`,
        };
      }
      const dd = ((base - ctx.equity) / base) * 100;
      return dd <= maxPct
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `drawdown ${dd.toFixed(2)}% from ${mode} base exceeds limit ${maxPct}%`,
          };
    }
    case "instrument_restriction": {
      const list = String(p["instruments"] ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      const mode = String(p["mode"] ?? "only");
      if (ctx.instrument === undefined) {
        return {
          kind: rule.kind,
          ruleId: rule.id,
          outcome: "warn",
          detail: "candidate instrument absent — rule not evaluated",
        };
      }
      const listed = list.includes(ctx.instrument);
      const ok = mode === "only" ? listed : !listed;
      return ok
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `instrument ${ctx.instrument} is ${mode === "only" ? "not in" : "in"} the restricted set`,
          };
    }
    case "profit_target": {
      const target = Number(p["target"] ?? 0);
      return ctx.dayPnl < target
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "violation",
            detail: `day P&L ${ctx.dayPnl.toFixed(0)} reached the profit target ${target} — stop for the day`,
          };
    }
    case "journal_condition": {
      // Spec example: cooldown if recent journal entries are negative.
      // Mechanical params: minNegative entries within lookback to trigger.
      if (ctx.journalState === null)
        return { kind: rule.kind, ruleId: rule.id, outcome: "pass" };
      const minNegative = Number(p["minNegativeEntries"] ?? 1);
      const neg = ctx.journalState.recentNegativeEntries;
      return neg < minNegative
        ? { kind: rule.kind, ruleId: rule.id, outcome: "pass" }
 : {
            kind: rule.kind,
            ruleId: rule.id,
            outcome: "warn",
            detail: `${neg} negative journal entries in last ${ctx.journalState.lookbackMinutes} min — consider standing down`,
          };
    }
  }
}

export function evaluateAll(
  rules: Rule[],
  ctx: RuleContext,
  trade: { qty: number; riskDollars: number | null; rr: number | null },): RuleVerdict[] {
  return rules.map((r) => evaluateRule(r, ctx, trade));
}

// ---------------------------------------------------------------------------
// Weighted discipline score (per trade / per day)
// ---------------------------------------------------------------------------

export interface DisciplineScore {
  score: number; // 0–100
  passed: number;
  violated: number;
  warned: number;
  /** Hard-rule violations cap the score harder: each one deducts extra. */
  hardViolations: number;
}

export function disciplineScore(verdicts: RuleVerdict[], rules: Rule[]): DisciplineScore {
  const byId = new Map(rules.map((r) => [r.id, r]));
  let weighted = 0;
  let totalWeight = 0;
  let violated = 0;
  let warned = 0;
  let hardViolations = 0;
  for (const v of verdicts) {
    const rule = byId.get(v.ruleId);
    if (!rule || !rule.enabled) continue;
    totalWeight += rule.weight;
    if (v.outcome === "pass") weighted += rule.weight;
    else if (v.outcome === "warn") {
      warned++;
      weighted += rule.weight * 0.5;
    } else {
      violated++;
      if (rule.severity === "hard") hardViolations++;
    }
  }
  const base = totalWeight > 0 ? (weighted / totalWeight) * 100 : 100;
  const score = Math.max(0, Math.min(100, base - hardViolations * 10));
  const passed = verdicts.filter((v) => v.outcome === "pass").length;
  return { score: Math.round(score), passed, violated, warned, hardViolations };
}

// ---------------------------------------------------------------------------
// Prop-firm monitors (PRODUCT_SPEC §3.10)
// ---------------------------------------------------------------------------

export interface PropConfig {
  firm: string;
  phase: "evaluation" | "funded";
  startingBalance: number;
  profitTarget: number;
  maxDailyLoss: number;
  maxOverallDrawdown: number;
  /** trailing: drawdown follows high-water mark; static: fixed from start. */
  drawdownType: "static" | "trailing";
  /** e.g. 0.4 = no single day may exceed 40% of total profit. */
  consistencyMaxDayPct: number | null;
  minTradingDays: number;
}

export interface PropMonitorState {
  balance: number;
  highWaterMark: number;
  dayPnl: number;
  tradingDaysUsed: number;
  /** Best single-day P&L so far. */
  bestDayPnl: number;
}

export interface PropMonitor {
  /** "You are $X from your daily loss limit." */
  dailyLossHeadroom: number;
  /** Drawdown limit under static vs trailing semantics. */
  drawdownLimit: number;
  drawdownHeadroom: number;
  /** Profit remaining to target. */
  profitToTarget: number;
  /** Trading days remaining to the minimum. */
  tradingDaysRemaining: number;
  /** Consistency rule breach if bestDayPct > consistencyMaxDayPct. */
  consistencyBreach: boolean;
  bestDayPct: number | null;
  /** Simple pace projection: trading days to target at current $/day. */
  projectedDaysToTarget: number | null;
}

export function propMonitor(cfg: PropConfig, state: PropMonitorState): PropMonitor {
  // daily loss limit counts from start-of-day balance
  const dailyRemaining = cfg.maxDailyLoss + Math.min(0, state.dayPnl);
  const drawdownLimit =
    cfg.drawdownType === "trailing"
      ? state.highWaterMark - cfg.maxOverallDrawdown
 : cfg.startingBalance - cfg.maxOverallDrawdown;
  const drawdownHeadroom = state.balance - drawdownLimit;
  const profitToTarget = Math.max(0, cfg.profitTarget - (state.balance - cfg.startingBalance));
  const tradingDaysRemaining = Math.max(0, cfg.minTradingDays - state.tradingDaysUsed);
  const totalProfit = state.balance - cfg.startingBalance;
  const bestDayPct =
    cfg.consistencyMaxDayPct !== null && totalProfit > 0
      ? (state.bestDayPnl / totalProfit) * 100
 : null;
  const consistencyBreach =
    bestDayPct !== null && cfg.consistencyMaxDayPct !== null
      ? bestDayPct > cfg.consistencyMaxDayPct
 : false;
  const perDay =
    state.tradingDaysUsed > 0 && totalProfit > 0 ? totalProfit / state.tradingDaysUsed : 0;
  const projectedDaysToTarget =
    perDay > 0 ? Math.ceil(profitToTarget / perDay) : null;
  return {
    dailyLossHeadroom: dailyRemaining,
    drawdownLimit,
    drawdownHeadroom,
    profitToTarget,
    tradingDaysRemaining,
    consistencyBreach,
    bestDayPct,
    projectedDaysToTarget,
  };
}
