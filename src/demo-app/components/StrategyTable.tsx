/**
 * One row per playbook setup with catalog stats over the trades linked
 * to it, the min-N badge, and a receipts button.
 */
import { FileCheck2 } from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import { badgeText, type StrategyRow } from "../report/explorer-rows.js";
import type { ReceiptsSelection } from "../types.js";

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

export function StrategyTable({
  rows,
  currency,
  onInspectReceipts,
}: {
  rows: StrategyRow[];
  currency: string;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  return (
    <div className="rounded border border-border bg-card p-4">
      <h2 className="mb-3 text-base font-semibold">Strategy Performance (Playbook Setups)</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No playbook setups yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3">Setup</th>
                <th scope="col" className="py-2 pr-3 text-right">N</th>
                <th scope="col" className="py-2 pr-3 text-right whitespace-nowrap">Win Rate</th>
                <th scope="col" className="py-2 pr-3 text-right whitespace-nowrap">Net P&L</th>
                <th scope="col" className="py-2 pr-3 text-right whitespace-nowrap">Exp / Trade</th>
                <th scope="col" className="py-2 text-right">Receipts</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const badge = badgeText(row.badge);
                const { stats } = row;
                return (
                  <tr key={row.key} className="border-t border-border hover:bg-accent/40">
                    <td className="py-1.5 pr-3 font-mono font-medium">
                      {row.label}
                      {badge ? (
                        <span className="ml-2 rounded bg-warning/15 px-1 py-0.5 text-[10px] text-warning">
                          {badge}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono tnum">{stats.count}</td>
                    <td className="py-1.5 pr-3 text-right font-mono tnum">{pct(stats.winRate)}</td>
                    <td
                      className={`py-1.5 pr-3 text-right font-mono font-semibold tnum whitespace-nowrap ${
                        stats.netPnl >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {fmtCurrency(stats.netPnl, currency, { signed: true })}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground tnum whitespace-nowrap">
                      {stats.expectancyDollars === null
                        ? "—"
                        : fmtCurrency(stats.expectancyDollars, currency, { signed: true })}
                    </td>
                    <td className="py-1.5 text-right">
                      {row.tradeIds.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectReceipts({
                              title: `Setup: ${row.label}`,
                              subtitle: `${stats.count} closed trades · net ${fmtCurrency(stats.netPnl, currency, { signed: true })}`,
                              tradeIds: row.tradeIds,
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-primary hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <FileCheck2 className="h-3 w-3" aria-hidden="true" />
                          Inspect ({stats.count})
                        </button>
                      ) : (
                        <span className="font-mono text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
