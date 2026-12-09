/**
 * the futures contract-spec resolver:
 * ONE pure seam every math surface resolves through (calculator,
 * exposure, trades, pre-trade). The resolution ORDER law: the
 * user's configured spec → the shipped seed → the honest stub
 * (pointValue 1, tickSize null, never fabricated).
 *
 * Client-safe: no DB, no node builtins (the settings surface,
 * the calculator and the repo layer all import this directly —
 * the kinds-module law).
 *
 * Derivation law: tick value (= tickSize × pointValue) and
 * multiplier (= pointValue for exchange-traded futures) are
 * DERIVED at read time and shown read-only — the two stored
 * primitives (tick size, point value) cannot contradict
 * themselves.
 *
 * Session law (the close-day naming): an overnight session
 * (open > close, e.g. ES 17:00→16:00 America/Chicago) belongs to
 * the day it CLOSES on — a fill at/after the evening open belongs
 * to the next calendar day's session. Same-day sessions
 * (open < close) refine nothing: the local calendar day stands
 * (ADR 0002 back-compat). No session spec configured = the local
 * calendar day, exactly as before this slice.
 */
import { instrumentSpecFor } from "./instrument-spec.js";
import { localParts } from "../lib/local-time.js";

/** a user-configured contract spec — one per ROOT, covering every
 * contract month of that root ("ES" covers ES 12-25 AND ES 03-26:
 * rollover means any month sizes correctly, never a wrong-price
 * merge of months). */
export interface UserContractSpec {
  /** uppercase root, no venue ("ES") */
  readonly root: string;
  readonly tickSize: number;
  readonly pointValue: number;
  /** session open, local HH:MM in sessionTz — absent = no
   * session spec (the honest default) */
  readonly sessionOpen?: string | undefined;
  readonly sessionClose?: string | undefined;
  readonly sessionTz?: string | undefined;
  /** the founder's OWN roll convention note per root —
   * configured, never invented by the product */
  readonly rollNote?: string | undefined;
}

export interface ContractSession {
  readonly open: string;
  readonly close: string;
  readonly tz: string;
}

/** how a spec resolved — the provenance chip's source of truth */
export type SpecSource = "user" | "seed" | "stub";

export interface ContractSpecResolution {
  readonly source: SpecSource;
  /** the instrument's asset class ("futures" for user specs — a
   * contract spec IS a futures spec; the seed/stub carry the
   * matcher's own class) — the calculator's mode-set seam */
  readonly assetClass: string;
  readonly tickSize: number | null;
  readonly pointValue: number;
  /** the parsed NT8 contract month ("12-25") — null for bare
   * roots/canonical symbols, never invented */
  readonly month: string | null;
  /** the user's session spec when configured; the seed carries
   * none — session boundaries are the founder's configuration */
  readonly session: ContractSession | null;
}

const NT8_CONTRACT = /^([A-Z0-9]+)\s+(\d{2}-\d{2})$/;
const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The root of an NT8 contract name / bare root / canonical
 * symbol — "ES 12-25", "es", "ES@CME" all resolve to "ES". */
export function contractRoot(raw: string): string {
  const s = raw.trim().toUpperCase();
  const withMonth = s.match(NT8_CONTRACT);
  if (withMonth) return withMonth[1]!;
  return s.split("@")[0]!;
}

/** The parsed NT8 contract month, or null — the rollover naming
 * law: months surface where they exist, never invented. */
export function contractMonth(raw: string): string | null {
  const withMonth = raw.trim().toUpperCase().match(NT8_CONTRACT);
  return withMonth?.[2] ?? null;
}

function sessionOf(spec: UserContractSpec): ContractSession | null {
  if (!spec.sessionOpen || !spec.sessionClose || !spec.sessionTz) return null;
  if (!HH_MM.test(spec.sessionOpen) || !HH_MM.test(spec.sessionClose)) return null;
  return { open: spec.sessionOpen, close: spec.sessionClose, tz: spec.sessionTz };
}

/** Resolve a raw instrument name through the ORDER law:
 * user spec (by root) → seed (the shipped 12) → stub. */
export function resolveContractSpec(
  userSpecsByRoot: ReadonlyMap<string, UserContractSpec> | Readonly<Record<string, UserContractSpec>>,
  raw: string,): ContractSpecResolution {
  const byRoot = userSpecsByRoot instanceof Map
    ? userSpecsByRoot
 : new Map(Object.entries(userSpecsByRoot));
  const month = contractMonth(raw);
  const root = contractRoot(raw);
  const userSpec = byRoot.get(root);
  if (userSpec) {
    return {
      source: "user",
      assetClass: "futures",
      tickSize: userSpec.tickSize,
      pointValue: userSpec.pointValue,
      month,
      session: sessionOf(userSpec),
    };
  }
  const seed = instrumentSpecFor(raw);
  return {
    source: seed.isStub ? "stub" : "seed",
    assetClass: seed.assetClass,
    tickSize: seed.tickSize,
    pointValue: seed.pointValue,
    month,
    // session boundaries are USER configuration only — the seed
    // ships none, and the stub has none to give
    session: null,
  };
}

/** tick value = tickSize × pointValue — derived, never stored. */
export function tickValue(tickSize: number, pointValue: number): number {
  return tickSize * pointValue;
}

/** multiplier = point value for exchange-traded futures —
 * derived, never stored. */
export function multiplier(pointValue: number): number {
  return pointValue;
}

function minutesOf(hhMm: string): number {
  const m = hhMm.match(HH_MM);
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The trading-day key of a UTC instant under a session spec —
 * the close-day naming for overnight sessions; the local
 * calendar day when no session spec is configured (back-compat,
 * ADR 0002). */
export function sessionDayKey(
  ts: Date,
  session: ContractSession | null,
  accountTz: string,): string {
  if (!session) return localParts(ts, accountTz).date;
  const p = localParts(ts, session.tz);
  const openMin = minutesOf(session.open);
  const closeMin = minutesOf(session.close);
  const localMin = p.hour * 60 + p.minute;
  // overnight session (open > close): at/after the evening open
  // belongs to the NEXT calendar day's session (the close-day
  // naming); same-day sessions refine nothing
  if (openMin > closeMin && localMin >= openMin) {
    return addDays(p.date, 1);
  }
  return p.date;
}

/** Per-instrument trading-day comparison: two instants are the
 * same trading day when their SESSION day keys (the instrument's
 * session spec when configured, the local calendar day
 * otherwise) match. Mixed accounts keep their current semantics
 * for non-session instruments — the resolution is per
 * instrument, never a global override. */
export function sameTradingDay(
  instrument: string,
  a: Date,
  b: Date,
  userSpecsByRoot: ReadonlyMap<string, UserContractSpec> | Readonly<Record<string, UserContractSpec>>,
  accountTz: string,): boolean {
  const byRoot = userSpecsByRoot instanceof Map
    ? userSpecsByRoot
 : new Map(Object.entries(userSpecsByRoot));
  const userSpec = byRoot.get(contractRoot(instrument));
  const session = userSpec ? sessionOf(userSpec) : null;
  return sessionDayKey(a, session, accountTz) === sessionDayKey(b, session, accountTz);
}
