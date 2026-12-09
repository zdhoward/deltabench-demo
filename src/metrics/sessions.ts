/** Session bucketing — a SHARED
 * capability for every asset class (the audit §7's named gap:
 * "data exists; render + bucketing only").
 *
 * The definition is NAMED, never hidden: the four forex sessions
 * as FIXED UTC windows (the DST approximation is stated on every
 * surface that renders these — windows do not shift with daylight
 * saving), attribution by trade ENTRY ts, and the overlap rule
 * (London/NY overlap etc.) resolved by precedence: the
 * LATER-OPENED session wins (NY > London > Tokyo > Sydney).
 *
 * "outside" is a real bucket, never force-fit: a trade whose
 * entry falls in no window is attributed there, named plainly.
 * THE HONEST TRUTH about these industry windows: they tile the
 * full 24 hours, so with this definition no hour is outside —
 * the bucket stays in the type for window changes and renders
 * honest zeros. */

export const SESSIONS = [
  { id: "sydney", label: "Sydney", openUtc: 21, closeUtc: 6 },
  { id: "tokyo", label: "Tokyo", openUtc: 0, closeUtc: 9 },
  { id: "london", label: "London", openUtc: 7, closeUtc: 16 },
  { id: "newyork", label: "New York", openUtc: 12, closeUtc: 21 },
] as const;

export type SessionId = (typeof SESSIONS)[number]["id"] | "outside";

export const SESSION_ORDER: SessionId[] = [
  "sydney",
  "tokyo",
  "london",
  "newyork",
  "outside",
];

export const SESSION_LABELS: Record<SessionId, string> = {
  sydney: "Sydney",
  tokyo: "Tokyo",
  london: "London",
  newyork: "New York",
  outside: "Outside the four sessions",
};

export const SESSION_DEFINITION_COPY =
  "Sessions are fixed UTC windows (Sydney 21:00–06:00, Tokyo 00:00–09:00, London 07:00–16:00, New York 12:00–21:00) attributed by the trade's entry time; the DST approximation is stated: windows do not shift with daylight saving. Overlaps resolve by precedence — the later-opened session wins.";

/** Does the UTC hour h fall in [open, close)? A window may wrap
 * midnight (Sydney 21→6). */
function inWindow(h: number, openUtc: number, closeUtc: number): boolean {
  if (openUtc < closeUtc) return h >= openUtc && h < closeUtc;
  return h >= openUtc || h < closeUtc;
}

/** The session a trade's ENTRY belongs to — exactly one, by the
 * precedence rule; "outside" when no window contains it. */
export function sessionForEntry(entryTs: Date): SessionId {
  const h = entryTs.getUTCHours();
  // precedence: the later-opened session wins the overlap —
  // NY first, then London, Tokyo, Sydney
  for (const s of [SESSIONS[3], SESSIONS[2], SESSIONS[1], SESSIONS[0]]) {
    if (inWindow(h, s.openUtc, s.closeUtc)) return s.id;
  }
  return "outside";
}

export interface SessionStats {
  session: SessionId;
  label: string;
  count: number;
  netPnl: number;
  winRate: number | null;
}

/** Bucket trades by session (entry attribution), per the fixed
 * order. netPnl rides the caller's per-currency law — this module
 * never sums across currencies. */
export function bucketBySession(
  trades: { entryTs: Date; netPnl: number }[],): SessionStats[] {
  return SESSION_ORDER.map((session) => {
    const inSession = trades.filter(
      (t) => sessionForEntry(t.entryTs) === session,);
    const wins = inSession.filter((t) => t.netPnl > 0).length;
    const losses = inSession.filter((t) => t.netPnl < 0).length;
    return {
      session,
      label: SESSION_LABELS[session],
      count: inSession.length,
      netPnl: Math.round(inSession.reduce((s, t) => s + t.netPnl, 0) * 100) / 100,
      winRate:
        wins + losses === 0
          ? null
 : Math.round((wins / (wins + losses)) * 10000) / 100,
    };
  });
}
