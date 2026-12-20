import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Columns3, Download, ReceiptText, Search } from "lucide-react";
import { csvCell, csvRow, csvText } from "../../lib/csv.js";
import { fmtCurrency } from "../format-money.js";
import { pipDistance } from "../../forex/pips.js";
import type { Trade } from "../../domain/types.js";
import type { ComputedPersonaState, ReceiptsSelection } from "../types.js";
import {
  activeFilterCount,
  applyView,
  clearFilters,
  deleteView,
  overwriteView,
  renameView,
  saveView,
  setFilters,
  toggleColumn,
  TRADE_COLUMNS,
  viewIsModified,
  visibleColumns,
  type DirectionFilter,
  type Outcome,
  type TradeColumnId,
  type TradeFilters,
  type TradesTableState,
} from "../trades/table-state.js";
import {
  csvHeader,
  filterAndSort,
  formatDuration,
  netByCurrency,
  type LedgerRow,
} from "../trades/rows.js";

interface Row extends LedgerRow {
  trade: Trade;
  decimals: number;
  pips: number | null;
}

const inputClass = "rounded border border-input bg-background px-2.5 py-1 text-sm";
const buttonClass =
  "inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground hover:border-primary disabled:cursor-default disabled:opacity-50";
const NUMERIC = new Set<TradeColumnId>(
  TRADE_COLUMNS.filter((c) => c.numeric).map((c) => c.id),
);

function signedPips(t: Trade): number | null {
  const raw = pipDistance(t.entryPrice, t.exitPrice, t.instrument.replace("@FX", ""));
  if (raw === null) return null;
  const favourable = t.direction === "long" ? t.exitPrice >= t.entryPrice : t.exitPrice <= t.entryPrice;
  return favourable ? raw : -raw;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

export function TradesView({
  persona,
  onInspectReceipts,
  onOpenTrade,
  tableState,
  onTableStateChange,
}: {
  persona: ComputedPersonaState;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
  onOpenTrade: (tradeId: string) => void;
  tableState: TradesTableState;
  onTableStateChange: (next: TradesTableState) => void;
}) {
  const [viewName, setViewName] = useState("");
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columnsRef = useRef<HTMLDivElement>(null);
  const columnsButtonRef = useRef<HTMLButtonElement>(null);

  const currency = persona.meta.account.currency;
  const state = tableState;
  const update = onTableStateChange;
  const patch = (p: Partial<TradeFilters>) => update(setFilters(state, p));

  const allRows = useMemo<Row[]>(
    () =>
      persona.trades.map((t) => {
        const inst = persona.instruments.get(t.instrument);
        const forex = inst?.assetClass === "forex";
        return {
          id: t.id,
          instrument: t.instrument,
          assetClass: inst?.assetClass ?? "other",
          currency: inst?.currency ?? currency,
          direction: t.direction,
          localDate: persona.tradeLocalDates.get(t.id) ?? "",
          exitMs: t.exitTs.getTime(),
          netPnl: t.netPnl,
          tags: persona.tradeTags.get(t.id) ?? [],
          trade: t,
          decimals: forex ? 4 : 2,
          pips: forex ? signedPips(t) : null,
        };
      }),
    [persona.trades, persona.instruments, persona.tradeLocalDates, persona.tradeTags, currency],
  );

  const options = useMemo(() => {
    const uniq = (xs: string[]) => [...new Set(xs)].sort();
    return {
      instruments: uniq(allRows.map((r) => r.instrument)),
      assetClasses: uniq(allRows.map((r) => r.assetClass)),
      tags: uniq(allRows.flatMap((r) => [...r.tags])),
    };
  }, [allRows]);

  const filtered = useMemo(
    () => filterAndSort(allRows, state.filters, state.sort),
    [allRows, state.filters, state.sort],
  );
  const totals = netByCurrency(filtered);
  const columns = visibleColumns(state.hiddenColumns);
  const filterCount = activeFilterCount(state.filters);
  const activeView = state.views.find((v) => v.id === state.activeViewId) ?? null;
  const modified = viewIsModified(state);

  useEffect(() => {
    if (!columnsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setColumnsOpen(false);
        columnsButtonRef.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!columnsRef.current?.contains(e.target as Node)) setColumnsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [columnsOpen]);

  function csvCells(r: Row, c: TradeColumnId): string[] {
    const t = r.trade;
    switch (c) {
      case "date": return [csvCell(r.localDate)];
      case "instrument": return [csvText(t.instrument)];
      case "direction": return [csvCell(t.direction)];
      case "qty": return [csvCell(t.qty)];
      case "entry": return [csvCell(t.entryPrice)];
      case "exit": return [csvCell(t.exitPrice)];
      case "r": return [csvCell(t.rMultiple), csvCell(r.pips === null ? null : Number(r.pips.toFixed(1)))];
      case "pnl": return [csvCell(t.netPnl), csvCell(r.currency)];
      case "duration": return [csvCell(t.durationSecs)];
      case "tags": return [csvText(r.tags.join(";"))];
    }
  }

  function handleExportCsv() {
    const header = csvRow(csvHeader(columns));
    const body = filtered.map((r) => csvRow(columns.flatMap((c) => csvCells(r, c)))).join("");
    const blob = new Blob([`\uFEFF${header}${body}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `deltabench-trades-${persona.meta.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function receipts(r: Row) {
    const t = r.trade;
    onInspectReceipts({
      title: `${t.instrument} (${t.direction.toUpperCase()} ${t.qty})`,
      subtitle: `Trade receipt for ${r.localDate} · FIFO position ${t.positionId}`,
      tradeIds: [t.id],
    });
  }

  function cell(r: Row, c: TradeColumnId): ReactNode {
    const t = r.trade;
    switch (c) {
      case "date":
        return <span className="text-muted-foreground">{r.localDate}</span>;
      case "instrument":
        return (
          <span className="whitespace-nowrap font-medium">
            <button
              type="button"
              onClick={() => onOpenTrade(t.id)}
              aria-label={`Review ${t.instrument} ${t.direction} trade on ${r.localDate}`}
              className="cursor-pointer text-left text-primary hover:underline"
            >
              {t.instrument}
            </button>
            <span className="ml-1.5 rounded bg-surface-raised px-1 py-0.5 text-[10px] uppercase text-muted-foreground">
              {r.assetClass}
            </span>
          </span>
        );
      case "direction":
        return (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
              t.direction === "long" ? "bg-up/15 text-up" : "bg-down/15 text-down"
            }`}
          >
            {t.direction}
          </span>
        );
      case "qty":
        return t.qty;
      case "entry":
        return t.entryPrice.toFixed(r.decimals);
      case "exit":
        return t.exitPrice.toFixed(r.decimals);
      case "r":
        return (
          <span className="text-muted-foreground">
            {r.pips !== null
              ? `${r.pips > 0 ? "+" : ""}${r.pips.toFixed(1)}p`
              : t.rMultiple !== null
                ? `${t.rMultiple > 0 ? "+" : ""}${t.rMultiple.toFixed(2)}R`
                : "—"}
          </span>
        );
      case "pnl":
        return (
          <span className={`font-semibold ${t.netPnl >= 0 ? "text-up" : "text-down"}`}>
            {fmtCurrency(t.netPnl, r.currency, { signed: true })}
          </span>
        );
      case "duration":
        return <span className="text-muted-foreground">{formatDuration(t.durationSecs)}</span>;
      case "tags":
        return (
          <div className="flex flex-wrap gap-1">
            {r.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                {tag}
              </span>
            ))}
            {r.tags.length > 3 ? (
              <span className="font-mono text-[10px] text-muted-foreground">+{r.tags.length - 3}</span>
            ) : null}
          </div>
        );
    }
  }

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Trade Ledger</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            FIFO-derived round-trip trades from {persona.fills.length} fills. Open an
            instrument to review the trade, or its receipts for the linked fills and note.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="font-mono text-sm tnum" aria-live="polite">
            Showing <strong>{filtered.length}</strong> of {persona.trades.length}
            {totals.map((t) => (
              <span key={t.currency}>
                {" · "}
                <span className={t.net >= 0 ? "text-up" : "text-down"}>
                  {fmtCurrency(t.net, t.currency, { signed: true })}
                </span>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className={buttonClass}
          >
            <Download className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-card p-3.5">
        <Field id="trades-view" label="Saved view">
          <select
            id="trades-view"
            value={state.activeViewId ?? ""}
            onChange={(e) =>
              update(e.target.value ? applyView(state, e.target.value) : { ...state, activeViewId: null })
            }
            className={`${inputClass} max-w-[14rem]`}
          >
            <option value="">{state.views.length === 0 ? "No saved views" : "None"}</option>
            {state.views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.id === state.activeViewId && modified ? " (modified)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field id="trades-view-name" label={activeView ? "View name" : "New view name"}>
          <input
            id="trades-view-name"
            type="text"
            value={viewName}
            maxLength={60}
            onChange={(e) => setViewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && viewName.trim()) {
                update(saveView(state, viewName));
                setViewName("");
              }
            }}
            placeholder={activeView?.name ?? "e.g. Losing shorts"}
            className={`${inputClass} w-44`}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!viewName.trim()}
            onClick={() => {
              update(saveView(state, viewName));
              setViewName("");
            }}
            className={buttonClass}
          >
            Save as view
          </button>
          {activeView ? (
            <>
              <button
                type="button"
                disabled={!modified}
                onClick={() => update(overwriteView(state, activeView.id))}
                className={buttonClass}
              >
                Update “{activeView.name}”
              </button>
              <button
                type="button"
                disabled={!viewName.trim()}
                onClick={() => {
                  update(renameView(state, activeView.id, viewName));
                  setViewName("");
                }}
                className={buttonClass}
              >
                Rename
              </button>
              <button
                type="button"
                onClick={() => update(deleteView(state, activeView.id))}
                className={buttonClass}
              >
                Delete view
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded border border-border bg-card p-3.5 sm:grid-cols-3 lg:grid-cols-5">
        <div className="col-span-2 space-y-1 sm:col-span-3 lg:col-span-2">
          <label htmlFor="trades-search" className="block text-xs text-muted-foreground">
            Search symbol, tag, or date
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <input
              id="trades-search"
              type="search"
              value={state.filters.q}
              onChange={(e) => patch({ q: e.target.value })}
              placeholder="ES@CME, revenge-trade, 2025-11..."
              className="w-full rounded border border-input bg-background py-1 pl-8 pr-2.5 text-sm"
            />
          </div>
        </div>
        <Field id="trades-from" label="From (local date)">
          <input id="trades-from" type="date" value={state.filters.from} max={state.filters.to || undefined}
            onChange={(e) => patch({ from: e.target.value })} className={`${inputClass} w-full`} />
        </Field>
        <Field id="trades-to" label="To (local date)">
          <input id="trades-to" type="date" value={state.filters.to} min={state.filters.from || undefined}
            onChange={(e) => patch({ to: e.target.value })} className={`${inputClass} w-full`} />
        </Field>
        <Field id="trades-instrument" label="Instrument">
          <select id="trades-instrument" value={state.filters.instrument}
            onChange={(e) => patch({ instrument: e.target.value })} className={`${inputClass} w-full`}>
            <option value="">All instruments</option>
            {options.instruments.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </Field>
        <Field id="trades-asset" label="Asset class">
          <select id="trades-asset" value={state.filters.assetClass}
            onChange={(e) => patch({ assetClass: e.target.value })} className={`${inputClass} w-full`}>
            <option value="">All classes</option>
            {options.assetClasses.map((ac) => <option key={ac} value={ac}>{ac.toUpperCase()}</option>)}
          </select>
        </Field>
        <Field id="trades-direction" label="Direction">
          <select id="trades-direction" value={state.filters.direction}
            onChange={(e) => patch({ direction: e.target.value as DirectionFilter })} className={`${inputClass} w-full`}>
            <option value="">Long and short</option>
            <option value="long">Long</option>
            <option value="short">Short</option>
          </select>
        </Field>
        <Field id="trades-outcome" label="Outcome">
          <select id="trades-outcome" value={state.filters.outcome}
            onChange={(e) => patch({ outcome: e.target.value as Outcome })} className={`${inputClass} w-full`}>
            <option value="">All outcomes</option>
            <option value="win">Winners</option>
            <option value="loss">Losers</option>
            <option value="breakeven">Breakeven</option>
          </select>
        </Field>
        <Field id="trades-tag" label="Tag">
          <select id="trades-tag" value={state.filters.tag}
            onChange={(e) => patch({ tag: e.target.value })} className={`${inputClass} w-full`}>
            <option value="">Any tag</option>
            {options.tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field id="trades-sort" label="Sort">
          <select
            id="trades-sort"
            value={`${state.sort.key}:${state.sort.dir}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":") as ["date" | "pnl", "asc" | "desc"];
              update({ ...state, sort: { key, dir } });
            }}
            className={`${inputClass} w-full`}
          >
            <option value="date:desc">Newest exit</option>
            <option value="date:asc">Oldest exit</option>
            <option value="pnl:desc">Largest gain</option>
            <option value="pnl:asc">Largest loss</option>
          </select>
        </Field>
        <div className="col-span-2 flex flex-wrap items-end justify-between gap-2 sm:col-span-3 lg:col-span-5">
          <span className="font-mono text-xs text-muted-foreground">
            {filterCount === 0 ? "No filters active" : `${filterCount} filter${filterCount === 1 ? "" : "s"} active`}
          </span>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={filterCount === 0}
              onClick={() => update(clearFilters(state))} className={buttonClass}>
              Clear all filters
            </button>
            <div ref={columnsRef} className="relative">
              <button
                ref={columnsButtonRef}
                type="button"
                aria-expanded={columnsOpen}
                aria-controls="trades-columns-menu"
                onClick={() => setColumnsOpen((o) => !o)}
                className={buttonClass}
              >
                <Columns3 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Columns ({columns.length}/{TRADE_COLUMNS.length})
              </button>
              {columnsOpen ? (
                <fieldset
                  id="trades-columns-menu"
                  className="absolute right-0 z-20 mt-1 w-48 space-y-1 rounded border border-border bg-card p-2.5 shadow-lg"
                >
                  <legend className="sr-only">Visible columns</legend>
                  {TRADE_COLUMNS.map((c) => {
                    const shown = columns.includes(c.id);
                    const last = shown && columns.length === 1;
                    return (
                      <label key={c.id} htmlFor={`trades-col-${c.id}`} className="flex items-center gap-2 text-sm">
                        <input
                          id={`trades-col-${c.id}`}
                          type="checkbox"
                          checked={shown}
                          disabled={last}
                          onChange={() =>
                            update({ ...state, hiddenColumns: toggleColumn(state.hiddenColumns, c.id) })
                          }
                        />
                        {c.label}
                      </label>
                    );
                  })}
                  <p className="pt-1 text-[11px] text-muted-foreground">At least one column stays visible.</p>
                </fieldset>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div
        className="relative overflow-x-auto rounded border border-border bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        tabIndex={0}
        role="region"
        aria-label="Trades table, scrolls sideways"
      >
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-surface-raised text-muted-foreground">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className={`whitespace-nowrap px-3 py-2 ${NUMERIC.has(c) ? "text-right" : ""}`}>
                  {TRADE_COLUMNS.find((x) => x.id === c)?.label}
                </th>
              ))}
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Receipts</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No trades match these filters.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="border-t border-border hover:bg-accent/40">
                  {columns.map((c) => (
                    <td
                      key={c}
                      className={`px-3 py-2 font-mono ${NUMERIC.has(c) ? "text-right tnum" : ""} ${c === "date" ? "tnum" : ""}`}
                    >
                      {cell(r, c)}
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => receipts(r)}
                      aria-label={`Receipts for ${r.instrument} ${r.direction} trade on ${r.localDate}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
                    >
                      <ReceiptText className="h-3 w-3" aria-hidden="true" />
                      Receipts
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
