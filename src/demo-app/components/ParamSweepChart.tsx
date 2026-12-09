import { fmtCompactCurrency, fmtCurrency } from "../format-money.js";

export interface SweepCellItem {
  sweptValue: number;
  isBase: boolean;
  tradeCount: number | null;
  winRate: number | null;
  maxDrawdownAbs: number | null;
  netPnl: number | null;
}

export function ParamSweepChart({
  cells,
  currency,
}: {
  cells: SweepCellItem[];
  currency: string;
}) {
  const maxAbs = Math.max(...cells.map((c) => Math.abs(c.netPnl ?? 0)), 1);

  return (
    <div className="space-y-2">
      <div className="font-mono text-[11px] text-muted-foreground">
        Adjacent SMA Period Stability (look for a plateau, not a single spike)
      </div>
      <div className="grid grid-cols-5 gap-2">
        {cells.map((cell) => {
          const val = cell.netPnl ?? 0;
          const isPos = val >= 0;
          const pct = Math.max(10, (Math.abs(val) / maxAbs) * 100);
          return (
            <div
              key={cell.sweptValue}
              className={`flex flex-col justify-between rounded border p-2.5 ${
                cell.isBase
                  ? "border-primary bg-primary/10"
                  : "border-border bg-surface-raised"
              }`}
              title={`SMA ${cell.sweptValue}: ${fmtCurrency(val, currency, { signed: true })}`}
            >
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="font-semibold">SMA {cell.sweptValue}</span>
                {cell.isBase ? (
                  <span className="rounded bg-primary/20 px-1 text-[9px] text-primary">
                    BASE
                  </span>
                ) : null}
              </div>
              <div className="my-2 flex h-16 items-end">
                <div
                  className={`w-full rounded-sm ${isPos ? "bg-up/75" : "bg-down/75"}`}
                  style={{ height: `${pct.toFixed(0)}%` }}
                />
              </div>
              <div
                className={`font-mono text-xs font-semibold tnum ${
                  isPos ? "text-up" : "text-down"
                }`}
              >
                {fmtCompactCurrency(val, currency)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {cell.tradeCount ?? 0}t ·{" "}
                {cell.winRate !== null ? `${(cell.winRate * 100).toFixed(0)}%` : "—"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
