/**
 * Post-trade compliance replay : the
 * own-trades surface over the pure engine. For each CLOSED trade
 * (ordered by exit time) this assembles the RuleContext AS-OF that
 * trade and evaluates the executed values — honest "what actually
 * happened", never a plan and never a retroactive counterfactual.
 *
 * The per-kind timing conventions (the slice's spine, each pinned
 * in replay.test.ts):
 *  - max_daily_loss: the local-day P&L sum INCLUDING the trade —
 *    the trade that breaches the day is the violating one (later
 *    same-day trades also violate; the day stays beyond the
 *    limit).
 *  - max_trades_per_day: same-local-day trades closed BEFORE this
 *    one (an open-now position does not count until it closes —
 *    named on the surface).
 *  - cooldown_after_losses + max_open_positions: evaluated AT
 *    ENTRY (closedTrades = trades closed before entryTs; the
 *    open-position count from the account's own position windows).
 *    The honest question: "should this entry have waited?"
 *
 * This module computes nothing the engine doesn't: it assembles
 * contexts and calls evaluateRule. The repo layer derives rows.
 */
import { localParts } from "../lib/local-time.js";
import {
  resolveContractSpec,
  sessionDayKey,
  type UserContractSpec,
} from "../domain/contract-spec.js";
import type { Trade } from "../domain/types.js";
import { evaluateRule, type Rule, type RuleVerdict } from "./engine.js";

/** Own-data position window for max_open_positions. */
export interface PositionWindow {
  openedAt: Date;
  closedAt: Date | null;
}

/** A trade's compliance row. */
export interface ComplianceRow {
  tradeId: string;
  verdicts: RuleVerdict[];
  /** worst outcome across enabled rules — the row's label */
  worst: "pass" | "warn" | "violation";
}

/** The honest partition: actual outcomes by verdict, never the
 * invented would-have-been. */
export interface ComplianceSummary {
  totalTrades: number;
  compliantTrades: number; // zero violations (warns included, named)
  warnedTrades: number;
  violatingTrades: number;
  /** compliant / total * 100, rounded to 2 decimals; 100 when empty */
  compliancePct: number;
  /** sum of netPnl over compliant trades (actual outcomes) */
  pnlCompliant: number;
  /** sum over violating trades — with the others, partitions the actual total */
  pnlViolating: number;
  /** sum over warned-but-compliant trades (subset of pnlCompliant) */
  pnlWarned: number;
  rows: ComplianceRow[];
}

function worstOf(verdicts: RuleVerdict[]): "pass" | "warn" | "violation" {
  if (verdicts.some((v) => v.outcome === "violation")) return "violation";
  if (verdicts.some((v) => v.outcome === "warn")) return "warn";
  return "pass";
}

function sessionMinute(ts: Date, tz: string): number {
  const p = localParts(ts, tz);
  return p.hour * 60 + p.minute;
}

/**
 * Replay all rules over the closed trades (ordered by exitTs —
 * the caller orders; this module never sorts silently). Disabled
 * rules evaluate as pass inside the engine; the summary counts
 * them by their verdicts like the surface shows.
 */
export function replayCompliance(
  rules: Rule[],
  trades: Trade[],
  positions: PositionWindow[],
  tz: string,
  /** the user's configured contract specs — a trade on
   * a session-configured root keys to the day its SESSION closes
   * on (the close-day naming — the SAME session key pre-trade
   * uses, so the live check and the replay of the same day can
   * never disagree). Absent = the ADR 0002 calendar day. */
  userSpecs?: ReadonlyMap<string, UserContractSpec>,): ComplianceSummary {
  // day keys per trade: the instrument's session key when its
  // root carries a session spec (ADR 0002's local day otherwise)
  const specs = userSpecs ?? new Map<string, UserContractSpec>();
  const dayKeyByTrade = new Map<string, string>();
  for (const t of trades) {
    const session = resolveContractSpec(specs, t.instrument).session;
    dayKeyByTrade.set(t.id, sessionDayKey(t.exitTs, session, tz));
  }
  // running same-day P&L sum in exit order, per trade (inclusive)
  const dayPnlInclusive = new Map<string, number>();
  const running = new Map<string, number>();
  for (const t of trades) {
    const key = dayKeyByTrade.get(t.id)!;
    const next = (running.get(key) ?? 0) + t.netPnl;
    running.set(key, next);
    dayPnlInclusive.set(t.id, next);
  }

  const byId = new Map(trades.map((t) => [t.id, t]));

  const rows: ComplianceRow[] = trades.map((t) => {
    const key = dayKeyByTrade.get(t.id)!;
    const closedBeforeEntry = trades.filter((x) => x.exitTs < t.entryTs);
    const sameDayBefore = trades.filter(
      (x) => x.exitTs < t.exitTs && dayKeyByTrade.get(x.id) === key,);
    const verdicts = rules.map((rule) => {
      // per-kind context assembly — the timing conventions above
      let dayPnl: number;
      let now: Date;
      let closedTrades: Trade[];
      let openAt: number | undefined;
      switch (rule.kind) {
        case "max_daily_loss":
          dayPnl = dayPnlInclusive.get(t.id)!; // inclusive of this trade
          now = t.exitTs;
          closedTrades = sameDayBefore;
          break;
        case "max_trades_per_day":
          dayPnl = (running.get(key) ?? 0) - t.netPnl; // before this trade
          now = t.exitTs;
          closedTrades = sameDayBefore;
          break;
        case "cooldown_after_losses":
          dayPnl = 0; // not read by this kind
          now = t.entryTs; // AT ENTRY
          closedTrades = closedBeforeEntry;
          break;
        case "max_open_positions":
          dayPnl = 0; // not read by this kind
          now = t.entryTs; // AT ENTRY
          closedTrades = closedBeforeEntry;
          openAt = openPositionsAt(positions, t.entryTs);
          break;
        default:
          // the v1 roster is check-constrained to the four kinds;
          // an unsurfaced kind reaching here is a wiring bug — LOUD,
          // never a silent pass (§47)
          throw new Error(
            `replayCompliance: rule kind ${rule.kind} is not in the v1 own-trades roster`,);
      }
      return evaluateRule(
        rule,
        {
          closedTrades,
          dayPnl,
          equity: 0, // the v1 kinds never read equity; %-rules are not in the roster
          localSessionMinute: sessionMinute(now, tz),
          mistakeTradesToday: 0, // no tag store at this layer; kind not in the roster
          journalState: null, // the typed seam — the surface never fabricates it
          now,
          ...(openAt !== undefined ? { openPositionsAtEntry: openAt } : {}),
        },
        {
          qty: t.qty,
          riskDollars: t.initialRisk, // the EXECUTED risk, not a plan
          rr: t.rMultiple, // the EXECUTED R multiple
        },);
    });
    return { tradeId: t.id, verdicts, worst: worstOf(verdicts) };
  });

  const pnlOf = (id: string): number => byId.get(id)?.netPnl ?? 0;
  const sumWhere = (sel: (r: ComplianceRow) => boolean): number =>
    rows.filter(sel).reduce((acc, r) => acc + pnlOf(r.tradeId), 0);

  const violating = rows.filter((r) => r.worst === "violation");
  const warned = rows.filter((r) => r.worst === "warn");
  const compliant = rows.filter((r) => r.worst !== "violation");

  return {
    totalTrades: rows.length,
    compliantTrades: compliant.length,
    warnedTrades: warned.length,
    violatingTrades: violating.length,
    compliancePct:
      rows.length === 0
        ? 100
 : Math.round((compliant.length / rows.length) * 10000) / 100,
    pnlCompliant: sumWhere((r) => r.worst !== "violation"),
    pnlViolating: sumWhere((r) => r.worst === "violation"),
    pnlWarned: sumWhere((r) => r.worst === "warn"),
    rows,
  };
}

/** The number of positions open at entryTs, from the account's own
 * position windows: opened before the entry, not yet closed at it. */
export function openPositionsAt(
  positions: PositionWindow[],
  entryTs: Date,): number {
  return positions.filter(
    (p) => p.openedAt < entryTs && (p.closedAt === null || p.closedAt > entryTs),).length;
}
