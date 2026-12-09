import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  Coins,
  Copy,
  Download,
  Scale,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import { csvCell, csvRow, csvText } from "../../lib/csv.js";
import { fmtCurrency } from "../format-money.js";
import {
  buildContributionShoppingList,
  computeFlexibleRebalance,
  type DiscountWeighting,
  type RebalanceSleeveInput,
  type RebalanceStyle,
} from "../investor-tools.js";
import type { RebalanceDraft } from "../types.js";
import { LearnCallout } from "./LearnCallout.js";

export function RebalanceStudioCard({
  personaId,
  currency,
  initialSleeves,
  annualDividends,
  learnMode,
  draft,
  onDraftChange,
}: {
  personaId: string;
  currency: string;
  initialSleeves: RebalanceSleeveInput[];
  annualDividends: number;
  learnMode: boolean;
  draft?: Partial<RebalanceDraft> | undefined;
  onDraftChange?: ((patch: Partial<RebalanceDraft>) => void) | undefined;
}) {
  const [localStyle, setLocalStyle] = useState<RebalanceStyle>(
    personaId === "jordan-investor" ? "cash_discount" : "traditional",
  );
  const [localDiscountWeighting, setLocalDiscountWeighting] =
    useState<DiscountWeighting>("drawdown");
  const [localNewCash, setLocalNewCash] = useState<number>(
    personaId === "jordan-investor" ? 2500 : 1500,
  );
  const [localCadence, setLocalCadence] = useState<"biweekly" | "monthly" | "custom">("monthly");
  const [localIncludeDividends, setLocalIncludeDividends] = useState<boolean>(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [showAlerts, setShowAlerts] = useState<boolean>(false);
  const [localDriftThreshold, setLocalDriftThreshold] = useState<number>(5);
  const [localReserveRotatePct, setLocalReserveRotatePct] = useState<number>(25);
  const [localEquitiesDiscounted, setLocalEquitiesDiscounted] = useState<boolean>(true);
  const [localTargets, setLocalTargets] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const s of initialSleeves) map[s.id] = s.targetPct;
    return map;
  });

  const style = draft?.style ?? localStyle;
  const discountWeighting = draft?.discountWeighting ?? localDiscountWeighting;
  const newCash = draft?.newCash ?? localNewCash;
  const cadence = draft?.cadence ?? localCadence;
  const includeDividends = draft?.includeDividends ?? localIncludeDividends;
  const driftThreshold = draft?.driftThreshold ?? localDriftThreshold;
  const reserveRotatePct = draft?.reserveRotatePct ?? localReserveRotatePct;
  const equitiesDiscounted = draft?.equitiesDiscounted ?? localEquitiesDiscounted;
  const targets = draft?.targets ?? localTargets;

  const setStyle = (v: RebalanceStyle) => {
    setLocalStyle(v);
    onDraftChange?.({ style: v });
  };
  const setDiscountWeighting = (v: DiscountWeighting) => {
    setLocalDiscountWeighting(v);
    onDraftChange?.({ discountWeighting: v });
  };
  const setNewCash = (v: number) => {
    setLocalNewCash(v);
    onDraftChange?.({ newCash: v });
  };
  const setCadence = (v: "biweekly" | "monthly" | "custom") => {
    setLocalCadence(v);
    onDraftChange?.({ cadence: v });
  };
  const setIncludeDividends = (v: boolean) => {
    setLocalIncludeDividends(v);
    onDraftChange?.({ includeDividends: v });
  };
  const setDriftThreshold = (v: number) => {
    setLocalDriftThreshold(v);
    onDraftChange?.({ driftThreshold: v });
  };
  const setReserveRotatePct = (v: number) => {
    setLocalReserveRotatePct(v);
    onDraftChange?.({ reserveRotatePct: v });
  };
  const setEquitiesDiscounted = (v: boolean) => {
    setLocalEquitiesDiscounted(v);
    onDraftChange?.({ equitiesDiscounted: v });
  };
  const setTargets = (
    updater:
      | Record<string, number>
      | ((prev: Record<string, number>) => Record<string, number>),
  ) => {
    const next = typeof updater === "function" ? updater(targets) : updater;
    setLocalTargets(next);
    onDraftChange?.({ targets: next });
  };

  const sleevesWithTargets = useMemo(
    () =>
      initialSleeves.map((s) => ({
        ...s,
        targetPct: targets[s.id] ?? s.targetPct,
      })),
    [initialSleeves, targets],
  );

  const monthlyDivCash = Math.round((annualDividends / 12) * 100) / 100;
  const effectiveCash =
    newCash + (includeDividends && annualDividends > 0 ? monthlyDivCash : 0);

  const plan = useMemo(
    () =>
      computeFlexibleRebalance({
        style,
        sleeves: sleevesWithTargets,
        newCash: effectiveCash,
        driftThresholdPct: driftThreshold,
        discountWeighting,
        reserveRotatePct,
        equitiesDiscounted,
      }),
    [
      style,
      sleevesWithTargets,
      effectiveCash,
      driftThreshold,
      discountWeighting,
      reserveRotatePct,
      equitiesDiscounted,
    ],
  );

  const shoppingList = useMemo(
    () => buildContributionShoppingList(plan.rows, sleevesWithTargets),
    [plan.rows, sleevesWithTargets],
  );

  async function handleCopyTicket() {
    if (shoppingList.tickets.length === 0) return;
    const text = shoppingList.tickets
      .map(
        (t) =>
          `${t.side === "BUY" ? "ADD" : "ROTATE"} ${t.wholeShares} ${t.ticker} @ ${t.unitPrice.toFixed(2)} (~${fmtCurrency(t.estimatedTotal, currency)})`,
      )
      .join("\n");
    try {
      if (!navigator.clipboard?.writeText) {
        setCopyStatus("failed");
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
      setTimeout(() => setCopyStatus("idle"), 2000);
    } catch {
      setCopyStatus("failed");
    }
  }

  function handleExportOrders() {
    if (shoppingList.tickets.length === 0) return;
    const lines = [
      csvRow(["Side", "Ticker", "Sleeve", "WholeShares", "EstUnitPrice", "EstTotal", "LeftoverCash"]),
      ...shoppingList.tickets.map((t) =>
        csvRow([
          csvText(t.side),
          csvText(t.ticker),
          csvText(t.label),
          csvCell(t.wholeShares),
          csvCell(t.unitPrice.toFixed(2)),
          csvCell(t.estimatedTotal.toFixed(2)),
          csvCell(t.leftoverDollars.toFixed(2)),
        ]),
      ),
    ];
    const blob = new Blob([lines.join("")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "deltabench-payday-order-list.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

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
        title="Comparing rebalancing rule modes"
        body="Each rule mode illustrates a different user-selected trade-off: traditional band rebalancing trims overweight sleeves and adds to underweight ones; no-sell cash routing allocates 100% of new contributions into underweight or discounted sleeves without selling shares; reserve rotation deploys a user-set share of a defensive sleeve during user-flagged equity drawdowns. Single-company stocks carry idiosyncratic risk and are flagged."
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

      {/* Payday Cadence + Controls Strip */}
      <div className="space-y-3 rounded border border-border bg-surface-raised p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-primary">
              <CalendarClock className="h-3.5 w-3.5" />
              Payday Auto-Router:
            </span>
            {[
              { id: "biweekly" as const, label: "Bi-Weekly ($750)", amount: 750 },
              { id: "monthly" as const, label: "Monthly ($2,500)", amount: 2500 },
              { id: "custom" as const, label: "Custom Amount", amount: newCash },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setCadence(p.id);
                  if (p.id !== "custom") setNewCash(p.amount);
                }}
                className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                  cadence === p.id
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {annualDividends > 0 ? (
            <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-foreground">
              <input
                type="checkbox"
                checked={includeDividends}
                onChange={(e) => setIncludeDividends(e.target.checked)}
                className="accent-primary"
              />
              <span>
                Add monthly dividends (+{fmtCurrency(monthlyDivCash, currency)})
              </span>
            </label>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Contribution Cash ({currency})</span>
          <input
            type="number"
            min={0}
            step={250}
            value={newCash}
            onChange={(e) => {
              setCadence("custom");
              setNewCash(Math.max(0, Number(e.target.value) || 0));
            }}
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
      </div>

      {/* Compact Collapsible Rule Observations Summary (UX-10) */}
      <div className="rounded border border-border bg-surface-raised px-3 py-2 text-xs">
        <button
          type="button"
          aria-expanded={showAlerts}
          onClick={() => setShowAlerts((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
        >
          <span className="flex items-center gap-2">
            <Bell className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span className="font-medium text-foreground">
              {plan.notifications.filter((n) => n.severity === "warn").length > 0
                ? `${plan.notifications.filter((n) => n.severity === "warn").length} drift rule observation(s) fired (±${driftThreshold}% band)`
                : `All sleeves within your ±${driftThreshold}% target band`}
            </span>
          </span>
          <span className="font-mono text-[10px] text-primary">
            {showAlerts ? "Hide details" : `View ${plan.notifications.length} note(s)`}
          </span>
        </button>
        {showAlerts ? (
          <div className="mt-2 space-y-1.5 border-t border-border pt-2">
            {plan.notifications.map((n, idx) => (
              <div key={idx} className="flex items-start gap-2 text-muted-foreground">
                {n.severity === "warn" ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                )}
                <span>{n.message}</span>
              </div>
            ))}
          </div>
        ) : null}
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

      {/* Whole-Share Scenario Allocation Preview (UX-11 & UX-13) */}
      {shoppingList.tickets.length > 0 ? (
        <div className="space-y-2.5 rounded border border-primary/35 bg-surface-raised p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-foreground">
                Illustrative Whole-Share Allocation ({cadence === "biweekly" ? "Bi-Weekly" : cadence === "monthly" ? "Monthly" : "Custom"} Scenario)
              </div>
              <div className="font-mono text-[10px] text-muted-foreground tnum">
                Planned Adds {fmtCurrency(shoppingList.totalBuySpend, currency)}
                {shoppingList.totalSellProceeds > 0
                  ? ` · Reserve/Trim ${fmtCurrency(shoppingList.totalSellProceeds, currency)}`
                  : ""}
                {" · "}
                Cash Remainder {fmtCurrency(shoppingList.unallocatedCash, currency)} (illustrative prices, user-configured rule)
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyTicket()}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-foreground hover:border-primary"
              >
                {copyStatus === "copied" ? (
                  <>
                    <Check className="h-3 w-3 text-up" />
                    Copied
                  </>
                ) : copyStatus === "failed" ? (
                  <span className="text-warning">Copy blocked — use CSV</span>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy Summary
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleExportOrders}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-foreground hover:border-primary"
              >
                <Download className="h-3 w-3" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {shoppingList.tickets.map((t) => (
              <div
                key={t.sleeveId}
                className="rounded border border-border bg-card p-2.5 font-mono text-xs"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      t.side === "BUY"
                        ? "bg-up/15 text-up"
                        : "bg-warning/15 text-warning"
                    }`}
                  >
                    {t.side === "BUY" ? "ADD" : "TRIM"} {t.wholeShares} sh
                  </span>
                  <span className="font-semibold text-primary">{t.ticker}</span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between tnum">
                  <span className="text-[10px] text-muted-foreground">
                    @ {fmtCurrency(t.unitPrice, currency)}
                  </span>
                  <span className="font-semibold text-foreground">
                    {fmtCurrency(t.estimatedTotal, currency)}
                  </span>
                </div>
                {t.wholeShares === 0 ? (
                  <div className="mt-1 text-[10px] text-warning">
                    Target &lt; 1 whole share ({fmtCurrency(t.targetDollars, currency)})
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
