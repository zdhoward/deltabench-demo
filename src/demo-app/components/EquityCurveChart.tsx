import { useEffect, useMemo, useRef } from "react";
import {
  AreaSeries,
  LineSeries,
  createChart,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { canvasColor, withAlpha } from "../lwc-theme.js";
import type { PaletteId } from "../types.js";

export interface EquityPointInput {
  ts: string;
  equity: number;
}

export function EquityCurveChart({
  equity,
  baseline,
  benchmark,
  benchmarkAccent = "muted",
  palette,
  height = 220,
  showUnderwater = false,
}: {
  equity: EquityPointInput[];
  baseline: number;
  benchmark?: EquityPointInput[] | undefined;
  benchmarkAccent?: "muted" | "primary";
  palette: PaletteId;
  height?: number;
  showUnderwater?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ddRef = useRef<HTMLDivElement>(null);

  const underwaterSeries = useMemo(() => {
    let peak = baseline;
    return equity.map((pt) => {
      if (pt.equity > peak) peak = pt.equity;
      const dd = pt.equity - peak; // <= 0
      return { ts: pt.ts, dd: Math.round(dd * 100) / 100 };
    });
  }, [equity, baseline]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || equity.length < 2) return;

    const styles = getComputedStyle(container);
    const up = canvasColor(styles.getPropertyValue("--up").trim() || "#22c55e");
    const down = canvasColor(styles.getPropertyValue("--down").trim() || "#ef4444");
    const primary = canvasColor(styles.getPropertyValue("--primary").trim() || "#60a5fa");
    const border = canvasColor(styles.getPropertyValue("--border").trim() || "#333333");
    const muted = canvasColor(
      styles.getPropertyValue("--muted-foreground").trim() || "#a3a3a3",
    );

    const lastVal = equity[equity.length - 1]!.equity;
    const lineColor = lastVal >= baseline ? up : down;

    const chart = createChart(container, {
      autoSize: true,
      height,
      layout: {
        background: { color: "transparent" },
        textColor: muted,
        attributionLogo: false,
        fontFamily: "JetBrains Mono, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: withAlpha(border, 0.4) },
        horzLines: { color: withAlpha(border, 0.4) },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor,
      topColor: withAlpha(lineColor, 0.25),
      bottomColor: "rgba(0, 0, 0, 0)",
      lineWidth: 2,
      crosshairMarkerBorderColor: lineColor,
      crosshairMarkerBackgroundColor: lineColor,
    });

    areaSeries.createPriceLine({
      price: baseline,
      color: withAlpha(muted, 0.5),
      lineWidth: 1,
      lineStyle: 3,
      axisLabelVisible: true,
      title: "Start",
    });

    const bySec = new Map<number, number>();
    for (const pt of equity) {
      bySec.set(Math.floor(new Date(pt.ts).getTime() / 1000), pt.equity);
    }
    const pts = [...bySec.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
    areaSeries.setData(pts as { time: Time; value: number }[]);

    if (benchmark && benchmark.length >= 2) {
      const benchColor =
        benchmarkAccent === "primary" ? primary : withAlpha(muted, 0.92);
      const benchSeries = chart.addSeries(LineSeries, {
        color: benchColor,
        lineWidth: 2,
        lineStyle: 2,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      const bMap = new Map<number, number>();
      for (const pt of benchmark) {
        bMap.set(Math.floor(new Date(pt.ts).getTime() / 1000), pt.equity);
      }
      const bPts = [...bMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
      benchSeries.setData(bPts as { time: Time; value: number }[]);
    }

    chart.timeScale().fitContent();

    let ddChart: ReturnType<typeof createChart> | null = null;
    if (showUnderwater && ddRef.current) {
      ddChart = createChart(ddRef.current, {
        autoSize: true,
        height: 82,
        layout: {
          background: { color: "transparent" },
          textColor: muted,
          attributionLogo: false,
          fontFamily: "JetBrains Mono, monospace",
          fontSize: 10,
        },
        grid: {
          vertLines: { color: withAlpha(border, 0.3) },
          horzLines: { color: withAlpha(border, 0.3) },
        },
        rightPriceScale: { borderVisible: false },
        timeScale: { visible: false, fixLeftEdge: true, fixRightEdge: true },
      });
      const ddSeries = ddChart.addSeries(AreaSeries, {
        lineColor: down,
        topColor: "rgba(0, 0, 0, 0)",
        bottomColor: withAlpha(down, 0.28),
        lineWidth: 1,
        invertFilledArea: true,
      });
      const ddBySec = new Map<number, number>();
      for (const pt of underwaterSeries) {
        ddBySec.set(Math.floor(new Date(pt.ts).getTime() / 1000), pt.dd);
      }
      const ddPts = [...ddBySec.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
      ddSeries.setData(ddPts as { time: Time; value: number }[]);
      ddChart.timeScale().fitContent();
    }

    return () => {
      chart.remove();
      ddChart?.remove();
    };
  }, [
    equity,
    baseline,
    benchmark,
    benchmarkAccent,
    palette,
    height,
    showUnderwater,
    underwaterSeries,
  ]);

  if (equity.length < 2) {
    return (
      <div className="flex h-40 items-center justify-center rounded border border-border bg-surface-raised text-sm text-muted-foreground">
        Fewer than two equity points to chart.
      </div>
    );
  }

  const firstVal = equity[0]?.equity ?? baseline;
  const lastVal = equity[equity.length - 1]?.equity ?? baseline;
  const pctMove = firstVal !== 0 ? (((lastVal - firstVal) / Math.abs(firstVal)) * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-1.5">
      <div
        ref={containerRef}
        role="img"
        aria-label={`Equity curve from ${firstVal.toFixed(0)} to ${lastVal.toFixed(0)} (${Number(pctMove) >= 0 ? "+" : ""}${pctMove}%)${benchmark && benchmark.length >= 2 ? " with dashed comparison line" : ""}`}
        className="w-full"
        style={{ height }}
      />
      {showUnderwater ? (
        <div className="border-t border-border/60 pt-1">
          <div className="mb-0.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
            <span>UNDERWATER DRAWDOWN (PEAK-TO-TROUGH)</span>
            <span>0 = new equity high</span>
          </div>
          <div ref={ddRef} className="w-full" style={{ height: 82 }} />
        </div>
      ) : null}
    </div>
  );
}
