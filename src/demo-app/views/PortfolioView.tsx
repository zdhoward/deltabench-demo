import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Eye,
  Landmark,
  Layers,
  PieChart,
  Scale,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";
import {
  acbLedger,
  confirmSuperficialLosses,
  projectPortfolio,
  type AcbEvent,
} from "../../investor/core.js";
import { computeHoldings } from "../../metrics/holdings.js";
import { computeExposure } from "../../exposure/compute.js";
import { annualizedVolatility } from "../../metrics/volatility.js";
import {
  computeCurrencyXirr,
  computePerCurrencyValuations,
  groupHoldingsByCurrency,
} from "../portfolio-vm.js";
import { fmtCompactCurrency, fmtCurrency } from "../format-money.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { ProjectionChart } from "../components/ProjectionChart.js";
import { LearnCallout } from "../components/LearnCallout.js";
import { RebalanceStudioCard } from "../components/RebalanceStudioCard.js";
import { TaxLossHarvestCard } from "../components/TaxLossHarvestCard.js";
import { WatchlistRegimeCard } from "../components/WatchlistRegimeCard.js";
import { AccountLocationCard } from "../components/AccountLocationCard.js";
import { AlternativesNetWorthCard } from "../components/AlternativesNetWorthCard.js";
import type {
  AlternativeAssetItem,
  RebalanceSleeveInput,
  TaxLotInput,
  WatchlistGroup,
} from "../investor-tools.js";
import type {
  ComputedPersonaState,
  PaletteId,
  PortfolioSubTab,
  SessionToolDrafts,
} from "../types.js";

function bucketForInstrument(symbol: string, assetClass: string, personaId: string): string {
  if (personaId === "jordan-investor") {
    if (symbol.startsWith("ZAG")) return "Fixed Income";
    if (symbol.startsWith("VOO")) return "US Index ETF (USD)";
    if (symbol.startsWith("RY")) return "Canadian Banks";
    return "Core Equity ETFs";
  }
  if (personaId === "maya-swing") {
    if (assetClass === "option") return "Equity Options";
    if (assetClass === "forex") return "FX Swing";
    return "US Equities";
  }
  return "Core Index Futures";
}

export function PortfolioView({
  persona,
  palette,
  learnMode,
  activeTab,
  onTabChange,
  customWatchlist,
  onCustomWatchlistChange,
  altAssets,
  onAltAssetsChange,
  toolDrafts,
  onToolDraftsChange,
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
  learnMode: boolean;
  activeTab: PortfolioSubTab;
  onTabChange: (tab: PortfolioSubTab) => void;
  customWatchlist: { symbol: string; name: string; group: WatchlistGroup }[];
  onCustomWatchlistChange: (
    next: { symbol: string; name: string; group: WatchlistGroup }[],
  ) => void;
  altAssets: AlternativeAssetItem[];
  onAltAssetsChange: (next: AlternativeAssetItem[]) => void;
  toolDrafts?: SessionToolDrafts | undefined;
  onToolDraftsChange?: ((patch: Partial<SessionToolDrafts>) => void) | undefined;
}) {
  const currency = persona.meta.account.currency;
  const [localTaxSubMode, setLocalTaxSubMode] = useState<"harvest" | "location">("harvest");
  const taxSubMode = toolDrafts?.taxSubMode ?? localTaxSubMode;
  const setTaxSubMode = (next: "harvest" | "location") => {
    setLocalTaxSubMode(next);
    onToolDraftsChange?.({ taxSubMode: next });
  };

  // Interactive DCA / Dividend / MER projection sliders
  const [monthlyContrib, setMonthlyContrib] = useState(
    persona.meta.account.kind === "investing" ? 2500 : 1000,
  );
  const [annualReturn, setAnnualReturn] = useState(7.5);
  const [divYield, setDivYield] = useState(2.2);
  const [merFee, setMerFee] = useState(0.2);
  const [horizonYears, setHorizonYears] = useState(15);

  // 1. Real holdings & per-currency exposure via synced engines (SC-01: NEVER sum mixed currencies)
  const {
    holdings,
    exposure,
    holdingsByCurrency,
    primaryHoldingsSleeve,
    secondaryHoldingsSleeves,
    primaryValuation,
    secondaryValuations,
  } = useMemo(() => {
    const lastPriceBySymbol: Record<string, number | null> = {};
    for (const f of persona.fills) {
      lastPriceBySymbol[f.instrument] = f.price;
    }
    // Use latest synthetic bar close when available for realistic mark-to-market preview
    for (const bSeries of persona.bars) {
      const lastBar = bSeries.bars[bSeries.bars.length - 1];
      if (lastBar) lastPriceBySymbol[bSeries.symbol] = lastBar.close;
    }

    const realizedBySym: Record<string, number> = {};
    for (const t of persona.trades) {
      realizedBySym[t.instrument] = (realizedBySym[t.instrument] ?? 0) + t.netPnl;
    }

    const openInputs = persona.openHoldings.map((h) => ({
      instrument: h.position.instrument,
      direction: h.position.direction,
      qtyOpen: h.position.qtyOpen,
      avgEntry: h.position.avgEntry,
      pointValue: h.instrument.pointValue,
      netPnlSoFar: h.position.netPnl,
    }));

    const computed = computeHoldings({
      positions: openInputs,
      lastPrice: lastPriceBySymbol,
      realizedPnl: realizedBySym,
    });

    const exp = computeExposure(
      persona.openHoldings.map((h) => ({
        positionId: h.position.id,
        accountId: persona.meta.account.id,
        accountName: persona.meta.account.name,
        currency: h.instrument.currency,
        instrument: h.position.instrument,
        assetClass: h.instrument.assetClass,
        direction: h.position.direction,
        qtyOpen: h.position.qtyOpen,
        avgEntry: h.position.avgEntry,
        lastPrice: lastPriceBySymbol[h.position.instrument] ?? h.position.avgEntry,
        pointValue: h.instrument.pointValue,
      })),
    );

    const byCcy = groupHoldingsByCurrency(computed, persona.instruments, currency);
    const vals = computePerCurrencyValuations({
      accountCurrency: currency,
      startingBalance: persona.meta.account.startingBalance,
      trades: persona.trades,
      instruments: persona.instruments,
      holdingsByCurrency: byCcy,
      cashByCurrency: persona.cashByCurrency,
    });
    const primH = byCcy.find((s) => s.currency === currency) ?? byCcy[0];
    const secH = byCcy.filter((s) => s.currency !== currency);
    const primVal = vals.find((v) => v.currency === currency) ?? vals[0]!;
    const secVals = vals.filter((v) => v.currency !== currency);

    return {
      holdings: computed,
      exposure: exp,
      holdingsByCurrency: byCcy,
      primaryHoldingsSleeve: primH,
      secondaryHoldingsSleeves: secH,
      primaryValuation: primVal,
      secondaryValuations: secVals,
    };
  }, [persona, currency]);

  // 2. Index-100 Portfolio vs Synthetic Benchmark + Annualized Volatility + XIRR
  const benchmarkMetrics = useMemo(() => {
    const startBal = persona.meta.account.startingBalance;
    const eqPts = persona.equityCurve;
    const indexPortfolio = eqPts.map((pt) => ({
      ts: pt.ts.toISOString(),
      equity: Math.round((pt.equity / startBal) * 10000) / 100,
    }));

    const benchSeries = persona.bars[0];
    let indexBench: { ts: string; equity: number }[] = [];
    let benchReturnPct: number | null = null;
    if (benchSeries && eqPts.length >= 2) {
      const startIso = eqPts[0]!.ts.toISOString().slice(0, 10);
      const endIso = eqPts[eqPts.length - 1]!.ts.toISOString().slice(0, 10);
      const sliced = benchSeries.bars.filter(
        (b) => b.date >= startIso && b.date <= endIso,
      );
      if (sliced.length >= 2) {
        const baseClose = sliced[0]!.close;
        indexBench = sliced.map((b) => ({
          ts: `${b.date}T00:00:00Z`,
          equity: Math.round((b.close / baseClose) * 10000) / 100,
        }));
        benchReturnPct =
          ((sliced[sliced.length - 1]!.close - baseClose) / baseClose) * 100;
      }
    }

    const portfolioReturnPct =
      eqPts.length >= 2
        ? ((eqPts[eqPts.length - 1]!.equity - startBal) / startBal) * 100
        : 0;

    const vol = annualizedVolatility(
      eqPts.map((p) => ({ ts: p.ts.toISOString(), equity: p.equity })),
    );

    // Single-currency XIRR strictly in primary account currency (SC-01 & SC-04)
    const primaryCashSummary = persona.cashByCurrency.find(
      (c) => c.currency === currency,
    );
    const terminalTs =
      eqPts.length > 0
        ? eqPts[eqPts.length - 1]!.ts
        : new Date("2026-01-20T20:00:00Z");
    const xirrRes = computeCurrencyXirr({
      currency,
      cashSummary: primaryCashSummary,
      valuation: primaryValuation,
      terminalTs,
    });

    return {
      indexPortfolio,
      indexBench,
      benchSymbol: benchSeries?.symbol ?? "Synthetic Index",
      portfolioReturnPct,
      benchReturnPct,
      vol,
      mwr: xirrRes.rate,
    };
  }, [persona, currency, primaryValuation]);

  // 3. Real DCA + Dividend + MER Projection via src/investor/core.ts (single currency — SC-01)
  const projection = useMemo(() => {
    const startingValue = Math.max(
      10000,
      Math.round(
        primaryValuation.totalEquity > 0
          ? primaryValuation.totalEquity
          : persona.meta.account.startingBalance + persona.stats.netPnl,
      ),
    );
    return projectPortfolio({
      startingValue,
      monthlyContribution: monthlyContrib,
      annualContributionGrowthPct: 3,
      annualReturnPct: annualReturn,
      annualDividendYieldPct: divYield,
      years: horizonYears,
      annualFeePct: merFee,
    });
  }, [
    primaryValuation.totalEquity,
    persona.meta.account.startingBalance,
    persona.stats.netPnl,
    monthlyContrib,
    annualReturn,
    divYield,
    merFee,
    horizonYears,
  ]);

  // 5. Real Canadian ACB Lot Ledger + 30-day Superficial Loss Scanner via src/investor/core.ts
  const acbAudit = useMemo(() => {
    const targetSym =
      persona.openHoldings[0]?.position.instrument ??
      persona.fills[0]?.instrument ??
      "XEQT@TSX";
    const symFills = persona.fills.filter((f) => f.instrument === targetSym);
    const events: AcbEvent[] = symFills.map((f) => ({
      ts: f.ts,
      type: f.side === "buy" ? "buy" : "sell",
      qty: f.qty,
      amount: f.price,
      commission: f.commission + f.fees,
    }));

    // Add persona cash dividends for this symbol (if any)
    for (const group of persona.cashByCurrency) {
      for (const item of group.items) {
        if (item.type === "dividend" && item.instrument === targetSym) {
          events.push({
            ts: new Date(item.ts),
            type: "dividend_cash",
            qty: 0,
            amount: item.amount,
          });
        }
      }
    }

    // For Jordan's investor showcase, include an illustrative tax-loss sale + 14-day repurchase
    // on VFV@TSX so the 30-day superficial-loss detector runs on real events
    const superficialSample: AcbEvent[] =
      persona.meta.id === "jordan-investor"
        ? [
            { ts: new Date("2025-05-02T15:00:00Z"), type: "buy", qty: 100, amount: 142.0, commission: 4.95 },
            { ts: new Date("2025-09-10T15:00:00Z"), type: "sell", qty: 40, amount: 136.5, commission: 4.95 },
            { ts: new Date("2025-09-24T15:00:00Z"), type: "buy", qty: 30, amount: 137.8, commission: 4.95 },
          ]
        : events;

    const ledger = acbLedger(events);
    const supFlags = confirmSuperficialLosses(superficialSample);
    return { symbol: targetSym, ledger, supFlags, isInvestorDemo: persona.meta.id === "jordan-investor" };
  }, [persona]);

  // 6. Sleeves for Flexible Rebalancing Studio + Annual Dividend Dry Powder (strictly primary currency — SC-01)
  const { rebalanceSleeves, annualDividends } = useMemo(() => {
    const eq = Math.max(10000, primaryValuation.totalEquity);
    const primaryCashDivs =
      persona.cashByCurrency.find((c) => c.currency === currency)?.dividends ?? 0;
    const annDiv =
      primaryCashDivs > 0 ? Math.round(primaryCashDivs * 4) : Math.round(eq * 0.018);

    if (persona.meta.id === "jordan-investor") {
      const primaryRows = primaryHoldingsSleeve?.rows ?? [];
      const valForSym = (prefix: string, fallback: number) => {
        const sum = primaryRows
          .filter((r) => r.holding.symbol.startsWith(prefix))
          .reduce((acc, r) => acc + Math.abs(r.holding.currentValue), 0);
        return sum > 0 ? Math.round(sum) : fallback;
      };
      // Strictly CAD-listed holdings only (USD VOO sleeve is excluded rather than added unconverted)
      const sleeves: RebalanceSleeveInput[] = [
        {
          id: "core-etf",
          label: "Core Global Equity ETF (XEQT · CAD)",
          ticker: "XEQT",
          unitPrice: 33.91,
          kind: "index_etf",
          currentValue: valForSym("XEQT", 31214),
          targetPct: 45,
          drawdownPct: -4.8,
        },
        {
          id: "us-cad-etf",
          label: "S&P 500 CAD-Listed ETF (VFV · CAD)",
          ticker: "VFV",
          unitPrice: 151.76,
          kind: "index_etf",
          currentValue: valForSym("VFV", 18211),
          targetPct: 25,
          drawdownPct: -7.4,
        },
        {
          id: "ca-banks",
          label: "Canadian Bank Equity (RY · CAD)",
          ticker: "RY",
          unitPrice: 171.5,
          kind: "single_stock",
          currentValue: valForSym("RY", 19458),
          targetPct: 15,
          drawdownPct: -3.6,
        },
        {
          id: "bond-reserve",
          label: "Defensive Bond & Reserve Buffer (ZAG · CAD)",
          ticker: "ZAG",
          unitPrice: 13.65,
          kind: "bond_cash",
          currentValue: valForSym("ZAG", 8190),
          targetPct: 15,
          drawdownPct: 1.2,
          isReserve: true,
        },
      ];
      return { rebalanceSleeves: sleeves, annualDividends: annDiv };
    }

    const sleeves: RebalanceSleeveInput[] = [
      {
        id: "broad-idx",
        label: "Broad Index ETFs (SPY / QQQ)",
        ticker: "SPY",
        unitPrice: 591.19,
        kind: "index_etf",
        currentValue: Math.round(eq * 0.54),
        targetPct: 55,
        drawdownPct: -6.2,
      },
      {
        id: "active-eq",
        label: "Active / Swing Positions",
        ticker: "QQQ",
        unitPrice: 517.03,
        kind: "single_stock",
        currentValue: Math.round(eq * 0.28),
        targetPct: 25,
        drawdownPct: -4.5,
      },
      {
        id: "metals-reserve",
        label: "Gold / Cash Defensive Buffer",
        ticker: "GLD",
        unitPrice: 261.31,
        kind: "precious_metals",
        currentValue: Math.round(eq * 0.18),
        targetPct: 20,
        drawdownPct: 4.1,
        isReserve: true,
      },
    ];
    return { rebalanceSleeves: sleeves, annualDividends: annDiv };
  }, [primaryHoldingsSleeve, primaryValuation.totalEquity, currency, persona]);

  // 7. Tax-Loss Harvest Lots (real underwater open lots + illustrative book when flat/green)
  const harvestBook = useMemo(() => {
    const realLosers: TaxLotInput[] = [];
    for (const h of holdings) {
      if (h.lastKnown < h.avgCost && h.qty > 0) {
        realLosers.push({
          id: `real-${h.symbol}`,
          symbol: h.symbol,
          name: persona.instruments.get(h.symbol)?.name ?? h.symbol,
          currency: persona.instruments.get(h.symbol)?.currency ?? currency,
          qty: h.qty,
          avgCost: h.avgCost,
          currentPrice: h.lastKnown,
          pointValue: persona.instruments.get(h.symbol)?.pointValue ?? 1,
          recentBuyWithin30d: false,
          replacementCategory: "Broad Market Index ETF",
        });
      }
    }
    if (realLosers.length >= 2) {
      return { lots: realLosers, isIllustrative: false };
    }

    const sampleLots: TaxLotInput[] =
      currency === "CAD"
        ? [
            {
              id: "lot-xic",
              symbol: "XIC@TSX",
              name: "iShares Core S&P/TSX Capped Composite",
              currency: "CAD",
              qty: 320,
              avgCost: 41.8,
              currentPrice: 36.9,
              pointValue: 1,
              recentBuyWithin30d: false,
              replacementCategory: "Canadian Broad Equity (e.g., VCN / ZCN)",
            },
            {
              id: "lot-vfv",
              symbol: "VFV@TSX",
              name: "Vanguard S&P 500 Index ETF (CAD)",
              currency: "CAD",
              qty: 110,
              avgCost: 146.5,
              currentPrice: 135.2,
              pointValue: 1,
              recentBuyWithin30d: true,
              replacementCategory: "US Total Market Index (non-identical)",
            },
            {
              id: "lot-zag",
              symbol: "ZAG@TSX",
              name: "BMO Aggregate Bond Index ETF",
              currency: "CAD",
              qty: 600,
              avgCost: 14.95,
              currentPrice: 13.65,
              pointValue: 1,
              recentBuyWithin30d: false,
              replacementCategory: "Short/Mid Investment-Grade Bond ETF",
            },
            {
              id: "lot-xef",
              symbol: "XEF@TSX",
              name: "iShares Core MSCI EAFE IMI Index ETF",
              currency: "CAD",
              qty: 180,
              avgCost: 39.4,
              currentPrice: 35.1,
              pointValue: 1,
              recentBuyWithin30d: false,
              replacementCategory: "International Developed Broad ETF",
            },
          ]
        : [
            {
              id: "lot-qqq",
              symbol: "QQQ@NASDAQ",
              name: "Invesco QQQ Trust (Nasdaq-100)",
              currency: "USD",
              qty: 45,
              avgCost: 518.4,
              currentPrice: 482.2,
              pointValue: 1,
              recentBuyWithin30d: false,
              replacementCategory: "US Large-Cap Growth Index (non-identical)",
            },
            {
              id: "lot-iwm",
              symbol: "IWM@NYSE",
              name: "iShares Russell 2000 ETF",
              currency: "USD",
              qty: 90,
              avgCost: 234.0,
              currentPrice: 215.5,
              pointValue: 1,
              recentBuyWithin30d: false,
              replacementCategory: "US Small-Cap Broad Index (e.g., VB)",
            },
            {
              id: "lot-tlt",
              symbol: "TLT@NASDAQ",
              name: "iShares 20+ Year Treasury Bond ETF",
              currency: "USD",
              qty: 120,
              avgCost: 97.5,
              currentPrice: 88.2,
              pointValue: 1,
              recentBuyWithin30d: true,
              replacementCategory: "Intermediate Treasury ETF",
            },
          ];

    return { lots: [...realLosers, ...sampleLots], isIllustrative: true };
  }, [holdings, persona.instruments, currency]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Portfolio Analytics & Benchmarking
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Normalized Index-100 benchmarking, target-weight rebalance drift, DCA &
            MER compounding projections, per-currency exposure, and Canadian ACB
            tracking — powered by DeltaBench&apos;s pure investor engines.
          </p>
        </div>
        <span className="rounded border border-border bg-surface-raised px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
          Informational analytics only · not investment or tax advice
        </span>
      </div>

      <LearnCallout
        show={learnMode}
        title="Benchmarking, Flexible Rebalancing & Tax Tools"
        body="Use Overview to compare against benchmarks and model long-term compounding, Flexible Rebalancer for no-sell 'Buy the Discount' or Gold-reserve routing, Metals & Watchlist for SMA crossover alerts, and Tax-Loss Cart to plan year-end write-offs without tripping 30-day superficial-loss rules."
      />

      {/* Focused Portfolio Tool Tabs (UX-14 role=tablist/tab/aria-selected) */}
      <div
        role="tablist"
        aria-label="Portfolio tools"
        className="flex flex-wrap gap-1.5 border-b border-border pb-2"
      >
        {[
          { id: "overview" as const, label: "Overview", icon: PieChart },
          { id: "rebalance" as const, label: "Rebalancer", icon: Scale },
          { id: "watchlist" as const, label: "Watchlist & Metals", icon: Eye },
          { id: "tax" as const, label: "Tax-Loss & ACB", icon: ShoppingCart },
          { id: "alternatives" as const, label: "Net Worth & Alts", icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(t.id)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
                active
                  ? "bg-primary text-primary-foreground font-medium"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === "rebalance" ? (
        <div className="space-y-3">
          {secondaryHoldingsSleeves.length > 0 ? (
            <div className="rounded border border-border bg-surface-raised px-3.5 py-2 font-mono text-[11px] text-muted-foreground">
              Showing <strong className="text-foreground">{currency}</strong> sleeves only —{" "}
              {secondaryHoldingsSleeves
                .map(
                  (s) =>
                    `${s.currency} sleeve (${fmtCurrency(s.totalMark, s.currency)} across ${s.rows.map((r) => r.holding.symbol.split("@")[0]).join(", ")})`,
                )
                .join("; ")}{" "}
              is tracked separately (never added unconverted to {currency} targets).
            </div>
          ) : null}
          <RebalanceStudioCard
            personaId={persona.meta.id}
            currency={currency}
            initialSleeves={rebalanceSleeves}
            annualDividends={annualDividends}
            learnMode={learnMode}
            draft={toolDrafts?.rebalance}
            onDraftChange={(patch) =>
              onToolDraftsChange?.({
                rebalance: { ...(toolDrafts?.rebalance ?? {}), ...patch },
              })
            }
          />
        </div>
      ) : activeTab === "watchlist" ? (
        <WatchlistRegimeCard
          compact={false}
          learnMode={learnMode}
          customSpecs={customWatchlist}
          onCustomSpecsChange={onCustomWatchlistChange}
        />
      ) : activeTab === "alternatives" ? (
        <AlternativesNetWorthCard
          coreLiquidEquity={primaryValuation.totalEquity}
          coreBreakdown={{
            holdingsMark: primaryValuation.holdingsMark,
            uninvestedCash: primaryValuation.uninvestedCash,
          }}
          secondaryCurrencySleeves={secondaryValuations.map((v) => ({
            currency: v.currency,
            totalEquity: v.totalEquity,
            holdingsMark: v.holdingsMark,
            uninvestedCash: v.uninvestedCash,
          }))}
          currency={currency}
          items={altAssets}
          onItemsChange={onAltAssetsChange}
          learnMode={learnMode}
        />
      ) : activeTab === "tax" ? (
        <div className="space-y-4">
          {/* Sub-mode switcher prevents stacking two heavy tax tools (UX-10) */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={taxSubMode === "harvest"}
              onClick={() => setTaxSubMode("harvest")}
              className={`cursor-pointer rounded border px-3 py-1 font-mono text-xs ${
                taxSubMode === "harvest"
                  ? "border-primary bg-primary/15 text-primary font-medium"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              Year-End Tax-Loss Harvest Cart
            </button>
            <button
              type="button"
              aria-pressed={taxSubMode === "location"}
              onClick={() => setTaxSubMode("location")}
              className={`cursor-pointer rounded border px-3 py-1 font-mono text-xs ${
                taxSubMode === "location"
                  ? "border-primary bg-primary/15 text-primary font-medium"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              Account-Location Optimizer &amp; Canadian ACB
            </button>
          </div>

          {taxSubMode === "harvest" ? (
            <TaxLossHarvestCard
              accountName={persona.meta.account.name}
              currency={currency}
              lots={harvestBook.lots}
              isIllustrativeBook={harvestBook.isIllustrative}
              learnMode={learnMode}
              draft={toolDrafts?.taxHarvest}
              onDraftChange={(patch) =>
                onToolDraftsChange?.({
                  taxHarvest: { ...(toolDrafts?.taxHarvest ?? {}), ...patch },
                })
              }
            />
          ) : (
            <div className="space-y-4">
              <AccountLocationCard
                currency={currency}
                learnMode={learnMode}
                holdings={toolDrafts?.accountLocations}
                onHoldingsChange={(next) =>
                  onToolDraftsChange?.({ accountLocations: next })
                }
              />
              <div className="rounded border border-border bg-card p-4">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <Landmark className="h-4 w-4 text-primary" aria-hidden="true" />
                    Canadian ACB Lot Ledger &amp; 30-Day Superficial-Loss Scan
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Informational · not tax advice
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 font-mono text-xs tnum">
                  <div className="rounded bg-surface-raised p-2.5">
                    <div className="text-[10px] text-muted-foreground">Audited Symbol</div>
                    <div className="mt-0.5 font-semibold">{acbAudit.symbol}</div>
                  </div>
                  <div className="rounded bg-surface-raised p-2.5">
                    <div className="text-[10px] text-muted-foreground">Total ACB</div>
                    <div className="mt-0.5 font-semibold">
                      {fmtCurrency(acbAudit.ledger.totalAcb, currency)}
                    </div>
                  </div>
                  <div className="rounded bg-surface-raised p-2.5">
                    <div className="text-[10px] text-muted-foreground">Cash Dividends</div>
                    <div className="mt-0.5 font-semibold text-up">
                      {fmtCurrency(acbAudit.ledger.dividendsReceived, currency)}
                    </div>
                  </div>
                </div>
                {acbAudit.supFlags.length > 0 ? (
                  <div className="mt-3 rounded border border-warning/40 bg-warning/10 p-2.5 font-mono text-[11px] text-warning">
                    {acbAudit.isInvestorDemo ? "Illustrative VFV@TSX 30-day check: " : ""}
                    {acbAudit.supFlags[0]!.ts.toISOString().slice(0, 10)} ·{" "}
                    {fmtCurrency(acbAudit.supFlags[0]!.lossAmount, currency, { signed: true })} —{" "}
                    {acbAudit.supFlags[0]!.reason}
                  </div>
                ) : (
                  <div className="mt-3 font-mono text-[11px] text-muted-foreground">
                    0 superficial-loss windows flagged on {acbAudit.symbol}.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
      {/* KPI Row: Realized Trading Return, Volatility, Single-Currency XIRR, Per-Currency Holdings (SC-01 & SC-04) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Realized Trading Return</div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tnum ${
              benchmarkMetrics.portfolioReturnPct >= 0 ? "text-up" : "text-down"
            }`}
          >
            {benchmarkMetrics.portfolioReturnPct >= 0 ? "+" : ""}
            {benchmarkMetrics.portfolioReturnPct.toFixed(2)}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            vs {benchmarkMetrics.benchSymbol}:{" "}
            {benchmarkMetrics.benchReturnPct !== null
              ? `${benchmarkMetrics.benchReturnPct >= 0 ? "+" : ""}${benchmarkMetrics.benchReturnPct.toFixed(2)}%`
              : "—"}{" "}
            · excludes open MTM
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            Realized Curve Volatility (σ)
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tnum">
            {benchmarkMetrics.vol.sigma !== null
              ? `${(benchmarkMetrics.vol.sigma * 100).toFixed(1)}%`
              : "Low N"}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {benchmarkMetrics.vol.intervals} intervals · {benchmarkMetrics.vol.spanDays}d
            span
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            {currency} Sleeve Return (XIRR)
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tnum">
            {benchmarkMetrics.mwr !== null
              ? `${benchmarkMetrics.mwr >= 0 ? "+" : ""}${(benchmarkMetrics.mwr * 100).toFixed(1)}%`
              : `${benchmarkMetrics.portfolioReturnPct >= 0 ? "+" : ""}${benchmarkMetrics.portfolioReturnPct.toFixed(1)}%`}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {benchmarkMetrics.mwr !== null
              ? `${currency} cash-flow adjusted (XIRR)`
              : "Realized return (<2 cash flows)"}
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            Open Holdings ({holdingsByCurrency.length > 1 ? "Per Currency" : currency})
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-lg font-semibold tnum">
            {holdingsByCurrency.length === 0 ? (
              <span>{fmtCurrency(0, currency)}</span>
            ) : (
              holdingsByCurrency.map((s, idx) => (
                <span key={s.currency}>
                  {idx > 0 ? (
                    <span className="mr-2 text-muted-foreground">·</span>
                  ) : null}
                  {fmtCompactCurrency(s.totalMark, s.currency, { signed: false })}
                </span>
              ))
            )}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {holdings.length} open position{holdings.length === 1 ? "" : "s"} ·{" "}
            {holdingsByCurrency.length > 1
              ? "never summed unconverted"
              : `${currency} cash ${fmtCompactCurrency(primaryValuation.uninvestedCash, currency, { signed: false })}`}
          </div>
        </div>
      </div>

      {/* Index-100 Realized Curve vs Benchmark */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Realized Trading Curve vs. Synthetic Benchmark (Index-100)
            </h2>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 bg-up" /> Account (Index 100)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 border-t border-dashed border-muted-foreground" />{" "}
              {benchmarkMetrics.benchSymbol} (Synthetic)
            </span>
          </div>
        </div>
        <EquityCurveChart
          equity={benchmarkMetrics.indexPortfolio}
          baseline={100}
          benchmark={benchmarkMetrics.indexBench}
          palette={palette}
          height={210}
        />
      </div>

      {/* Per-Currency Exposure & Holdings Table (De-duplicated — Rebalancer & ACB live in their dedicated tabs, UX-02) */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold">
              Holdings Weight &amp; Per-Currency Exposure
            </h2>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => onTabChange("rebalance")}
              className="cursor-pointer text-primary hover:underline"
            >
              Open Rebalancer →
            </button>
            <button
              type="button"
              onClick={() => onTabChange("tax")}
              className="cursor-pointer text-muted-foreground hover:text-primary hover:underline"
            >
              Tax-Loss &amp; ACB →
            </button>
          </div>
        </div>

          {exposure.length === 0 ? (
            <p className="rounded bg-surface-raised p-3 text-xs text-muted-foreground">
              No open positions in {persona.meta.account.name} (intraday flat).
              Switch to <strong>Questrade TFSA + Margin</strong> or{" "}
              <strong>IBKR Margin Swing</strong> in the sidebar to inspect live
              multi-currency holdings and concentration alerts.
            </p>
          ) : (
            <div className="space-y-3">
              {/* Per-Currency Holdings Allocation Stacked Bars (SC-01: each currency sums to 100.0% independently) */}
              {holdingsByCurrency.map((sleeve) => (
                <div
                  key={sleeve.currency}
                  className="space-y-1.5 rounded border border-border bg-surface-raised p-2.5"
                >
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase text-muted-foreground">
                    <span>
                      {sleeve.currency} Holdings Weight Breakdown (
                      {fmtCurrency(sleeve.totalMark, sleeve.currency)})
                    </span>
                    <span>Sum: 100.0%</span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-sm bg-background">
                    {sleeve.rows.map((row, idx) => {
                      const colors = [
                        "bg-chart-1",
                        "bg-chart-3",
                        "bg-chart-4",
                        "bg-chart-6",
                        "bg-chart-7",
                        "bg-chart-2",
                      ];
                      return (
                        <div
                          key={row.holding.symbol}
                          className={`h-full ${colors[idx % colors.length]}`}
                          style={{ width: `${row.weightPct.toFixed(1)}%` }}
                          title={`${row.holding.symbol}: ${row.weightPct.toFixed(1)}% of ${sleeve.currency} sleeve`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
                    {sleeve.rows.map((row) => (
                      <span key={row.holding.symbol}>
                        <strong className="text-foreground">
                          {row.holding.symbol.split("@")[0]}
                        </strong>{" "}
                        {row.weightPct.toFixed(1)}%
                      </span>
                    ))}
                  </div>
                </div>
              ))}

              {exposure.map((sleeve) => (
                <div
                  key={sleeve.currency}
                  className="space-y-2 rounded border border-border bg-surface-raised p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                    <span className="font-semibold text-primary">
                      {sleeve.currency} Exposure Sleeve
                    </span>
                    <span className="tnum">
                      Gross {fmtCurrency(sleeve.gross, sleeve.currency)} · Net{" "}
                      {fmtCurrency(sleeve.net, sleeve.currency)}
                    </span>
                  </div>
                  {sleeve.concentrated.length > 0 ? (
                    <div className="flex items-center gap-1.5 rounded border border-warning/40 bg-warning/10 px-2 py-1 font-mono text-[11px] text-warning">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Concentration ≥50% gross: {sleeve.concentrated.join(", ")}
                    </div>
                  ) : null}
                  <table className="w-full text-left text-xs">
                    <thead className="text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-2">Symbol</th>
                        <th className="py-1 pr-2 text-right">Qty</th>
                        <th className="py-1 pr-2 text-right">Cost Basis</th>
                        <th className="py-1 text-right">Value @ Mark</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sleeve.symbols.map((s) => (
                        <tr key={s.instrument} className="border-t border-border font-mono">
                          <td className="py-1 pr-2 font-medium">{s.instrument}</td>
                          <td className="py-1 pr-2 text-right tnum">{s.qty}</td>
                          <td className="py-1 pr-2 text-right text-muted-foreground tnum">
                            {fmtCurrency(s.costBasis, sleeve.currency)}
                          </td>
                          <td className="py-1 text-right font-semibold tnum">
                            {fmtCurrency(s.valueAtLast, sleeve.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
      </div>

      {/* Collapsible DCA + Dividend + MER Compounding Projector (UX-02 & UX-10) */}
      <details className="rounded border border-border bg-card p-4">
        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
            <span className="text-base font-semibold">
              Long-Term DCA, Dividend &amp; MER Fee-Drag Projector
            </span>
          </div>
          <div className="flex flex-wrap gap-3 font-mono text-xs tnum">
            <span>
              {horizonYears}y Projected:{" "}
              <strong className="text-up">
                {fmtCompactCurrency(projection.finalValue, currency, { signed: false })}
              </strong>
            </span>
            <span className="text-primary">Expand sliders ▾</span>
          </div>
        </summary>
        <div className="mt-4 border-t border-border pt-4">

        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <label htmlFor="proj-monthly" className="space-y-1 text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>Monthly DCA</span>
              <span className="font-mono text-foreground">{fmtCurrency(monthlyContrib, currency, { decimals: 0 })}</span>
            </span>
            <input
              id="proj-monthly"
              name="proj-monthly"
              type="range"
              min={0}
              max={6000}
              step={250}
              value={monthlyContrib}
              onChange={(e) => setMonthlyContrib(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label htmlFor="proj-return" className="space-y-1 text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>Annual Return</span>
              <span className="font-mono text-foreground">{annualReturn.toFixed(1)}%</span>
            </span>
            <input
              id="proj-return"
              name="proj-return"
              type="range"
              min={2}
              max={12}
              step={0.5}
              value={annualReturn}
              onChange={(e) => setAnnualReturn(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label htmlFor="proj-div" className="space-y-1 text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>Dividend Yield</span>
              <span className="font-mono text-foreground">{divYield.toFixed(1)}%</span>
            </span>
            <input
              id="proj-div"
              name="proj-div"
              type="range"
              min={0}
              max={6}
              step={0.2}
              value={divYield}
              onChange={(e) => setDivYield(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label htmlFor="proj-mer" className="space-y-1 text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>Annual MER Fee</span>
              <span className="font-mono text-foreground">{merFee.toFixed(2)}%</span>
            </span>
            <input
              id="proj-mer"
              name="proj-mer"
              type="range"
              min={0}
              max={2.2}
              step={0.05}
              value={merFee}
              onChange={(e) => setMerFee(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label htmlFor="proj-years" className="space-y-1 text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>Horizon</span>
              <span className="font-mono text-foreground">{horizonYears} yrs</span>
            </span>
            <input
              id="proj-years"
              name="proj-years"
              type="range"
              min={5}
              max={30}
              step={1}
              value={horizonYears}
              onChange={(e) => setHorizonYears(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
        </div>

        <ProjectionChart projection={projection} currency={currency} />
        </div>
      </details>
        </>
      )}
    </section>
  );
}
