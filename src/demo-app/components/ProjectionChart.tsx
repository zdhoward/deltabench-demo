import type { ProjectionResult } from "../../investor/core.js";
import { fmtCompactCurrency } from "../format-money.js";

export function ProjectionChart({
  projection,
  currency,
}: {
  projection: ProjectionResult;
  currency: string;
}) {
  const pts = projection.months;
  if (pts.length < 2) return null;

  const W = 720;
  const H = 210;
  const padL = 68;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxY = Math.max(projection.finalValue, projection.totalContributions, 1);
  const lastMonth = pts[pts.length - 1]!.month;

  const xOf = (m: number) => padL + (m / Math.max(1, lastMonth)) * plotW;
  const yOf = (v: number) => padT + (1 - v / maxY) * plotH;

  const areaPath = (getter: (p: ProjectionResult["months"][number]) => number) => {
    const line = pts
      .map((p) => `${xOf(p.month).toFixed(1)},${yOf(getter(p)).toFixed(1)}`)
      .join(" ");
    return `${padL},${H - padB} ${line} ${(W - padR).toFixed(1)},${H - padB}`;
  };

  const linePath = (getter: (p: ProjectionResult["months"][number]) => number) =>
    pts
      .map((p) => `${xOf(p.month).toFixed(1)},${yOf(getter(p)).toFixed(1)}`)
      .join(" ");

  const ticks = [0, maxY * 0.5, maxY];

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between font-mono text-[11px] text-muted-foreground">
        <span>Projected Portfolio Growth vs. Principal Contributed</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-up/60" /> Projected Value
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-primary/50" /> Total Contributions
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-52 w-full rounded border border-border bg-surface-raised/60"
        role="img"
        aria-label="Portfolio DCA and dividend compounding projection chart"
      >
        {ticks.map((v, i) => (
          <g key={i}>
            <line
              x1={padL}
              x2={W - padR}
              y1={yOf(v)}
              y2={yOf(v)}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={yOf(v) + 3}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtCompactCurrency(v, currency, { signed: false })}
            </text>
          </g>
        ))}

        <polygon points={areaPath((p) => p.value)} fill="var(--up)" fillOpacity="0.18" />
        <polygon
          points={areaPath((p) => p.contributions)}
          fill="var(--primary)"
          fillOpacity="0.22"
        />
        <polyline
          points={linePath((p) => p.value)}
          fill="none"
          stroke="var(--up)"
          strokeWidth="2"
        />
        <polyline
          points={linePath((p) => p.contributions)}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.6"
          strokeDasharray="4 2"
        />

        <text
          x={padL}
          y={H - 6}
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Year 0
        </text>
        <text
          x={padL + plotW / 2}
          y={H - 6}
          textAnchor="middle"
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Year {Math.round(lastMonth / 24)}
        </text>
        <text
          x={W - padR}
          y={H - 6}
          textAnchor="end"
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Year {Math.round(lastMonth / 12)}
        </text>
      </svg>
    </div>
  );
}
