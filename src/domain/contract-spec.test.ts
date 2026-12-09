/**
 * the contract-spec resolver laws, the
 * test-first authoring: the pure module every math surface
 * resolves through (calculator, exposure, trades, pre-trade).
 * Client-safe: no DB, no node builtins.
 */
import { describe, expect, it } from "vitest";

import {
  contractMonth,
  multiplier,
  resolveContractSpec,
  sessionDayKey,
  sameTradingDay,
  tickValue,
  type UserContractSpec,
} from "./contract-spec.js";

/** a user spec shaped like the settings surface writes it */
function spec(over: Partial<UserContractSpec> = {}): UserContractSpec {
  return {
    root: "ES",
    tickSize: 0.5,
    pointValue: 50,
    ...over,
  };
}

describe("resolveContractSpec — the resolution ORDER law", () => {
  it("user spec wins over the seed for the configured root", () => {
    const resolved = resolveContractSpec({ ES: spec() }, "ES 12-25");
    expect(resolved.source).toBe("user");
    expect(resolved.assetClass).toBe("futures");
    expect(resolved.tickSize).toBe(0.5);
    expect(resolved.pointValue).toBe(50);
    expect(resolved.month).toBe("12-25");
  });

  it("seed resolves unconfigured roots — never blocked, labeled seed", () => {
    const resolved = resolveContractSpec({}, "NQ 03-26");
    expect(resolved.source).toBe("seed");
    expect(resolved.assetClass).toBe("futures");
    expect(resolved.pointValue).toBe(20);
    expect(resolved.tickSize).toBe(0.25);
  });

  it("unknown roots stay the honest stub — pointValue 1, never fabricated", () => {
    const resolved = resolveContractSpec({}, "XYZ 06-26");
    expect(resolved.source).toBe("stub");
    expect(resolved.pointValue).toBe(1);
    expect(resolved.tickSize).toBeNull();
  });

  it("the user's root spec covers EVERY contract month of the root", () => {
    for (const raw of ["ES", "es", "ES 12-25", "ES 03-26", "ES@CME"]) {
      const resolved = resolveContractSpec({ ES: spec() }, raw);
      expect(resolved.source, raw).toBe("user");
      expect(resolved.pointValue).toBe(50);
    }
  });

  it("a user session spec rides the resolution; absent stays null (honest default)", () => {
    const withSession = spec({
      sessionOpen: "17:00",
      sessionClose: "16:00",
      sessionTz: "America/Chicago",
    });
    expect(resolveContractSpec({ ES: withSession }, "ES").session?.open).toBe("17:00");
    expect(resolveContractSpec({ ES: spec() }, "ES").session).toBeNull();
  });
});

describe("derivations — tick value and multiplier are DERIVED, never configured", () => {
  it("tick value = tickSize × pointValue", () => {
    expect(tickValue(0.25, 50)).toBe(12.5);
    expect(tickValue(0.5, 50)).toBe(25);
  });

  it("multiplier = pointValue for exchange-traded futures", () => {
    expect(multiplier(50)).toBe(50);
  });
});

describe("contractMonth — the rollover naming law", () => {
  it("parses NT8 contract months", () => {
    expect(contractMonth("ES 12-25")).toBe("12-25");
    expect(contractMonth("NQ 03-26")).toBe("03-26");
  });

  it("bare roots and canonical symbols carry NO month — null, never invented", () => {
    expect(contractMonth("ES")).toBeNull();
    expect(contractMonth("ES@CME")).toBeNull();
  });
});

describe("sessionDayKey — the session-boundary math", () => {
  const session = {
    open: "17:00",
    close: "16:00",
    tz: "America/Chicago",
  } as const;

  it("a fill AFTER the evening open belongs to the NEXT calendar day's session", () => {
    // Tuesday 2026-10-06 17:05 Chicago = 22:05 UTC (CDT, UTC-5)
    const ts = new Date("2026-10-06T22:05:00Z");
    expect(sessionDayKey(ts, session, "America/Chicago")).toBe("2026-10-07");
  });

  it("a fill before the evening open is the SAME day's session", () => {
    // Tuesday 2026-10-06 10:00 Chicago
    const ts = new Date("2026-10-06T15:00:00Z");
    expect(sessionDayKey(ts, session, "America/Chicago")).toBe("2026-10-06");
  });

  it("no session spec = the ADR 0002 local calendar day (back-compat)", () => {
    const ts = new Date("2026-10-06T22:05:00Z");
    expect(sessionDayKey(ts, null, "America/Chicago")).toBe("2026-10-06");
    expect(sessionDayKey(ts, null, "UTC")).toBe("2026-10-06");
  });

  it("the overnight session crosses midnight UTC — the day key is the SESSION's local day", () => {
    // Wednesday 2026-10-07 02:00 Chicago (still Tuesday's ES session)
    const ts = new Date("2026-10-07T07:00:00Z");
    expect(sessionDayKey(ts, session, "America/Chicago")).toBe("2026-10-07");
  });
});

describe("sameTradingDay — the per-instrument today law", () => {
  const esUserSpec = spec({ sessionOpen: "17:00", sessionClose: "16:00", sessionTz: "America/Chicago" });

  it("two fills inside the SAME overnight session are the same trading day (the close-day naming)", () => {
    const tueEvening = new Date("2026-10-06T22:05:00Z"); // Tue 17:05 CT → Wed's session
    const wedMorning = new Date("2026-10-07T15:00:00Z"); // Wed 10:00 CT → Wed's session
    expect(sameTradingDay("ES 12-25", tueEvening, wedMorning, { ES: esUserSpec }, "America/Chicago")).toBe(true);
  });

  it("an afternoon close and that evening's open are DIFFERENT sessions (the close-day boundary)", () => {
    const tueAfternoon = new Date("2026-10-06T19:00:00Z"); // Tue 14:00 CT → Tue's session
    const tueEvening = new Date("2026-10-06T22:05:00Z"); // Tue 17:05 CT → Wed's session
    expect(sameTradingDay("ES 12-25", tueAfternoon, tueEvening, { ES: esUserSpec }, "America/Chicago")).toBe(false);
  });

  it("yesterday evening's session is NOT today's session (overnight boundary)", () => {
    const now = new Date("2026-10-06T22:05:00Z"); // Tue 17:05 CT = Wed session
    const yesterdayEvening = new Date("2026-10-05T22:05:00Z"); // Mon 17:05 CT = Tue session
    expect(sameTradingDay("ES 12-25", yesterdayEvening, now, { ES: esUserSpec }, "America/Chicago")).toBe(false);
  });

  it("instruments without session specs keep the local calendar day (back-compat)", () => {
    const now = new Date("2026-10-06T22:05:00Z");
    const sameUtcDay = new Date("2026-10-06T12:00:00Z");
    const otherDay = new Date("2026-10-05T12:00:00Z");
    expect(sameTradingDay("AAPL", sameUtcDay, now, {}, "America/Chicago")).toBe(true);
    expect(sameTradingDay("AAPL", otherDay, now, {}, "America/Chicago")).toBe(false);
  });
});
