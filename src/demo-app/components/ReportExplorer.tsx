/**
 * Cross-dimension explorer for one currency: one dimension at a time,
 * one row per bucket. Figures come from `buildExplorer`; this only
 * formats them. Each bucket carries the min-N badge and opens its trades.
 */
import { useState } from "react";
import { FileCheck2 } from "lucide-react";
import {
  EXPLORER_DIMENSIONS,
  type ExplorerBucket,
  type ExplorerCurrency,
  type ExplorerDimension,
} from "../../metrics/dimensions.js";
import { fmtCurrency } from "../format-money.js";
import { badgeText } from "../report/explorer-rows.js";
import type { ReceiptsSelection } from "../types.js";

const DIMENSION_LABELS: Record<ExplorerDimension, string> = {
  hour: "Hour of day",
  weekday: "Weekday",
  hold: "Hold time",
  symbol: "Symbol",
  direction: "Direction",
  size: "Quantity",
  session: "Session",
  strategy: "Strategy",
};

const COLUMNS = ["Bucket", "Trades", "Win rate", "Net P&L", "Avg P&L / trade", "Profit factor"];

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function profitFactorCell(b: ExplorerBucket): string {
  if (b.profitFactor !== null) return b.profitFactor.toFixed(2);
  return b.wins > 0 && b.losses === 0 ? "∞" : "—";
}

function ExplorerBars({ buckets, currency }: { buckets: ExplorerBucket[]; currency: string }) {
  const max = Math.max(...buckets.map((b) => Math.abs(b.netPnl)), 0);
  return (
    <ul aria-label={`Net P&L by bucket (${currency})`} className="space-y-1">
      {buckets.map((b) => {
        const width = max === 0 ? 0 : (Math.abs(b.netPnl) / max) * 50;
        const up = b.netPnl >= 0;
        return (
          <li key={b.key} className="grid grid-cols-[5.5rem_1fr] items-center gap-2 font-mono text-[11px]">
            <span className="truncate text-muted-foreground">{b.label}</span>
            <span className="relative h-3 rounded-sm bg-surface-raised">
              <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 ${up ? "left-1/2 bg-up" : "right-1/2 bg-down"}`}
                style={{ width: `${width}%` }}
              />
              <span className="sr-only">{fmtCurrency(b.netPnl, currency, { signed: true })}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function ReportExplorer({
  section,
  onInspectReceipts,
}: {
  section: ExplorerCurrency;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const { currency, dimensions } = section;
  const [dimension, setDimension] = useState<ExplorerDimension>("hour");
  const selectId = `explorer-dimension-${currency}`;
  const buckets = dimensions[dimension];

  return (
    <div className="space-y-3 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Explorer · {currency}</h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <label htmlFor={selectId}>Dimension</label>
          <select
            id={selectId}
            value={dimension}
            onChange={(e) => setDimension(e.target.value as ExplorerDimension)}
            className={`rounded border border-border bg-background px-2 py-1 text-foreground ${FOCUS}`}
          >
            {EXPLORER_DIMENSIONS.map((d) => (
              <option key={d} value={d}>
                {DIMENSION_LABELS[d]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Pick one dimension to see how closed trades split across it. Hour and weekday use each
        trade's entry time in the account's timezone; sessions use fixed UTC windows. Every
        figure is computed over that bucket's trades only.
      </p>
      {buckets.length === 0 ? (
        <p className="text-sm text-muted-foreground">No closed trades yet.</p>
      ) : (
        <>
          <ExplorerBars buckets={buckets} currency={currency} />
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  {COLUMNS.map((h, i) => (
                    <th key={h} scope="col" className={`py-2 pr-3 whitespace-nowrap ${i > 0 ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="py-2 text-right">
                    Receipts
                  </th>
                </tr>
              </thead>
              <tbody>
                {buckets.map((b) => {
                  const badge = badgeText(b.badge);
                  return (
                    <tr key={b.key} className="border-t border-border">
                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap">
                        {b.label}
                        {badge ? (
                          <span className="ml-2 rounded bg-warning/15 px-1 py-0.5 text-[10px] text-warning">
                            {badge}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum">{b.count}</td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum">
                        {b.winRate === null ? "—" : `${(b.winRate * 100).toFixed(1)}%`}
                      </td>
                      <td
                        className={`py-1.5 pr-3 text-right font-mono tnum whitespace-nowrap ${
                          b.netPnl >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {fmtCurrency(b.netPnl, currency, { signed: true })}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum whitespace-nowrap">
                        {b.expectancy === null ? "—" : fmtCurrency(b.expectancy, currency, { signed: true })}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tnum">{profitFactorCell(b)}</td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onInspectReceipts({
                              title: `${DIMENSION_LABELS[dimension]}: ${b.label}`,
                              subtitle: `${b.count} closed trades · net ${fmtCurrency(b.netPnl, currency, { signed: true })}`,
                              tradeIds: b.tradeIds,
                            })
                          }
                          className={`inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-primary hover:border-primary ${FOCUS}`}
                        >
                          <FileCheck2 className="h-3 w-3" aria-hidden="true" />
                          Inspect ({b.count})
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
