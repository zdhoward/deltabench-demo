/**
 * Pre-trade checks : the slice-06 rules
 * evaluated through the engine's own pre-trade path against the
 * LIVE context — today-so-far, open-now, recent losses — plus the
 * PLANNED size from the calculator. Checks, never predictions:
 * the planned trade's outcome is unknowable, and nothing here
 * projects one. The timing conventions mirror replayCompliance
 * (the same module family, the same honest contexts):
 *  - max_daily_loss: today's closed-trade P&L so far (the local
 *    day per ADR 0002, the account's timezone).
 *  - max_trades_per_day: today's closes so far (open-now does not
 *    count until it closes).
 *  - cooldown_after_losses: the loss streak among trades closed
 *    before now, the cooldown window from the last loss's close.
 *  - max_open_positions: positions open NOW (the replay's
 *    at-entry convention — the planned position is not counted).
 */
import { localParts } from "../lib/local-time.js";
import {
  sameTradingDay,
  type UserContractSpec,
} from "../domain/contract-spec.js";
import type { Trade } from "../domain/types.js";
import { evaluateRule, type Rule, type RuleVerdict } from "./engine.js";
import type { PositionWindow } from "./replay.js";

/** The live context, assembled as-of now. */
export interface PreTradeSnapshot {
  now: Date;
  /** today's local-day key (the account's timezone) */
  dayKey: string;
  /** today's closed-trade netPnl sum so far */
  dayPnl: number;
  /** today's closes before now (max_trades_per_day) */
  closedToday: Trade[];
  /** ALL closes before now (cooldown streaks may span days) */
  closedBeforeNow: Trade[];
  /** positions open at now (the at-entry convention) */
  openNow: number;
  localSessionMinute: number;
}

export function preTradeSnapshot(
  trades: Trade[],
  positions: PositionWindow[],
  tz: string,
  now: Date,
  /** the user's configured contract specs — a trade
   * on a session-configured root belongs to the day its SESSION
   * closes on (the close-day naming). Absent/empty = the ADR 0002
   * calendar day, the pre-slice semantics (back-compat). The
   * comparison is PER INSTRUMENT — never a global day override. */
  userSpecs?: ReadonlyMap<string, UserContractSpec>,): PreTradeSnapshot {
  const dayKey = localParts(now, tz).date;
  const before = trades.filter((t) => t.exitTs < now);
  const specs = userSpecs ?? new Map<string, UserContractSpec>();
  const closedToday = before.filter((t) =>
    sameTradingDay(t.instrument, t.exitTs, now, specs, tz),);
  const dayPnl = closedToday.reduce((s, t) => s + t.netPnl, 0);
  const openNow = positions.filter(
    (p) => p.openedAt < now && (p.closedAt === null || p.closedAt > now),).length;
  const p = localParts(now, tz);
  return {
    now,
    dayKey,
    dayPnl,
    closedToday,
    closedBeforeNow: before,
    openNow,
    localSessionMinute: p.hour * 60 + p.minute,
  };
}

/** The planned trade — the calculator's live sizing. `rr` is
 * null by construction: unknowable before the trade, never
 * invented. */
export interface PlannedTrade {
  qty: number;
  riskDollars: number | null;
}

/**
 * Evaluate the account's rules against the snapshot + the planned
 * trade. Per-kind context mapping mirrors the replay (one
 * convention family); an unsurfaced kind reaching here is a wiring
 * bug — LOUD, never a silent pass (§47).
 */
export function evaluatePreTrade(
  rules: Rule[],
  snap: PreTradeSnapshot,
  planned: PlannedTrade,
  /** the declared base (the founder's typed/prefilled money-at-risk
   * context — labeled exactly that on the card; consumed only by
   * %-of-equity kinds, none in the v1 roster) */
  declaredEquity: number,): RuleVerdict[] {
  return rules.map((rule) => {
    let ctxArgs: Parameters<typeof evaluateRule>[1];
    switch (rule.kind) {
      case "max_daily_loss":
      case "max_trades_per_day":
        ctxArgs = {
          closedTrades: snap.closedToday,
          dayPnl: snap.dayPnl,
          equity: declaredEquity,
          localSessionMinute: snap.localSessionMinute,
          mistakeTradesToday: 0,
          journalState: null,
          now: snap.now,
        };
        break;
      case "cooldown_after_losses":
        ctxArgs = {
          closedTrades: snap.closedBeforeNow,
          dayPnl: 0, // not read by this kind
          equity: declaredEquity,
          localSessionMinute: snap.localSessionMinute,
          mistakeTradesToday: 0,
          journalState: null,
          now: snap.now,
        };
        break;
      case "max_open_positions":
        ctxArgs = {
          closedTrades: snap.closedBeforeNow,
          dayPnl: 0, // not read by this kind
          equity: declaredEquity,
          localSessionMinute: snap.localSessionMinute,
          mistakeTradesToday: 0,
          journalState: null,
          now: snap.now,
          openPositionsAtEntry: snap.openNow,
        };
        break;
      default:
        throw new Error(
          `evaluatePreTrade: rule kind ${rule.kind} is not in the v1 own-trades roster`,);
    }
    return evaluateRule(rule, ctxArgs, {
      qty: planned.qty,
      riskDollars: planned.riskDollars,
      rr: null, // unknowable pre-trade — never invented
    });
  });
}
