import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  applyView,
  clearFilters,
  deleteView,
  initialTradesTableState,
  overwriteView,
  renameView,
  saveView,
  setFilters,
  toggleColumn,
  TRADE_COLUMNS,
  viewIsModified,
  visibleColumns,
  type TradeColumnId,
} from "./table-state.js";

describe("filters", () => {
  it("counts only set filters and clears all", () => {
    let s = initialTradesTableState();
    expect(activeFilterCount(s.filters)).toBe(0);
    s = setFilters(s, { tag: "fomo", from: "2026-01-02", q: "  " });
    expect(activeFilterCount(s.filters)).toBe(2);
    expect(activeFilterCount(clearFilters(s).filters)).toBe(0);
  });
});

describe("columns", () => {
  it("hides and shows a column", () => {
    const hidden = toggleColumn([], "qty");
    expect(visibleColumns(hidden)).not.toContain("qty");
    expect(toggleColumn(hidden, "qty")).toEqual([]);
  });

  it("always keeps one column visible", () => {
    const allButOne = TRADE_COLUMNS.map((c) => c.id).slice(1) as TradeColumnId[];
    expect(toggleColumn(allButOne, "date")).toEqual(allButOne);
    expect(visibleColumns(allButOne)).toEqual(["date"]);
  });
});

describe("saved views", () => {
  it("saves, applies, overwrites, renames and deletes", () => {
    let s = setFilters(initialTradesTableState(), { outcome: "loss" });
    s = { ...s, hiddenColumns: ["tags"], sort: { key: "pnl", dir: "asc" } };
    s = saveView(s, "  Losers   first ");
    expect(s.views).toHaveLength(1);
    const id = s.views[0]!.id;
    expect(s.views[0]!.name).toBe("Losers first");
    expect(s.activeViewId).toBe(id);

    s = clearFilters({ ...s, hiddenColumns: [] });
    expect(viewIsModified(s)).toBe(true);
    s = applyView(s, id);
    expect(s.filters.outcome).toBe("loss");
    expect(s.hiddenColumns).toEqual(["tags"]);
    expect(s.sort).toEqual({ key: "pnl", dir: "asc" });
    expect(viewIsModified(s)).toBe(false);

    s = overwriteView(setFilters(s, { direction: "short" }), id);
    expect(s.views[0]!.filters.direction).toBe("short");

    s = saveView(s, "Other");
    const other = s.views[1]!.id;
    expect(other).not.toBe(id);
    expect(renameView(s, other, "Losers first")).toBe(s);
    s = renameView(s, other, "Shorts");
    expect(s.views.map((v) => v.name)).toEqual(["Losers first", "Shorts"]);

    s = saveView(setFilters(s, { tag: "fomo" }), "Shorts");
    expect(s.views).toHaveLength(2);
    expect(s.views[1]!.filters.tag).toBe("fomo");

    s = deleteView(s, other);
    expect(s.views.map((v) => v.id)).toEqual([id]);
    expect(s.activeViewId).toBeNull();
  });

  it("ignores blank names and keeps state serialisable", () => {
    const s = initialTradesTableState();
    expect(saveView(s, "   ")).toBe(s);
    const saved = saveView(s, "A");
    expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
  });
});
