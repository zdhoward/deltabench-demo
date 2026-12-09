/** Cash movement computation : the pure
 * layer for the founder's deposits/withdrawals/interest — the
 * first-class per-account records the balance line carries.
 *
 * The honesty law this module enforces: a deposit is never profit
 * and a withdrawal never a loss. Cash flows shift the BALANCE
 * line only; every P&L metric is computed elsewhere, from trades
 * alone, and this module's outputs never feed them.
 *
 * Kinds are the slice's closed three (the plan list): deposit,
 * withdrawal, interest. Dividends/distributions ride the
 * investor-mode ruling (post-v1) — the domain enum's wider
 * superset is the typed seam, named on the surface, never hidden. */

/** The slice's closed kinds. Deposit/interest ADD to cash;
 * withdrawal REMOVES. */
export const CASH_MOVEMENT_KINDS = [
  "deposit",
  "withdrawal",
  "interest",
] as const;

export type CashMovementKind = (typeof CASH_MOVEMENT_KINDS)[number];

/** The sign each kind carries. */
const KIND_SIGN: Record<CashMovementKind, number> = {
  deposit: 1,
  interest: 1,
  withdrawal: -1,
};

/** CashMovement is what the ledger stores: a SIGNED amount. */
export interface CashMovement {
  id: string;
  accountId: string;
  ts: Date;
  kind: CashMovementKind;
  /** signed: deposit/interest positive, withdrawal negative */
  amount: number;
  currency: string;
  note: string | null;
}

/** Ledger row: the movement + the RUNNING BALANCE after it —
 * the history the founder audits (computed read-time, never
 * stored: the balance is always Σ movements, one truth). */
export interface CashLedgerRow {
  movement: CashMovement;
  /** Σ all movements at-or-before this row's ts (inclusive), in
   * ledger order — the balance AFTER the movement */
  runningBalance: number;
}

/** Canonicalize the sign: the founder enters a positive MAGNITUDE
 * + kind; the ledger stores the signed amount. Kind decides the
 * sign — no sign-error surface, no ambiguous "negative deposit". */
export function canonicalizeAmount(
  kind: CashMovementKind,
  magnitude: number,): number {
  if (!Number.isFinite(magnitude) || magnitude <= 0) {
    throw new Error("amount must be a positive magnitude");
  }
  return round2(KIND_SIGN[kind] * magnitude);
}

/** The running-balance ledger: rows in LEDGER ORDER (oldest
 * first for accumulation), each carrying the balance after it;
 * returned NEWEST FIRST for the history view. */
export function runningBalanceLedger(
  movements: CashMovement[],): CashLedgerRow[] {
  const ordered = movements
    .slice()
    .sort(
      (a, b) =>
        a.ts.getTime() - b.ts.getTime() ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),);
  let running = 0;
  const rows: CashLedgerRow[] = ordered.map((movement) => {
    running = round2(running + movement.amount);
    return { movement, runningBalance: running };
  });
  return rows.reverse();
}

/** Net cash flows for a set of movements — the CASH FLOWS figure
 * (never the P&L figure; the two are distinguished on the
 * surface by construction). */
export function netCashFlows(movements: CashMovement[]): number {
  return round2(movements.reduce((sum, m) => sum + m.amount, 0));
}

/** The BALANCE line events (DIVE3 §3): trades' netPnl and cash
 * movements merged by timestamp — the balance the founder's
 * equity surface displays when movements exist. P&L-only metrics
 * consume the P&L-only curve instead; they never see this. */
export function balanceLineEvents(
  trades: { exitTs: Date; netPnl: number }[],
  movements: CashMovement[],): { ts: Date; delta: number }[] {
  return [
    ...trades.map((t) => ({ ts: t.exitTs, delta: t.netPnl })),
    ...movements.map((m) => ({ ts: m.ts, delta: m.amount })),
  ].sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
