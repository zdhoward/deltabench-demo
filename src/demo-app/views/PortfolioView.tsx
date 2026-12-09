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
  allocationDrift,
  confirmSuperficialLosses,
  projectPortfolio,
  type AcbEvent,
} from "../../investor/core.js";
import {
  computeHoldings,
  largestRemainderAllocation,
} from "../../metrics/holdings.js";
import { computeExposure } from "../../exposure/compute.js";
import { annualizedVolatility } from "../../metrics/volatility.js";
import { xirr } from "../../metrics/catalog.js";
import { fmtCompactCurrency, fmtCurrency } from "../format-money.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { ProjectionChart } from "../components/ProjectionChart.js";
import { LearnCallout } from "../components/LearnCallout.js";
import { RebalanceStudioCard } from "../components/RebalanceStudioCard.js";
import { TaxLossHarvestCard } from "../components/TaxLossHarvestCard.js";
import { WatchlistRegimeCard } from "../components/WatchlistRegimeCard.js";
import { AccountLocationCard } from "../components/AccountLocationCard.js";
import { AlternativesNetWorthCard } from "../components/AlternativesNetWorthCard.js";
import type { RebalanceSleeveInput, TaxLotInput } from "../investor-tools.js";
import type { ComputedPersonaState, PaletteId } from "../types.js";

const DEFAULT_TARGETS: Record<string, Record<string, number>> = {
  "jordan-investor": {
    "Core Equity ETFs": 60,
    "US Index ETF (USD)": 20,
    "Canadian Banks": 10,
    "Fixed Income": 10,
  },
  "maya-swing": {
    "US Equities": 55,
    "Equity Options": 25,
    "FX Swing": 20,
  },
  "alex-futures": {
    "Core Index Futures": 70,
    "Cash Reserve": 30,
  },
};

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
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
  learnMode: boolean;
}) {
  const currency = persona.meta.account.currency;
  const [activeTab, setActiveTab] = useState<
    "overview" | "rebalance" | "watchlist" | "tax" | "alternatives"
  >("overview");

  // Interactive target allocation weights (rebalance planner)
  const initialWeights = DEFAULT_TARGETS[persona.meta.id] ?? {
    "Core Equity": 70,
    "Cash Reserve": 30,
  };
  const [targetWeights, setTargetWeights] =
    useState<Record<string, number>>(initialWeights);
  const [driftThreshold, setDriftThreshold] = useState(5);

  // Interactive DCA / Dividend / MER projection sliders
  const [monthlyContrib, setMonthlyContrib] = useState(
    persona.meta.account.kind === "investing" ? 2500 : 1000,
  );
  const [annualReturn, setAnnualReturn] = useState(7.5);
  const [divYield, setDivYield] = useState(2.2);
  const [merFee, setMerFee] = useState(0.2);
  const [horizonYears, setHorizonYears] = useState(15);

  // 1. Real holdings & per-currency exposure via synced engines
  const { holdings, exposure, allocationRows, totalHoldingsValue } = useMemo(() => {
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

    const allocs = largestRemainderAllocation(computed.map((h) => h.currentValue));
    const totalVal = computed.reduce((s, h) => s + Math.abs(h.currentValue), 0);

    return {
      holdings: computed,
      exposure: exp,
      allocationRows: computed.map((h, i) => ({
        holding: h,
        weightPct: allocs[i]?.display ?? 0,
        currency: persona.instruments.get(h.symbol)?.currency ?? currency,
        assetClass: persona.instruments.get(h.symbol)?.assetClass ?? "stock",
      })),
      totalHoldingsValue: totalVal,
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

    // Build MWR/XIRR cash-flow sequence (negative = contribution, positive = terminal value)
    const primaryCash = persona.cashByCurrency[0]?.items ?? [];
    const flowItems = primaryCash.filter(
      (c) => c.type === "deposit" || c.type === "withdrawal",
    );
    const netContrib = flowItems.reduce((s, c) => s + c.amount, 0);
    const flows: { ts: Date; amount: number }[] = flowItems.map((c) => ({
      ts: new Date(c.ts),
      amount: -c.amount,
    }));
    const terminalTs =
      eqPts.length > 0
        ? eqPts[eqPts.length - 1]!.ts
        : new Date("2026-01-20T20:00:00Z");
    const unrealizedTotal = holdings.reduce((s, h) => s + h.unrealized, 0);
    const terminalVal =
      (netContrib > 0 ? netContrib : startBal) +
      persona.stats.netPnl +
      unrealizedTotal +
      primaryCash
        .filter((c) => c.type === "dividend" || c.type === "interest")
        .reduce((s, c) => s + c.amount, 0);
    flows.push({ ts: terminalTs, amount: terminalVal });
    const mwr = flows.length >= 3 ? xirr(flows) : null;

    return {
      indexPortfolio,
      indexBench,
      benchSymbol: benchSeries?.symbol ?? "Synthetic Index",
      portfolioReturnPct,
      benchReturnPct,
      vol,
      mwr,
    };
  }, [persona, holdings]);

  // 3. Real Allocation Drift via src/investor/core.ts
  const drift = useMemo(() => {
    const currentByBucket: Record<string, number> = {};
    for (const key of Object.keys(targetWeights)) currentByBucket[key] = 0;

    if (allocationRows.length > 0) {
      for (const row of allocationRows) {
        const b = bucketForInstrument(
          row.holding.symbol,
          row.assetClass,
          persona.meta.id,
        );
        currentByBucket[b] = (currentByBucket[b] ?? 0) + Math.abs(row.holding.currentValue);
      }
    } else {
      // Flat intraday futures account — show capital split between active margin & cash reserve
      const eq = persona.meta.account.startingBalance + persona.stats.netPnl;
      currentByBucket["Core Index Futures"] = Math.round(eq * 0.62);
      currentByBucket["Cash Reserve"] = Math.round(eq * 0.38);
    }

    const normalizedTargets: Record<string, number> = {};
    const sum = Object.values(targetWeights).reduce((s, v) => s + Math.max(0, v), 0) || 1;
    for (const [k, v] of Object.entries(targetWeights)) {
      normalizedTargets[k] = Math.max(0, v) / sum;
    }

    return allocationDrift(
      { targets: normalizedTargets },
      { current: currentByBucket },
      driftThreshold,
    );
  }, [allocationRows, persona, targetWeights, driftThreshold]);

  // 4. Real DCA + Dividend + MER Projection via src/investor/core.ts
  const projection = useMemo(() => {
    const startingValue = Math.max(
      10000,
      Math.round(
        totalHoldingsValue > 0
          ? totalHoldingsValue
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
    totalHoldingsValue,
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

  // 6. Sleeves for Flexible Rebalancing Studio + Annual Dividend Dry Powder
  const { rebalanceSleeves, annualDividends } = useMemo(() => {
    const eq = Math.max(
      10000,
      persona.meta.account.startingBalance + persona.stats.netPnl,
    );
    const totalDivs = persona.cashByCurrency.reduce((s, c) => s + c.dividends, 0);
    const annDiv = totalDivs > 0 ? Math.round(totalDivs * 4) : Math.round(eq * 0.018);

    if (persona.meta.id === "jordan-investor") {
      const valFor = (bucket: string, fallback: number) => {
        const sum = allocationRows
          .filter((r) => bucketForInstrument(r.holding.symbol, r.assetClass, persona.meta.id) === bucket)
          .reduce((acc, r) => acc + Math.abs(r.holding.currentValue), 0);
        return sum > 0 ? Math.round(sum) : fallback;
      };
      const sleeves: RebalanceSleeveInput[] = [
        {
          id: "core-etf",
          label: "Core Global Equity ETFs (XEQT / VFV)",
          ticker: "XEQT",
          unitPrice: 33.91,
          kind: "index_etf",
          currentValue: valFor("Core Equity ETFs", 52000),
          targetPct: 50,
          drawdownPct: -4.8,
        },
        {
          id: "us-etf",
          label: "US S&P 500 Index ETF (VOO)",
          ticker: "VOO",
          unitPrice: 548.2,
          kind: "index_etf",
          currentValue: valFor("US Index ETF (USD)", 21000),
          targetPct: 25,
          drawdownPct: -7.4,
        },
        {
          id: "ca-banks",
          label: "Canadian Bank Equity (RY)",
          ticker: "RY",
          unitPrice: 171.5,
          kind: "single_stock",
          currentValue: valFor("Canadian Banks", 11000),
          targetPct: 10,
          drawdownPct: -3.6,
        },
        {
          id: "gold-reserve",
          label: "Gold & Defensive Buffer (GLD / ZAG)",
          ticker: "GLD",
          unitPrice: 261.31,
          kind: "precious_metals",
          currentValue: Math.max(valFor("Fixed Income", 10000), 12500),
          targetPct: 15,
          drawdownPct: 5.2,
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
  }, [allocationRows, persona]);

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

      {/* Focused Portfolio Tool Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
        {[
          { id: "overview" as const, label: "Overview & Benchmark", icon: PieChart },
          { id: "rebalance" as const, label: "Flexible Rebalancer", icon: Scale },
          { id: "watchlist" as const, label: "Metals & Watchlist", icon: Eye },
          { id: "tax" as const, label: "Tax-Loss Cart & ACB", icon: ShoppingCart },
          { id: "alternatives" as const, label: "Net Worth & Alts", icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
                active
                  ? "bg-primary text-primary-foreground font-medium"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === "rebalance" ? (
        <RebalanceStudioCard
          personaId={persona.meta.id}
          currency={currency}
          initialSleeves={rebalanceSleeves}
          annualDividends={annualDividends}
          learnMode={learnMode}
        />
      ) : activeTab === "watchlist" ? (
        <WatchlistRegimeCard compact={false} learnMode={learnMode} />
      ) : activeTab === "alternatives" ? (
        <AlternativesNetWorthCard
          coreLiquidEquity={Math.max(
            0,
            totalHoldingsValue > 0
              ? totalHoldingsValue
              : persona.meta.account.startingBalance + persona.stats.netPnl,
          )}
          currency={currency}
          learnMode={learnMode}
        />
      ) : activeTab === "tax" ? (
        <div className="space-y-4">
          <TaxLossHarvestCard
            accountName={persona.meta.account.name}
            currency={currency}
            lots={harvestBook.lots}
            isIllustrativeBook={harvestBook.isIllustrative}
            learnMode={learnMode}
          />
          <AccountLocationCard currency={currency} learnMode={learnMode} />
          <div className="rounded border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Landmark className="h-4 w-4 text-primary" />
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
      ) : (
        <>
      {/* KPI Row: Benchmark Return, Volatility, XIRR, Holdings Value */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Account Return</div>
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
              : "—"}
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            Annualized Volatility (σ)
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
            Money-Weighted Return (XIRR)
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tnum">
            {benchmarkMetrics.mwr !== null
              ? `${benchmarkMetrics.mwr >= 0 ? "+" : ""}${(benchmarkMetrics.mwr * 100).toFixed(1)}%`
              : `${benchmarkMetrics.portfolioReturnPct >= 0 ? "+" : ""}${benchmarkMetrics.portfolioReturnPct.toFixed(1)}%`}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {benchmarkMetrics.mwr !== null
              ? "Cash-flow weighted (bisection)"
              : "Simple return (<3 cash flows)"}
          </div>
        </div>

        <div className="rounded border border-border bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Open Holdings Mark</div>
          <div className="mt-1 font-mono text-xl font-semibold tnum">
            {totalHoldingsValue > 0
              ? fmtCompactCurrency(totalHoldingsValue, currency, { signed: false })
              : fmtCurrency(0, currency)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {holdings.length} open position{holdings.length === 1 ? "" : "s"} ·{" "}
            {exposure.length} currency sleeve{exposure.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Index-100 Portfolio vs Benchmark */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Portfolio vs. Synthetic Benchmark (Normalized Index-100)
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

      {/* Allocation Drift Planner + Per-Currency Exposure */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PieChart className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">
                Allocation Drift & Rebalance Planner
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {drift.rebalancePrompt ? (
                <span className="rounded bg-warning/15 px-2 py-0.5 font-mono text-[10px] uppercase text-warning">
                  Drift ≥ {driftThreshold}pp
                </span>
              ) : (
                <span className="rounded bg-up/15 px-2 py-0.5 font-mono text-[10px] uppercase text-up">
                  Within Band
                </span>
              )}
              <label htmlFor="drift-threshold" className="sr-only">
                Drift threshold percentage points
              </label>
              <input
                id="drift-threshold"
                name="drift-threshold"
                type="number"
                min={1}
                max={20}
                value={driftThreshold}
                onChange={(e) =>
                  setDriftThreshold(Math.max(1, Math.min(20, Number(e.target.value) || 5)))
                }
                className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs"
                title="Rebalance prompt threshold (pp)"
              />
            </div>
          </div>

          <div className="space-y-3">
            {drift.buckets.map((b) => {
              const over = b.driftPp > 0;
              return (
                <div
                  key={b.key}
                  className="space-y-1.5 rounded border border-border bg-surface-raised p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium">{b.key}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px] tnum">
                      <label htmlFor={`target-${b.key}`} className="text-muted-foreground">
                        Target %
                      </label>
                      <input
                        id={`target-${b.key}`}
                        name={`target-${b.key}`}
                        type="number"
                        min={0}
                        max={100}
                        value={targetWeights[b.key] ?? Math.round(b.targetPct)}
                        onChange={(e) =>
                          setTargetWeights((prev) => ({
                            ...prev,
                            [b.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-right font-mono text-xs"
                      />
                      <span className="text-muted-foreground">
                        Actual {b.actualPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* Dual bar: target marker + actual fill */}
                  <div className="relative h-2.5 overflow-hidden rounded-sm bg-background">
                    <div
                      className="h-full bg-primary/70"
                      style={{ width: `${Math.min(100, b.actualPct).toFixed(1)}%` }}
                    />
                    <div
                      className="absolute inset-y-0 w-0.5 bg-foreground"
                      style={{ left: `${Math.min(99, b.targetPct).toFixed(1)}%` }}
                      title={`Target ${b.targetPct.toFixed(1)}%`}
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-[11px] tnum">
                    <span className={Math.abs(b.driftPp) >= driftThreshold ? "text-warning" : "text-muted-foreground"}>
                      Drift {over ? "+" : ""}
                      {b.driftPp.toFixed(1)}pp
                    </span>
                    <span className={b.rebalanceDelta >= 0 ? "text-up" : "text-down"}>
                      Rebalance: {fmtCurrency(b.rebalanceDelta, currency, { signed: true })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Per-Currency Exposure & Holdings Table */}
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">
                Per-Currency Exposure & Concentration
              </h2>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              ≥50% single-symbol alert · never blended
            </span>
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
              {/* Visual Holdings Allocation Stacked Bar (largestRemainderAllocation -> 100.0%) */}
              {allocationRows.length > 0 ? (
                <div className="space-y-1.5 rounded border border-border bg-surface-raised p-2.5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase text-muted-foreground">
                    <span>Holdings Weight Breakdown</span>
                    <span>Sum: 100.0%</span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-sm bg-background">
                    {allocationRows.map((row, idx) => {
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
                          title={`${row.holding.symbol}: ${row.weightPct.toFixed(1)}%`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
                    {allocationRows.map((row) => (
                      <span key={row.holding.symbol}>
                        <strong className="text-foreground">
                          {row.holding.symbol.split("@")[0]}
                        </strong>{" "}
                        {row.weightPct.toFixed(1)}%
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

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

          {/* Canadian ACB + Superficial-Loss Audit */}
          <div className="mt-4 rounded border border-border bg-surface-raised p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Landmark className="h-3.5 w-3.5 text-primary" />
                Canadian ACB Lot Ledger & 30-Day Superficial-Loss Scan
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                Informational · not tax advice
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-xs tnum">
              <div>
                <div className="text-[10px] text-muted-foreground">Symbol</div>
                <div className="font-semibold">{acbAudit.symbol}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">Total ACB</div>
                <div className="font-semibold">
                  {fmtCurrency(acbAudit.ledger.totalAcb, currency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">
                  Cash Dividends
                </div>
                <div className="font-semibold text-up">
                  {fmtCurrency(acbAudit.ledger.dividendsReceived, currency)}
                </div>
              </div>
            </div>
            {acbAudit.supFlags.length > 0 ? (
              <div className="mt-2 rounded border border-warning/40 bg-warning/10 p-2 font-mono text-[11px] text-warning">
                {acbAudit.isInvestorDemo ? "Illustrative VFV@TSX 30-day check: " : ""}
                {acbAudit.supFlags[0]!.ts.toISOString().slice(0, 10)} ·{" "}
                {fmtCurrency(acbAudit.supFlags[0]!.lossAmount, currency, { signed: true })} —{" "}
                {acbAudit.supFlags[0]!.reason}
              </div>
            ) : (
              <div className="mt-2 font-mono text-[11px] text-muted-foreground">
                0 superficial-loss windows flagged on {acbAudit.symbol}.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive DCA + Dividend + MER Compounding Calculator */}
      <div className="rounded border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              DCA, Dividend & MER Fee-Drag Projector
            </h2>
          </div>
          <div className="flex flex-wrap gap-4 font-mono text-xs tnum">
            <span>
              Projected:{" "}
              <strong className="text-up">
                {fmtCompactCurrency(projection.finalValue, currency, { signed: false })}
              </strong>
            </span>
            <span>
              Contributions:{" "}
              <strong>{fmtCompactCurrency(projection.totalContributions, currency, { signed: false })}</strong>
            </span>
            <span>
              Compounded Growth:{" "}
              <strong className="text-primary">
                {fmtCompactCurrency(projection.totalGrowth, currency, { signed: true })}
              </strong>
            </span>
            <span>
              Cumulative Divs:{" "}
              <strong>{fmtCompactCurrency(projection.totalDividends, currency, { signed: false })}</strong>
            </span>
          </div>
        </div>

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
        </>
      )}
    </section>
  );
}
