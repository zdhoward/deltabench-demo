import { useMemo, useState } from "react";
import { Bell, Eye, TrendingDown, TrendingUp } from "lucide-react";
import {
  buildWatchlistRegimes,
  type WatchlistAssetRegime,
  type WatchlistGroup,
} from "../investor-tools.js";
import { LearnCallout } from "./LearnCallout.js";

function RegimeSparkline({ asset }: { asset: WatchlistAssetRegime }) {
  const w = 160;
  const h = 44;
  const closes = asset.closes.slice(-70);
  const fast = asset.fastSmaSeries.slice(-70);
  const slow = asset.slowSmaSeries.slice(-70);

  const vals = [
    ...closes,
    ...fast.filter((x): x is number => x !== null),
    ...slow.filter((x): x is number => x !== null),
  ];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = Math.max(0.01, max - min);
  const x = (i: number) => (i / Math.max(1, closes.length - 1)) * w;
  const y = (v: number) => h - 4 - ((v - min) / range) * (h - 8);

  const toPath = (arr: (number | null)[]) => {
    let d = "";
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v === null || v === undefined) continue;
      d += `${d === "" ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    }
    return d;
  };

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-11 w-full">
      <path
        d={toPath(closes)}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.45}
        strokeWidth={1.1}
      />
      <path
        d={toPath(slow)}
        fill="none"
        stroke="var(--warning)"
        strokeDasharray="3 2"
        strokeWidth={1.3}
      />
      <path
        d={toPath(fast)}
        fill="none"
        stroke={asset.regime === "above" ? "var(--up)" : "var(--down)"}
        strokeWidth={1.6}
      />
    </svg>
  );
}

export function WatchlistRegimeCard({
  compact = false,
  learnMode = false,
  onOpenPortfolio,
}: {
  compact?: boolean;
  learnMode?: boolean;
  onOpenPortfolio?: () => void;
}) {
  const [group, setGroup] = useState<"all" | WatchlistGroup>("all");
  const [shortPeriod, setShortPeriod] = useState(20);
  const [longPeriod, setLongPeriod] = useState(50);

  const assets = useMemo(
    () => buildWatchlistRegimes(shortPeriod, longPeriod),
    [shortPeriod, longPeriod],
  );

  const visible = useMemo(() => {
    if (compact) return assets.slice(0, 5);
    return group === "all" ? assets : assets.filter((a) => a.group === group);
  }, [assets, compact, group]);

  const activeAlerts = assets.filter((a) => a.ruleAlert !== null);

  if (compact) {
    return (
      <div className="rounded border border-border bg-card p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">
              Watchlist &amp; Precious Metals Regime Tracker
            </span>
            <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {shortPeriod}d / {longPeriod}d SMA · Synthetic EOD
            </span>
          </div>
          {onOpenPortfolio ? (
            <button
              type="button"
              onClick={onOpenPortfolio}
              className="cursor-pointer font-mono text-xs text-primary hover:underline"
            >
              Configure &amp; Rebalance Studio →
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {visible.map((a) => (
            <div
              key={a.symbol}
              className="rounded border border-border bg-surface-raised p-2.5"
            >
              <div className="flex items-center justify-between gap-1 font-mono text-xs">
                <span className="font-semibold text-foreground">{a.symbol}</span>
                <span
                  className={`rounded px-1 py-0.5 text-[9px] font-semibold uppercase ${
                    a.recentCross === "bullish_cross"
                      ? "bg-up/20 text-up"
                      : a.recentCross === "bearish_cross"
                        ? "bg-down/20 text-down"
                        : a.regime === "above"
                          ? "bg-up/10 text-up"
                          : "bg-down/10 text-down"
                  }`}
                >
                  {a.recentCross === "bullish_cross"
                    ? "CROSS ↑"
                    : a.recentCross === "bearish_cross"
                      ? "CROSS ↓"
                      : a.regime === "above"
                        ? "ABOVE"
                        : "BELOW"}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                {a.name}
              </div>
              <div className="mt-1.5 flex items-baseline justify-between font-mono text-xs tnum">
                <span className="font-semibold">${a.lastClose.toFixed(2)}</span>
                <span className={a.spreadPct >= 0 ? "text-up text-[10px]" : "text-down text-[10px]"}>
                  {a.spreadPct >= 0 ? "+" : ""}
                  {a.spreadPct.toFixed(1)}% sma
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Asset &amp; Precious Metals Regime Tracker (SMA Crossovers)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Track precious metals (Gold/Silver), broad index ETFs, and defensive
            bonds against configurable short vs. long moving-average crossovers
            to spot trend shifts early.
          </p>
        </div>
        <span className="rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          Synthetic EOD series · Rule observations only
        </span>
      </div>

      <LearnCallout
        show={learnMode}
        title="How moving-average crossovers help long-term investors stay objective"
        body="Instead of reacting to headlines, a simple Short SMA (e.g. 20-day) vs. Long SMA (e.g. 50-day) tells you objectively whether Gold, Silver, or major Equity Indices are trending above or below their medium-term baseline — helping you decide when to build your reserve buffer vs. deploy into index discounts."
      />

      {/* Group Filter + Short/Long SMA Sliders */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded border border-border bg-surface-raised p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all" as const, label: "All Watchlist" },
            { id: "metals" as const, label: "Precious Metals (GLD/SLV)" },
            { id: "indices" as const, label: "Broad Indices (SPY/QQQ/XEQT)" },
            { id: "defensive" as const, label: "Bonds (ZAG)" },
          ].map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroup(g.id)}
              className={`cursor-pointer rounded border px-2.5 py-1 font-mono text-[11px] ${
                group === g.id
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span>Short SMA</span>
            <input
              aria-label="Short SMA window"
              type="number"
              min={5}
              max={45}
              value={shortPeriod}
              onChange={(e) =>
                setShortPeriod(
                  Math.max(5, Math.min(longPeriod - 2, Number(e.target.value) || 20)),
                )
              }
              className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-center text-foreground"
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span>Long SMA</span>
            <input
              aria-label="Long SMA window"
              type="number"
              min={15}
              max={100}
              value={longPeriod}
              onChange={(e) =>
                setLongPeriod(
                  Math.max(shortPeriod + 2, Math.min(100, Number(e.target.value) || 50)),
                )
              }
              className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-center text-foreground"
            />
          </label>
        </div>
      </div>

      {/* Asset Cards with Dual-SMA Sparklines */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((a) => (
          <div
            key={a.symbol}
            className="space-y-2 rounded border border-border bg-surface-raised p-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-sm font-semibold">
                  <span>{a.symbol}</span>
                  <span className="rounded bg-card px-1.5 py-0.5 text-[9px] uppercase text-muted-foreground">
                    {a.group}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">{a.name}</div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  a.regime === "above"
                    ? "bg-up/15 text-up"
                    : "bg-down/15 text-down"
                }`}
              >
                {a.regime === "above" ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {a.recentCross === "bullish_cross"
                  ? `Bullish Cross (${a.daysSinceCross}d)`
                  : a.recentCross === "bearish_cross"
                    ? `Bearish Cross (${a.daysSinceCross}d)`
                    : a.regime === "above"
                      ? "Uptrend"
                      : "Below Long SMA"}
              </span>
            </div>

            <RegimeSparkline asset={a} />

            <div className="grid grid-cols-3 gap-2 border-t border-border pt-2 font-mono text-[11px] tnum">
              <div>
                <div className="text-[9px] text-muted-foreground">Last EOD</div>
                <div className="font-semibold">${a.lastClose.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-[9px] text-muted-foreground">
                  {shortPeriod}d / {longPeriod}d
                </div>
                <div
                  className={`font-semibold ${
                    a.spreadPct >= 0 ? "text-up" : "text-down"
                  }`}
                >
                  {a.spreadPct >= 0 ? "+" : ""}
                  {a.spreadPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[9px] text-muted-foreground">30d Move</div>
                <div
                  className={`font-semibold ${
                    a.change30dPct >= 0 ? "text-up" : "text-down"
                  }`}
                >
                  {a.change30dPct >= 0 ? "+" : ""}
                  {a.change30dPct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Factual Rule Notification Feed (Compliance-Clean) */}
      {activeAlerts.length > 0 ? (
        <div className="space-y-1.5 rounded border border-border bg-surface-raised p-3">
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-primary">
            <Bell className="h-3.5 w-3.5" />
            Active EOD Rule Alerts ({activeAlerts.length})
          </div>
          {activeAlerts.map((a) => (
            <div key={a.symbol} className="font-mono text-xs text-foreground/90">
              • {a.ruleAlert}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
