import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { fmtCompactCurrency, fmtCurrency } from "../format-money.js";
import type { LocalCalendarDay } from "../../metrics/local-calendar.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface WeekRow {
  days: ({ date: string; day: LocalCalendarDay | null } | null)[];
  weekNet: number;
  weekTrades: number;
}

interface MonthCalendar {
  month: string;
  monthNet: number;
  monthTrades: number;
  weeks: WeekRow[];
}

function buildCalendars(days: LocalCalendarDay[]): MonthCalendar[] {
  if (days.length === 0) return [];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))].sort();

  return months.map((month) => {
    const [yStr, mStr] = month.split("-");
    const year = Number(yStr);
    const mIdx = Number(mStr) - 1;
    const firstDow = new Date(Date.UTC(year, mIdx, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, mIdx + 1, 0)).getUTCDate();

    const flat: ({ date: string; day: LocalCalendarDay | null } | null)[] = [];
    for (let i = 0; i < firstDow; i++) flat.push(null);
    let monthNet = 0;
    let monthTrades = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${month}-${String(d).padStart(2, "0")}`;
      const found = byDate.get(iso) ?? null;
      if (found) {
        monthNet += found.netPnl;
        monthTrades += found.tradeCount;
      }
      flat.push({ date: iso, day: found });
    }
    while (flat.length % 7 !== 0) flat.push(null);

    const weeks: WeekRow[] = [];
    for (let i = 0; i < flat.length; i += 7) {
      const slice = flat.slice(i, i + 7);
      let weekNet = 0;
      let weekTrades = 0;
      for (const cell of slice) {
        if (cell?.day) {
          weekNet += cell.day.netPnl;
          weekTrades += cell.day.tradeCount;
        }
      }
      weeks.push({ days: slice, weekNet, weekTrades });
    }

    return { month, monthNet, monthTrades, weeks };
  });
}

export function CalendarHeatmap({
  calendar,
  currency,
  selectedDate,
  onSelect,
}: {
  calendar: LocalCalendarDay[];
  currency: string;
  selectedDate: string | null;
  onSelect: (date: string) => void;
}) {
  const months = useMemo(() => buildCalendars(calendar), [calendar]);
  const [monthIdx, setMonthIdx] = useState<number>(() =>
    Math.max(0, months.length - 1),
  );
  const maxAbs = useMemo(
    () => Math.max(...calendar.map((d) => Math.abs(d.netPnl)), 1),
    [calendar],
  );

  const safeIdx = Math.min(monthIdx, Math.max(0, months.length - 1));
  const active = months[safeIdx];

  if (!active) {
    return (
      <p className="text-sm text-muted-foreground">No closed trading days yet.</p>
    );
  }

  return (
    <div className="space-y-3">
      {/* Month selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => setMonthIdx(Math.max(0, safeIdx - 1))}
            aria-label="Previous month"
            className="rounded border border-border bg-surface-raised p-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex flex-wrap gap-1">
            {months.map((m, i) => (
              <button
                key={m.month}
                type="button"
                onClick={() => setMonthIdx(i)}
                className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-xs transition-colors ${
                  i === safeIdx
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.month}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={safeIdx >= months.length - 1}
            onClick={() => setMonthIdx(Math.min(months.length - 1, safeIdx + 1))}
            aria-label="Next month"
            className="rounded border border-border bg-surface-raised p-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="font-mono text-xs tnum">
          Month Net:{" "}
          <span
            className={`font-semibold ${
              active.monthNet >= 0 ? "text-up" : "text-down"
            }`}
          >
            {fmtCurrency(active.monthNet, currency, { signed: true })}
          </span>{" "}
          <span className="text-muted-foreground">
            ({active.monthTrades} trades)
          </span>
        </div>
      </div>

      {/* 7 days + Weekly Total column */}
      <div className="overflow-x-auto">
        <div className="min-w-[600px] space-y-1">
          <div className="grid grid-cols-8 gap-1.5 font-mono text-[10px] uppercase text-muted-foreground">
            {WEEKDAYS.map((w) => (
              <div key={w} className="px-1 text-center">
                {w}
              </div>
            ))}
            <div className="px-1 text-right">Week Total</div>
          </div>

          {active.weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-cols-8 gap-1.5">
              {week.days.map((cell, cIdx) => {
                if (!cell) {
                  return (
                    <div
                      key={cIdx}
                      className="h-14 rounded border border-transparent bg-transparent"
                    />
                  );
                }
                const dayNum = Number(cell.date.slice(8, 10));
                if (!cell.day) {
                  return (
                    <div
                      key={cIdx}
                      className="flex h-14 flex-col justify-between rounded border border-border/50 bg-surface-raised/30 p-1.5"
                    >
                      <span className="font-mono text-[10px] text-muted-foreground/60">
                        {dayNum}
                      </span>
                    </div>
                  );
                }

                const intensity = Math.min(1, Math.abs(cell.day.netPnl) / maxAbs);
                const isPos = cell.day.netPnl >= 0;
                const bg = isPos
                  ? `rgba(34, 197, 94, ${(0.12 + 0.34 * intensity).toFixed(2)})`
                  : `rgba(239, 68, 68, ${(0.12 + 0.34 * intensity).toFixed(2)})`;
                const isSelected = selectedDate === cell.date;

                return (
                  <button
                    key={cIdx}
                    type="button"
                    onClick={() => onSelect(cell.date)}
                    title={`${cell.date} · ${fmtCurrency(cell.day.netPnl, currency, { signed: true })} (${cell.day.tradeCount} trade${cell.day.tradeCount === 1 ? "" : "s"})`}
                    style={{ backgroundColor: bg }}
                    className={`flex h-14 cursor-pointer flex-col justify-between rounded border p-1.5 text-left transition-all hover:brightness-110 ${
                      isSelected
                        ? "border-primary ring-2 ring-primary/60"
                        : isPos
                          ? "border-up/40"
                          : "border-down/40"
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-foreground/80">{dayNum}</span>
                      <span className="text-muted-foreground">
                        {cell.day.tradeCount}t
                      </span>
                    </div>
                    <div
                      className={`font-mono text-xs font-semibold leading-none tnum ${
                        isPos ? "text-up" : "text-down"
                      }`}
                    >
                      {fmtCompactCurrency(cell.day.netPnl, currency)}
                    </div>
                  </button>
                );
              })}

              {/* Weekly subtotal cell */}
              <div className="flex h-14 flex-col justify-between rounded border border-border bg-surface-raised p-1.5 text-right">
                <span className="font-mono text-[10px] text-muted-foreground">
                  W{wIdx + 1} · {week.weekTrades}t
                </span>
                <span
                  className={`font-mono text-xs font-semibold tnum ${
                    week.weekTrades === 0
                      ? "text-muted-foreground"
                      : week.weekNet >= 0
                        ? "text-up"
                        : "text-down"
                  }`}
                >
                  {week.weekTrades === 0
                    ? "—"
                    : fmtCompactCurrency(week.weekNet, currency)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
