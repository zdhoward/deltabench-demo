import { useMemo } from "react";
import type { BacktestTradeView } from "../../backtest/engine.js";
import { fmtCompactCurrency } from "../format-money.js";

/**
 * Seeded Monte Carlo Equity Fan Chart (p05 / p25 / p50 / p75 / p95 shaded bands)
 * computed deterministically over trade-return bootstrap paths from the
 * backtest's recorded trades so path dispersion is immediately visual.
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function MonteCarloFanChart({
  trades,
  startingEquity,
  seed,
  runs,
  currency,
}: {
  trades: BacktestTradeView[];
  startingEquity: number;
  seed: string;
  runs: number;
  currency: string;
}) {
  const fan = useMemo(() => {
    const n = trades.length;
    if (n < 2) return null;
    const pnls = trades.map((t) => t.netPnl);
    const rand = mulberry32(seedFromString(`${seed}::fan::${n}`));
    const pathCount = Math.min(Math.max(runs, 50), 400);

    // Base actual equity path
    const basePath: number[] = [startingEquity];
    let eq = startingEquity;
    for (const p of pnls) {
      eq += p;
      basePath.push(eq);
    }

    // Generate bootstrap equity matrix [step][path]
    const atStep: number[][] = Array.from({ length: n + 1 }, () => []);
    for (let r = 0; r < pathCount; r++) {
      let cur = startingEquity;
      atStep[0]!.push(cur);
      for (let s = 1; s <= n; s++) {
        const pick = pnls[Math.floor(rand() * n)]!;
        cur += pick;
        atStep[s]!.push(cur);
      }
    }

    const quantile = (sorted: number[], q: number) =>
      sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]!;

    const p05: number[] = [];
    const p25: number[] = [];
    const p50: number[] = [];
    const p75: number[] = [];
    const p95: number[] = [];

    for (let s = 0; s <= n; s++) {
      const sorted = atStep[s]!.sort((a, b) => a - b);
      p05.push(quantile(sorted, 0.05));
      p25.push(quantile(sorted, 0.25));
      p50.push(quantile(sorted, 0.5));
      p75.push(quantile(sorted, 0.75));
      p95.push(quantile(sorted, 0.95));
    }

    const allVals = [...p05, ...p95, ...basePath];
    const minY = Math.min(...allVals);
    const maxY = Math.max(...allVals);
    return { n, basePath, p05, p25, p50, p75, p95, minY, maxY, pathCount };
  }, [trades, startingEquity, seed, runs]);

  if (!fan) {
    return (
      <div className="flex h-44 items-center justify-center rounded border border-border bg-surface-raised text-xs text-muted-foreground">
        Need at least 2 simulated trades to plot Monte Carlo fan.
      </div>
    );
  }

  const W = 720;
  const H = 200;
  const padL = 62;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const spanY = Math.max(1, fan.maxY - fan.minY);

  const xOf = (i: number) => padL + (i / fan.n) * plotW;
  const yOf = (v: number) => padT + (1 - (v - fan.minY) / spanY) * plotH;

  const polyline = (arr: number[]) =>
    arr.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");

  const bandPolygon = (upper: number[], lower: number[]) => {
    const top = upper.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
    const bot = [...lower]
      .reverse()
      .map((v, i) => `${xOf(lower.length - 1 - i).toFixed(1)},${yOf(v).toFixed(1)}`);
    return [...top, ...bot].join(" ");
  };

  const yTicks = [fan.minY, fan.minY + spanY * 0.5, fan.maxY];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
        <span>
          Bootstrap Equity Fan ({fan.pathCount} paths × {fan.n} trades)
        </span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-primary/20" /> p05–p95
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-primary/40" /> p25–p75
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-primary" /> p50 median
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-up" /> base run
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-52 w-full rounded border border-border bg-surface-raised/60"
        role="img"
        aria-label="Monte Carlo equity percentile fan chart"
      >
        {yTicks.map((val, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              x2={W - padR}
              y1={yOf(val)}
              y2={yOf(val)}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={yOf(val) + 3}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtCompactCurrency(val, currency, { signed: false })}
            </text>
          </g>
        ))}

        {/* Starting equity baseline */}
        {startingEquity >= fan.minY && startingEquity <= fan.maxY ? (
          <line
            x1={padL}
            x2={W - padR}
            y1={yOf(startingEquity)}
            y2={yOf(startingEquity)}
            stroke="var(--muted-foreground)"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
          />
        ) : null}

        {/* Outer p05-p95 band */}
        <polygon
          points={bandPolygon(fan.p95, fan.p05)}
          fill="var(--primary)"
          fillOpacity="0.14"
        />
        {/* Inner p25-p75 band */}
        <polygon
          points={bandPolygon(fan.p75, fan.p25)}
          fill="var(--primary)"
          fillOpacity="0.26"
        />
        {/* Median p50 line */}
        <polyline
          points={polyline(fan.p50)}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.8"
          strokeDasharray="4 2"
        />
        {/* Base run line */}
        <polyline
          points={polyline(fan.basePath)}
          fill="none"
          stroke="var(--up)"
          strokeWidth="2"
        />

        <text
          x={padL}
          y={H - 5}
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Trade 0
        </text>
        <text
          x={W - padR}
          y={H - 5}
          textAnchor="end"
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Trade {fan.n}
        </text>
      </svg>
    </div>
  );
}
