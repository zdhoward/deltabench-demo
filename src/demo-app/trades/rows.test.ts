import { describe, expect, it } from "vitest";
import { csvHeader, filterAndSort, formatDuration, netByCurrency, type LedgerRow } from "./rows.js";
import { EMPTY_FILTERS, DEFAULT_SORT } from "./table-state.js";

const base: LedgerRow = {
  id: "a",
  instrument: "ES@CME",
  assetClass: "futures",
  currency: "USD",
  direction: "long",
  localDate: "2026-01-05",
  exitMs: Date.UTC(2026, 0, 5, 15),
  netPnl: 100,
  tags: ["a-plus-setup"],
};
const row = (o: Partial<LedgerRow>): LedgerRow => ({ ...base, ...o });

const rows = [
  base,
  row({ id: "b", instrument: "NQ@CME", direction: "short", localDate: "2026-01-06", exitMs: Date.UTC(2026, 0, 6, 15), netPnl: -50, tags: ["fomo"] }),
  row({ id: "c", instrument: "EURUSD@FX", assetClass: "forex", currency: "EUR", localDate: "2026-01-07", exitMs: Date.UTC(2026, 0, 7, 15), netPnl: 0, tags: [] }),
];

const ids = (f: Partial<typeof EMPTY_FILTERS>, sort = DEFAULT_SORT) =>
  filterAndSort(rows, { ...EMPTY_FILTERS, ...f }, sort).map((r) => r.id);

describe("filterAndSort", () => {
  it("returns all rows newest first with no filters", () => {
    expect(ids({})).toEqual(["c", "b", "a"]);
  });

  it("filters on each field", () => {
    expect(ids({ from: "2026-01-06" })).toEqual(["c", "b"]);
    expect(ids({ to: "2026-01-06" })).toEqual(["b", "a"]);
    expect(ids({ instrument: "NQ@CME" })).toEqual(["b"]);
    expect(ids({ assetClass: "forex" })).toEqual(["c"]);
    expect(ids({ direction: "short" })).toEqual(["b"]);
    expect(ids({ outcome: "win" })).toEqual(["a"]);
    expect(ids({ outcome: "loss" })).toEqual(["b"]);
    expect(ids({ outcome: "breakeven" })).toEqual(["c"]);
    expect(ids({ tag: "fomo" })).toEqual(["b"]);
    expect(ids({ q: "eurusd" })).toEqual(["c"]);
    expect(ids({ q: "PLUS" })).toEqual(["a"]);
    expect(ids({ direction: "long", outcome: "loss" })).toEqual([]);
  });

  it("sorts by P&L both ways", () => {
    expect(ids({}, { key: "pnl", dir: "desc" })).toEqual(["a", "c", "b"]);
    expect(ids({}, { key: "pnl", dir: "asc" })).toEqual(["b", "c", "a"]);
  });
});

describe("netByCurrency", () => {
  it("never sums across currencies", () => {
    expect(netByCurrency(rows)).toEqual([
      { currency: "EUR", net: 0 },
      { currency: "USD", net: 50 },
    ]);
  });
});

describe("helpers", () => {
  it("formats durations", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(600)).toBe("10m");
    expect(formatDuration(3_900)).toBe("1h 5m");
    expect(formatDuration(90_000)).toBe("1d 1h");
  });

  it("builds the CSV header from visible columns", () => {
    expect(csvHeader(["date", "pnl"])).toEqual(["LocalDate", "NetPnl", "Currency"]);
  });
});
