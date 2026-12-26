import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import type { BacktestBar, SimulatedFill } from "../../backtest/engine.js";
import { canvasColor, withAlpha } from "../lwc-theme.js";
import type { PaletteId } from "../types.js";

export interface PriceLine {
  price: number;
  title: string;
}

const NO_LINES: readonly PriceLine[] = [];

export function StrategyPriceChart({
  bars,
  fills,
  smaPeriod,
  direction,
  palette,
  showMarkers = true,
  precision = 2,
  priceLines = NO_LINES,
  height = 290,
}: {
  bars: BacktestBar[];
  fills: readonly Pick<SimulatedFill, "date" | "side" | "seq">[];
  smaPeriod: number;
  direction: "long" | "short";
  palette: PaletteId;
  showMarkers?: boolean;
  precision?: number;
  priceLines?: readonly PriceLine[];
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || bars.length < 2) return;

    const styles = getComputedStyle(container);
    const up = canvasColor(styles.getPropertyValue("--up").trim() || "#22c55e");
    const down = canvasColor(styles.getPropertyValue("--down").trim() || "#ef4444");
    const primary = canvasColor(styles.getPropertyValue("--primary").trim() || "#60a5fa");
    const border = canvasColor(styles.getPropertyValue("--border").trim() || "#333333");
    const muted = canvasColor(
      styles.getPropertyValue("--muted-foreground").trim() || "#a3a3a3",
    );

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
        vertLines: { color: withAlpha(border, 0.35) },
        horzLines: { color: withAlpha(border, 0.35) },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      borderUpColor: up,
      borderDownColor: down,
      wickUpColor: up,
      wickDownColor: down,
      priceFormat: { type: "price", precision, minMove: 10 ** -precision },
      lastValueVisible: priceLines.length === 0,
      priceLineVisible: priceLines.length === 0,
    });

    for (const line of priceLines) {
      candleSeries.createPriceLine({
        price: line.price,
        title: line.title,
        color: muted,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
      });
    }

    candleSeries.setData(
      bars.map((b) => ({
        time: b.date as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );

    // Trend SMA overlay line
    if (smaPeriod >= 2 && bars.length >= smaPeriod) {
      const smaSeries = chart.addSeries(LineSeries, {
        color: primary,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const smaData: { time: Time; value: number }[] = [];
      let rolling = 0;
      for (let i = 0; i < bars.length; i++) {
        rolling += bars[i]!.close;
        if (i >= smaPeriod) rolling -= bars[i - smaPeriod]!.close;
        if (i >= smaPeriod - 1) {
          smaData.push({
            time: bars[i]!.date as Time,
            value: Math.round((rolling / smaPeriod) * 10000) / 10000,
          });
        }
      }
      smaSeries.setData(smaData);
    }

    // Entry & Exit fill markers on the exact execution bars
    const isEntry = (side: "buy" | "sell") =>
      (direction === "long" && side === "buy") ||
      (direction === "short" && side === "sell");

    const showText = fills.length <= 28;
    const markerSize = fills.length > 40 ? 0.6 : 1;

    const markers: SeriesMarker<Time>[] = fills
      .slice()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq))
      .map((f) => {
        const entry = isEntry(f.side);
        if (entry) {
          return {
            time: f.date as Time,
            position: f.side === "buy" ? "belowBar" : "aboveBar",
            color: up,
            shape: f.side === "buy" ? "arrowUp" : "arrowDown",
            size: markerSize,
            ...(showText ? { text: f.side === "buy" ? "IN" : "SHRT" } : {}),
          };
        }
        return {
          time: f.date as Time,
          position: f.side === "sell" ? "aboveBar" : "belowBar",
          color: down,
          shape: "circle",
          size: markerSize,
          ...(showText ? { text: "OUT" } : {}),
        };
      });

    if (showMarkers) {
      createSeriesMarkers(candleSeries, markers);
    }
    chart.timeScale().fitContent();

    return () => {
      chart.remove();
    };
  }, [bars, fills, smaPeriod, direction, palette, showMarkers, precision, priceLines, height]);

  return <div ref={containerRef} className="w-full" style={{ height }} />;
}
