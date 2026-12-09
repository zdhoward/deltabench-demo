import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Coins,
  Scale,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import {
  computeFlexibleRebalance,
  type DiscountWeighting,
  type RebalanceSleeveInput,
  type RebalanceStyle,
} from "../investor-tools.js";
import { LearnCallout } from "./LearnCallout.js";

export function RebalanceStudioCard({
  personaId,
  currency,
  initialSleeves,
  annualDividends,
  learnMode,
}: {
  personaId: string;
  currency: string;
  initialSleeves: RebalanceSleeveInput[];
  annualDividends: number;
  learnMode: boolean;
}) {
  const [style, setStyle] = useState<RebalanceStyle>(
    personaId === "jordan-investor" ? "cash_discount" : "traditional",
  );
  const [discountWeighting, setDiscountWeighting] =
    useState<DiscountWeighting>("drawdown");
  const [newCash, setNewCash] = useState<number>(
    personaId === "jordan-investor" ? 2500 : 1500,
  );
  const [driftThreshold, setDriftThreshold] = useState<number>(5);
  const [reserveRotatePct, setReserveRotatePct] = useState<number>(25);
  const [equitiesDiscounted, setEquitiesDiscounted] = useState<boolean>(true);
  const [targets, setTargets] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const s of initialSleeves) map[s.id] = s.targetPct;
    return map;
  });

  const sleevesWithTargets = useMemo(
    () =>
      initialSleeves.map((s) => ({
        ...s,
        targetPct: targets[s.id] ?? s.targetPct,
      })),
    [initialSleeves, targets],
  );

  const plan = useMemo(
    () =>
      computeFlexibleRebalance({
        style,
        sleeves: sleevesWithTargets,
        newCash,
        driftThresholdPct: driftThreshold,
        discountWeighting,
        reserveRotatePct,
        equitiesDiscounted,
      }),
    [
      style,
      sleevesWithTargets,
      newCash,
      driftThreshold,
      discountWeighting,
      reserveRotatePct,
      equitiesDiscounted,
    ],
  );

  const targetTotal = Object.values(targets).reduce((s, v) => s + v, 0);

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Flexible Portfolio Rebalancing Studio &amp; Alerts
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Choose rigid target bands, no-sell &ldquo;Buy the Discount&rdquo; cash
            routing for index ETFs, or Gold/Reserve rotation during dips.
          </p>
        </div>
        {annualDividends > 0 ? (
          <div className="rounded border border-up/35 bg-up/5 px-2.5 py-1 font-mono text-[11px] text-up tnum">
            Est. Dividends: {fmtCurrency(annualDividends, currency)}/yr (
            {fmtCurrency(annualDividends / 12, currency)}/mo dry powder)
          </div>
        ) : null}
      </div>

      <LearnCallout
        show={learnMode}
        title="Why flexible rebalancing beats one-size-fits-all rules"
        body="Traditional rebalancing sells winners and triggers taxes/commissions. For broad index ETFs, routing new cash into discounted sleeves lets winners keep compounding with zero sells — while pairing a Gold/Defensive reserve lets you deploy extra cash into market dips without touching core shares. Single-company stocks carry idiosyncratic risk, so they are automatically flagged."
      />

      {/* 3 Rebalance Philosophy Cards */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {[
          {
            id: "cash_discount" as const,
            icon: TrendingDown,
            title: "Buy the Discount (No-Sell)",
            desc: "Zero sells. Let winners run and route 100% of new cash into discounted / underweight index sleeves.",
          },
          {
            id: "reserve_rotation" as const,
            icon: Coins,
            title: "Gold / Reserve Buffer",
            desc: "Accumulate Gold/Reserve in strong markets; rotate a slice into equity dips without selling core holdings.",
          },
          {
            id: "traditional" as const,
            icon: Scale,
            title: "Traditional Rigid Target",
            desc: "Classic band rebalance: trim overweight sleeves and buy underweight sleeves back to exact target %.",
          },
        ].map((opt) => {
          const Icon = opt.icon;
          const active = style === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStyle(opt.id)}
              className={`cursor-pointer rounded border p-3 text-left transition-colors ${
                active
                  ? "border-primary bg-primary/10"
                  : "border-border bg-surface-raised hover:border-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Icon className="h-3.5 w-3.5 text-primary" />
                {opt.title}
              </div>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                {opt.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Controls Strip */}
      <div className="grid grid-cols-2 gap-3 rounded border border-border bg-surface-raised p-3 sm:grid-cols-4">
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">New Cash to Deploy ({currency})</span>
          <input
            type="number"
            min={0}
            step={250}
            value={newCash}
            onChange={(e) => setNewCash(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
          />
        </label>

        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Alert Drift Threshold (±%)</span>
          <input
            type="number"
            min={1}
            max={25}
            value={driftThreshold}
            onChange={(e) =>
              setDriftThreshold(Math.max(1, Math.min(25, Number(e.target.value) || 5)))
            }
            className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
          />
        </label>

        {style === "cash_discount" ? (
          <label className="col-span-2 space-y-1 text-xs text-muted-foreground">
            <span className="block">Discount Routing Priority</span>
            <select
              value={discountWeighting}
              onChange={(e) =>
                setDiscountWeighting(e.target.value as DiscountWeighting)
              }
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
            >
              <option value="drawdown">Deepest Discounted Sleeves First (Drawdown %)</option>
              <option value="drift">Most Underweight vs. Target First (Drift %)</option>
            </select>
          </label>
        ) : style === "reserve_rotation" ? (
          <>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Market Regime</span>
              <select
                value={equitiesDiscounted ? "dip" : "strong"}
                onChange={(e) => setEquitiesDiscounted(e.target.value === "dip")}
                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              >
                <option value="dip">Equities Discounted → Deploy Reserve</option>
                <option value="strong">Markets Strong → Accumulate Gold/Reserve</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Max Reserve Deploy (%)</span>
              <input
                type="number"
                min={5}
                max={100}
                step={5}
                value={reserveRotatePct}
                onChange={(e) =>
                  setReserveRotatePct(
                    Math.max(5, Math.min(100, Number(e.target.value) || 25)),
                  )
                }
                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
          </>
        ) : (
          <div className="col-span-2 flex items-center text-[11px] text-muted-foreground">
            Rigid mode trims any overweight bucket beyond ±{driftThreshold}% and
            reinvests proceeds + new cash back to exact target weights.
          </div>
        )}
      </div>

      {/* Live Rebalance Notifications Feed */}
      <div className="space-y-1.5">
        {plan.notifications.map((n, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
              n.severity === "warn"
                ? "border-warning/40 bg-warning/10 text-foreground"
                : "border-border bg-surface-raised text-muted-foreground"
            }`}
          >
            {n.severity === "warn" ? (
              <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            ) : (
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            )}
            <span>{n.message}</span>
          </div>
        ))}
      </div>

      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
        <span className="text-foreground">{plan.regimeNote}</span>
        <div className="flex items-center gap-3 font-mono text-[11px] tnum">
          <span className="text-up">
            Adds: +{fmtCurrency(plan.totalBuys, currency)}
          </span>
          <span className={plan.totalSells > 0 ? "text-warning" : "text-muted-foreground"}>
            Sells: {plan.totalSells > 0 ? `-${fmtCurrency(plan.totalSells, currency)}` : "$0 (Zero sells)"}
          </span>
          <span className="text-muted-foreground">
            {plan.txCount} tx{plan.txCount === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {/* Interactive Allocation & Action Plan Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3">Sleeve</th>
              <th className="py-1.5 pr-3 text-right">Current</th>
              <th className="py-1.5 pr-3 text-right">Target %</th>
              <th className="py-1.5 pr-3 text-right">Drift</th>
              <th className="py-1.5 pr-3 text-right">vs High / Cost</th>
              <th className="py-1.5 pr-3 text-right">Planned Move</th>
              <th className="py-1.5 text-right">After %</th>
            </tr>
          </thead>
          <tbody>
            {plan.rows.map((r) => (
              <tr key={r.id} className="border-t border-border font-mono">
                <td className="py-2 pr-3 font-sans">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">{r.label}</span>
                    <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[9px] uppercase text-muted-foreground">
                      {r.kind === "index_etf"
                        ? "Index/ETF"
                        : r.kind === "precious_metals"
                          ? "Reserve"
                          : r.kind === "single_stock"
                            ? "Single Stock"
                            : "Bond/Cash"}
                    </span>
                    {r.singleStockCaution ? (
                      <span
                        title="Single-company stock drawdown carries idiosyncratic risk vs broad index ETFs"
                        className="inline-flex items-center gap-0.5 rounded bg-warning/15 px-1 py-0.5 font-mono text-[9px] text-warning"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        single-co
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className="py-2 pr-3 text-right text-muted-foreground tnum">
                  {fmtCurrency(r.currentValue, currency)} ({r.currentPct.toFixed(1)}%)
                </td>
                <td className="py-2 pr-3 text-right">
                  <input
                    aria-label={`Target percent for ${r.label}`}
                    type="number"
                    min={0}
                    max={100}
                    value={targets[r.id] ?? r.targetPct}
                    onChange={(e) =>
                      setTargets((prev) => ({
                        ...prev,
                        [r.id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-right font-mono text-xs"
                  />
                </td>
                <td
                  className={`py-2 pr-3 text-right tnum ${
                    Math.abs(r.driftPct) >= driftThreshold
                      ? "font-semibold text-warning"
                      : "text-muted-foreground"
                  }`}
                >
                  {r.driftPct >= 0 ? "+" : ""}
                  {r.driftPct.toFixed(1)}%
                </td>
                <td
                  className={`py-2 pr-3 text-right tnum ${
                    r.drawdownPct < 0 ? "text-down" : "text-up"
                  }`}
                >
                  {r.drawdownPct >= 0 ? "+" : ""}
                  {r.drawdownPct.toFixed(1)}%
                </td>
                <td className="py-2 pr-3 text-right tnum">
                  {Math.abs(r.deltaDollars) < 1 ? (
                    <span className="text-muted-foreground">Hold</span>
                  ) : (
                    <span
                      className={`font-semibold ${
                        r.deltaDollars > 0 ? "text-up" : "text-warning"
                      }`}
                    >
                      {r.deltaDollars > 0 ? "+" : "-"}
                      {fmtCurrency(Math.abs(r.deltaDollars), currency)}
                      <span className="ml-1 text-[10px] font-normal opacity-80">
                        ({r.actionLabel})
                      </span>
                    </span>
                  )}
                </td>
                <td className="py-2 text-right font-semibold tnum">
                  {r.projectedPct.toFixed(1)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
        <span>Target weight sum: {targetTotal}% (auto-normalized to 100%)</span>
        <span>Informational planning math only · not investment advice</span>
      </div>
    </div>
  );
}
