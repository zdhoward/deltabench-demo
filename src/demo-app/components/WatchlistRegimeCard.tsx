import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Bell,
  Eye,
  Plus,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import {
  buildCustomWatchlistAsset,
  buildWatchlistRegimes,
  computeAssetRatioRegime,
  type AssetRatioRegime,
  type WatchlistAssetRegime,
  type WatchlistGroup,
} from "../investor-tools.js";
import { LearnCallout } from "./LearnCallout.js";

const RATIO_PAIRS: readonly {
  id: string;
  num: string;
  den: string;
  label: string;
}[] = [
  { id: "GLD/SPY", num: "GLD", den: "SPY", label: "GLD / SPY (Gold vs S&P 500)" },
  { id: "SLV/SPY", num: "SLV", den: "SPY", label: "SLV / SPY (Silver vs S&P 500)" },
  { id: "GLD/QQQ", num: "GLD", den: "QQQ", label: "GLD / QQQ (Gold vs Nasdaq)" },
  { id: "GLD/XEQT", num: "GLD", den: "XEQT", label: "GLD / XEQT (Gold vs All-Equity)" },
  { id: "GLD/ZAG", num: "GLD", den: "ZAG", label: "GLD / ZAG (Gold vs Bonds)" },
];

function RatioChartSvg({ ratio }: { ratio: AssetRatioRegime }) {
  const w = 460;
  const h = 92;
  const vals = ratio.ratios.slice(-90);
  const fast = ratio.fastSmaSeries.slice(-90);
  const slow = ratio.slowSmaSeries.slice(-90);

  const all = [
    ...vals,
    ...fast.filter((x): x is number => x !== null),
    ...slow.filter((x): x is number => x !== null),
  ];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = Math.max(0.0001, max - min);
  const x = (i: number) => (i / Math.max(1, vals.length - 1)) * w;
  const y = (v: number) => h - 6 - ((v - min) / range) * (h - 12);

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
    <svg viewBox={`0 0 ${w} ${h}`} className="h-24 w-full rounded bg-background/60">
      <path
        d={toPath(vals)}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.5}
        strokeWidth={1.25}
      />
      <path
        d={toPath(slow)}
        fill="none"
        stroke="var(--warning)"
        strokeDasharray="4 3"
        strokeWidth={1.5}
      />
      <path
        d={toPath(fast)}
        fill="none"
        stroke={ratio.regime === "above" ? "var(--up)" : "var(--down)"}
        strokeWidth={2}
      />
    </svg>
  );
}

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
  customSpecs = [],
  onCustomSpecsChange,
  onOpenWatchlist,
  onOpenRebalancer,
}: {
  compact?: boolean;
  learnMode?: boolean;
  customSpecs?: { symbol: string; name: string; group: WatchlistGroup }[];
  onCustomSpecsChange?: (
    next: { symbol: string; name: string; group: WatchlistGroup }[],
  ) => void;
  onOpenWatchlist?: () => void;
  onOpenRebalancer?: () => void;
}) {
  const [group, setGroup] = useState<"all" | WatchlistGroup>("all");
  const [shortPeriod, setShortPeriod] = useState(20);
  const [longPeriod, setLongPeriod] = useState(50);
  const [ratioPairId, setRatioPairId] = useState<string>("GLD/SPY");
  const [newTicker, setNewTicker] = useState("");
  const [newGroup, setNewGroup] = useState<WatchlistGroup>("metals");

  const baseAssets = useMemo(
    () => buildWatchlistRegimes(shortPeriod, longPeriod),
    [shortPeriod, longPeriod],
  );

  const customAssets = useMemo(
    () =>
      customSpecs.map((s) =>
        buildCustomWatchlistAsset(s.symbol, s.name, s.group, shortPeriod, longPeriod),
      ),
    [customSpecs, shortPeriod, longPeriod],
  );

  const assets = useMemo(
    () => [...baseAssets, ...customAssets],
    [baseAssets, customAssets],
  );

  const customSymbols = useMemo(
    () => new Set(customSpecs.map((s) => s.symbol)),
    [customSpecs],
  );

  const ratioRegime = useMemo(() => {
    const spec = RATIO_PAIRS.find((p) => p.id === ratioPairId) ?? RATIO_PAIRS[0]!;
    const num = assets.find((a) => a.symbol === spec.num);
    const den = assets.find((a) => a.symbol === spec.den);
    if (!num || !den) return null;
    return computeAssetRatioRegime(num, den, shortPeriod, longPeriod);
  }, [assets, ratioPairId, shortPeriod, longPeriod]);

  function handleAddTicker(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newTicker.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, "");
    if (!cleaned) return;
    if (assets.some((a) => a.symbol === cleaned)) {
      setNewTicker("");
      return;
    }
    onCustomSpecsChange?.([
      ...customSpecs,
      { symbol: cleaned, name: `${cleaned} Watchlist`, group: newGroup },
    ]);
    setNewTicker("");
  }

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
          <div className="flex items-center gap-3">
            {onOpenWatchlist ? (
              <button
                type="button"
                onClick={onOpenWatchlist}
                className="cursor-pointer font-mono text-xs text-primary hover:underline"
              >
                Open Watchlist →
              </button>
            ) : null}
            {onOpenRebalancer ? (
              <button
                type="button"
                onClick={onOpenRebalancer}
                className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
              >
                Rebalancer →
              </button>
            ) : null}
          </div>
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

      {/* Relative-Strength Ratio Card (e.g., Gold vs S&P 500) */}
      {ratioRegime ? (
        <div className="space-y-2.5 rounded border border-primary/35 bg-surface-raised p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold">
                Relative-Strength Ratio Tracker ({ratioRegime.pairLabel})
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {RATIO_PAIRS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setRatioPairId(p.id)}
                  className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px] ${
                    ratioPairId === p.id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p.id}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_250px] lg:items-center">
            <div className="space-y-1">
              <RatioChartSvg ratio={ratioRegime} />
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
                <span>
                  <span className="text-foreground/70">— Ratio</span> ·{" "}
                  <span className={ratioRegime.regime === "above" ? "text-up" : "text-down"}>
                    ━ {shortPeriod}d SMA
                  </span>{" "}
                  · <span className="text-warning">╌ {longPeriod}d SMA</span>
                </span>
                <span>Last 90 synthetic EOD sessions</span>
              </div>
            </div>
            <div className="space-y-2 font-mono text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Current Ratio</span>
                <span className="font-semibold tnum">
                  {ratioRegime.lastRatio.toFixed(4)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {shortPeriod}d / {longPeriod}d Spread
                </span>
                <span
                  className={`font-semibold tnum ${
                    ratioRegime.spreadPct >= 0 ? "text-up" : "text-down"
                  }`}
                >
                  {ratioRegime.spreadPct >= 0 ? "+" : ""}
                  {ratioRegime.spreadPct.toFixed(1)}%
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>140d Range Percentile</span>
                  <span className="font-semibold text-foreground tnum">
                    {ratioRegime.percentile140d}th pct
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-background">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${ratioRegime.percentile140d}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {ratioRegime.interpretation}
          </p>
        </div>
      ) : null}

      {/* Add Custom Symbol to Watchlist */}
      <form
        onSubmit={handleAddTicker}
        className="flex flex-wrap items-center gap-2 rounded border border-border bg-surface-raised px-3 py-2"
      >
        <span className="font-mono text-[11px] font-semibold text-muted-foreground">
          Add Custom Symbol:
        </span>
        <input
          type="text"
          value={newTicker}
          onChange={(e) => setNewTicker(e.target.value)}
          placeholder="Ticker (e.g., XGD, PHYS, VCN, TLT)"
          className="w-48 rounded border border-input bg-background px-2 py-1 font-mono text-xs uppercase"
        />
        <select
          aria-label="Custom symbol group"
          value={newGroup}
          onChange={(e) => setNewGroup(e.target.value as WatchlistGroup)}
          className="rounded border border-input bg-background px-2 py-1 font-mono text-xs"
        >
          <option value="metals">Precious Metals</option>
          <option value="indices">Broad Indices</option>
          <option value="defensive">Defensive / Bonds</option>
        </select>
        <button
          type="submit"
          disabled={!newTicker.trim()}
          className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-2.5 py-1 font-mono text-[11px] font-medium text-primary-foreground disabled:opacity-40"
        >
          <Plus className="h-3 w-3" />
          Track Symbol
        </button>
      </form>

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
                  {customSymbols.has(a.symbol) ? (
                    <button
                      type="button"
                      onClick={() =>
                        onCustomSpecsChange?.(
                          customSpecs.filter((s) => s.symbol !== a.symbol),
                        )
                      }
                      aria-label={`Remove ${a.symbol}`}
                      className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-down"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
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
