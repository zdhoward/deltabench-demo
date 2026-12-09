import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { csvCell, csvRow, csvText } from "../../lib/csv.js";
import { fmtCurrency } from "../format-money.js";
import { pipDistance } from "../../forex/pips.js";
import type { ComputedPersonaState, ReceiptsSelection } from "../types.js";

export function TradesView({
  persona,
  onInspectReceipts,
}: {
  persona: ComputedPersonaState;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const [query, setQuery] = useState("");
  const [assetFilter, setAssetFilter] = useState<string>("all");
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "win" | "loss">("all");
  const [sortBy, setSortBy] = useState<"exitDesc" | "pnlDesc" | "pnlAsc">("exitDesc");

  const currency = persona.meta.account.currency;

  const assetClasses = useMemo(() => {
    const set = new Set<string>();
    for (const t of persona.trades) {
      set.add(persona.instruments.get(t.instrument)?.assetClass ?? "other");
    }
    return ["all", ...[...set].sort()];
  }, [persona.trades, persona.instruments]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = persona.trades.filter((t) => {
      if (assetFilter !== "all") {
        const ac = persona.instruments.get(t.instrument)?.assetClass ?? "other";
        if (ac !== assetFilter) return false;
      }
      if (outcomeFilter === "win" && t.netPnl <= 0) return false;
      if (outcomeFilter === "loss" && t.netPnl >= 0) return false;
      if (q) {
        const tags = (persona.tradeTags.get(t.id) ?? []).join(" ").toLowerCase();
        const localDate = persona.tradeLocalDates.get(t.id) ?? "";
        if (
          !t.instrument.toLowerCase().includes(q) &&
          !tags.includes(q) &&
          !localDate.includes(q) &&
          !t.direction.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return list.toSorted((a, b) => {
      if (sortBy === "pnlDesc") return b.netPnl - a.netPnl;
      if (sortBy === "pnlAsc") return a.netPnl - b.netPnl;
      return b.exitTs.getTime() - a.exitTs.getTime();
    });
  }, [
    persona.trades,
    persona.instruments,
    persona.tradeTags,
    persona.tradeLocalDates,
    query,
    assetFilter,
    outcomeFilter,
    sortBy,
  ]);

  const sumNet = filtered.reduce((s, t) => s + t.netPnl, 0);

  function handleExportCsv() {
    const header = csvRow([
      "LocalDate",
      "Instrument",
      "Direction",
      "Qty",
      "EntryPrice",
      "ExitPrice",
      "GrossPnl",
      "Commission",
      "Fees",
      "NetPnl",
      "RMultiple",
      "Tags",
    ]);
    const body = filtered
      .map((t) =>
        csvRow([
          csvCell(persona.tradeLocalDates.get(t.id) ?? ""),
          csvText(t.instrument),
          csvCell(t.direction),
          csvCell(t.qty),
          csvCell(t.entryPrice),
          csvCell(t.exitPrice),
          csvCell(t.grossPnl),
          csvCell(t.commission),
          csvCell(t.fees),
          csvCell(t.netPnl),
          csvCell(t.rMultiple),
          csvText((persona.tradeTags.get(t.id) ?? []).join(";")),
        ]),
      )
      .join("");
    const blob = new Blob([`\uFEFF${header}${body}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `deltabench-trades-${persona.meta.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trade Ledger</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            FIFO-derived round-trip trades from {persona.fills.length} fills. Click
            any row to open its full receipt and linked journal note.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="font-mono text-sm tnum">
            Showing <strong>{filtered.length}</strong> of {persona.trades.length} ·{" "}
            <span className={sumNet >= 0 ? "text-up" : "text-down"}>
              {fmtCurrency(sumNet, currency, { signed: true })}
            </span>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground hover:border-primary disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-primary" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-card p-3.5">
        <div className="min-w-[200px] flex-1 space-y-1">
          <label
            htmlFor="trades-search"
            className="block text-xs text-muted-foreground"
          >
            Search symbol, tag, or date
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              id="trades-search"
              name="trades-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ES@CME, revenge-trade, 2025-11..."
              className="w-full rounded border border-input bg-background py-1 pl-8 pr-2.5 text-sm"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="trades-asset"
            className="block text-xs text-muted-foreground"
          >
            Asset Class
          </label>
          <select
            id="trades-asset"
            name="trades-asset"
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            className="rounded border border-input bg-background px-2.5 py-1 text-sm"
          >
            {assetClasses.map((ac) => (
              <option key={ac} value={ac}>
                {ac === "all" ? "All classes" : ac.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="trades-outcome"
            className="block text-xs text-muted-foreground"
          >
            Outcome
          </label>
          <select
            id="trades-outcome"
            name="trades-outcome"
            value={outcomeFilter}
            onChange={(e) =>
              setOutcomeFilter(e.target.value as "all" | "win" | "loss")
            }
            className="rounded border border-input bg-background px-2.5 py-1 text-sm"
          >
            <option value="all">All outcomes</option>
            <option value="win">Winners only</option>
            <option value="loss">Losers only</option>
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="trades-sort"
            className="block text-xs text-muted-foreground"
          >
            Sort
          </label>
          <select
            id="trades-sort"
            name="trades-sort"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "exitDesc" | "pnlDesc" | "pnlAsc")
            }
            className="rounded border border-input bg-background px-2.5 py-1 text-sm"
          >
            <option value="exitDesc">Newest exit</option>
            <option value="pnlDesc">Largest gain</option>
            <option value="pnlAsc">Largest loss</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded border border-border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-surface-raised text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Local Date</th>
              <th className="px-3 py-2">Instrument</th>
              <th className="px-3 py-2">Dir</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Entry</th>
              <th className="px-3 py-2 text-right">Exit</th>
              <th className="px-3 py-2 text-right">R / Pips</th>
              <th className="px-3 py-2 text-right">Net P&L</th>
              <th className="px-3 py-2">Tags</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => {
              const inst = persona.instruments.get(t.instrument);
              const dec = inst?.assetClass === "forex" ? 4 : 2;
              const tags = persona.tradeTags.get(t.id) ?? [];
              const localDate = persona.tradeLocalDates.get(t.id) ?? "";
              const rawPips =
                inst?.assetClass === "forex"
                  ? pipDistance(t.entryPrice, t.exitPrice, t.instrument.replace("@FX", ""))
                  : null;
              const fxPips =
                rawPips === null
                  ? null
                  : t.direction === "long"
                    ? t.exitPrice >= t.entryPrice
                      ? rawPips
                      : -rawPips
                    : t.exitPrice <= t.entryPrice
                      ? rawPips
                      : -rawPips;
              return (
                <tr
                  key={t.id}
                  className="border-t border-border hover:bg-accent/40"
                >
                  <td className="px-3 py-2 font-mono text-muted-foreground tnum">
                    {localDate}
                  </td>
                  <td className="px-3 py-2 font-mono font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        onInspectReceipts({
                          title: `${t.instrument} (${t.direction.toUpperCase()} ${t.qty})`,
                          subtitle: `Trade receipt for ${localDate} · FIFO position ${t.positionId}`,
                          tradeIds: [t.id],
                        })
                      }
                      className="cursor-pointer text-left text-primary hover:underline"
                    >
                      {t.instrument}
                    </button>
                    {inst ? (
                      <span className="ml-1.5 rounded bg-surface-raised px-1 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {inst.assetClass}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                        t.direction === "long"
                          ? "bg-up/15 text-up"
                          : "bg-down/15 text-down"
                      }`}
                    >
                      {t.direction}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tnum">{t.qty}</td>
                  <td className="px-3 py-2 text-right font-mono tnum">
                    {t.entryPrice.toFixed(dec)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tnum">
                    {t.exitPrice.toFixed(dec)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-muted-foreground tnum">
                    {fxPips !== null
                      ? `${fxPips > 0 ? "+" : ""}${fxPips.toFixed(1)}p`
                      : t.rMultiple !== null
                        ? `${t.rMultiple > 0 ? "+" : ""}${t.rMultiple.toFixed(2)}R`
                        : "—"}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono font-semibold tnum ${
                      t.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(t.netPnl, inst?.currency ?? currency, { signed: true })}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                      {tags.length > 3 ? (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          +{tags.length - 3}
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
