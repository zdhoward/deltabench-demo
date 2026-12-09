import { useMemo } from "react";
import { localParts } from "../../lib/local-time.js";
import type { Trade } from "../../domain/types.js";
import { fmtCompactCurrency, fmtCurrency } from "../format-money.js";

interface Bucket {
  label: string;
  netPnl: number;
  count: number;
  wins: number;
}

const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SessionPnlChart({
  trades,
  timeZone,
  currency,
}: {
  trades: Trade[];
  timeZone: string;
  currency: string;
}) {
  const { byHour, byDow } = useMemo(() => {
    const hourMap = new Map<number, Bucket>();
    const dowMap = new Map<number, Bucket>();

    for (const t of trades) {
      const lp = localParts(t.exitTs, timeZone);
      const h = lp.hour;
      const hCur = hourMap.get(h) ?? {
        label: `${String(h).padStart(2, "0")}:00`,
        netPnl: 0,
        count: 0,
        wins: 0,
      };
      hCur.netPnl += t.netPnl;
      hCur.count += 1;
      if (t.netPnl > 0) hCur.wins += 1;
      hourMap.set(h, hCur);

      const dow = new Date(`${lp.date}T12:00:00Z`).getUTCDay();
      const dCur = dowMap.get(dow) ?? {
        label: DOW_LABELS[dow] ?? "Day",
        netPnl: 0,
        count: 0,
        wins: 0,
      };
      dCur.netPnl += t.netPnl;
      dCur.count += 1;
      if (t.netPnl > 0) dCur.wins += 1;
      dowMap.set(dow, dCur);
    }

    return {
      byHour: [...hourMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v),
      byDow: [1, 2, 3, 4, 5]
        .map((d) => dowMap.get(d))
        .filter((v): v is Bucket => v !== undefined),
    };
  }, [trades, timeZone]);

  const maxHourAbs = Math.max(...byHour.map((b) => Math.abs(b.netPnl)), 1);
  const maxDowAbs = Math.max(...byDow.map((b) => Math.abs(b.netPnl)), 1);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">P&L by Local Hour ({timeZone})</h3>
          <span className="font-mono text-[11px] text-muted-foreground">
            Spot morning edge vs. afternoon fade
          </span>
        </div>
        <div className="space-y-2">
          {byHour.map((b) => {
            const pctWidth = Math.max(4, (Math.abs(b.netPnl) / maxHourAbs) * 100);
            const isPos = b.netPnl >= 0;
            const wr = b.count > 0 ? Math.round((b.wins / b.count) * 100) : 0;
            return (
              <div key={b.label} className="grid grid-cols-[54px_1fr_92px] items-center gap-2 text-xs">
                <span className="font-mono text-muted-foreground">{b.label}</span>
                <div className="h-5 overflow-hidden rounded-sm bg-surface-raised">
                  <div
                    className={`h-full rounded-sm ${isPos ? "bg-up/70" : "bg-down/70"}`}
                    style={{ width: `${pctWidth.toFixed(1)}%` }}
                    title={`${b.label}: ${fmtCurrency(b.netPnl, currency, { signed: true })} (${b.count} trades, ${wr}% WR)`}
                  />
                </div>
                <span
                  className={`text-right font-mono text-[11px] font-medium tnum ${
                    isPos ? "text-up" : "text-down"
                  }`}
                >
                  {fmtCompactCurrency(b.netPnl, currency)} ({b.count}t)
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">P&L by Day of Week</h3>
          <span className="font-mono text-[11px] text-muted-foreground">
            Account-local close day
          </span>
        </div>
        <div className="space-y-2">
          {byDow.map((b) => {
            const pctWidth = Math.max(4, (Math.abs(b.netPnl) / maxDowAbs) * 100);
            const isPos = b.netPnl >= 0;
            const wr = b.count > 0 ? Math.round((b.wins / b.count) * 100) : 0;
            return (
              <div key={b.label} className="grid grid-cols-[54px_1fr_110px] items-center gap-2 text-xs">
                <span className="font-mono text-muted-foreground">{b.label}</span>
                <div className="h-5 overflow-hidden rounded-sm bg-surface-raised">
                  <div
                    className={`h-full rounded-sm ${isPos ? "bg-up/70" : "bg-down/70"}`}
                    style={{ width: `${pctWidth.toFixed(1)}%` }}
                  />
                </div>
                <span
                  className={`text-right font-mono text-[11px] font-medium tnum ${
                    isPos ? "text-up" : "text-down"
                  }`}
                >
                  {fmtCompactCurrency(b.netPnl, currency)} · {wr}%
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
