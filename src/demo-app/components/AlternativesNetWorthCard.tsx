import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Layers,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import { validateNumericClaims } from "../numeric-validator.js";
import {
  computeEventCalibration,
  computeUnifiedNetWorth,
  type AlternativeAssetItem,
  type AlternativeCategory,
  type EventContractRecord,
} from "../investor-tools.js";
import { LearnCallout } from "./LearnCallout.js";

export const INITIAL_ALT_ASSETS: AlternativeAssetItem[] = [
  {
    id: "alt-btc",
    name: "Bitcoin & ETH (Cold Storage)",
    venue: "Self-Custody",
    category: "crypto",
    costBasis: 6200,
    currentMark: 9850,
    liquid: true,
    lastUpdated: "2026-01-20",
  },
  {
    id: "alt-poly",
    name: "Macro & Rate Event Contracts",
    venue: "Polymarket",
    category: "event_contracts",
    costBasis: 1400,
    currentMark: 1740,
    liquid: true,
    lastUpdated: "2026-01-20",
  },
  {
    id: "alt-bullion",
    name: "Physical Gold Maple Leaf Coins (2 oz)",
    venue: "Home Safe",
    category: "physical_metals",
    costBasis: 5400,
    currentMark: 7420,
    liquid: false,
    lastUpdated: "2026-01-18",
  },
  {
    id: "alt-pokemon",
    name: "Graded Pokémon PSA 10 Collection",
    venue: "Manual / Alt Vault",
    category: "collectibles",
    costBasis: 2800,
    currentMark: 4350,
    liquid: false,
    lastUpdated: "2026-01-12",
  },
  {
    id: "alt-steam",
    name: "CS2 / Steam Digital Inventory",
    venue: "Steam Market",
    category: "digital_items",
    costBasis: 1150,
    currentMark: 1620,
    liquid: false,
    lastUpdated: "2026-01-10",
  },
];

const SAMPLE_EVENT_HISTORY: EventContractRecord[] = [
  { id: "e1", market: "BoC Rate Hold (Jan)", entryProbPct: 72, won: true, stake: 250, netPnl: 97.2 },
  { id: "e2", market: "US CPI <= 2.9%", entryProbPct: 68, won: true, stake: 200, netPnl: 94.1 },
  { id: "e3", market: "Fed Cut in Q1", entryProbPct: 34, won: false, stake: 120, netPnl: -120 },
  { id: "e4", market: "Gold > $2,700 EOM", entryProbPct: 64, won: true, stake: 220, netPnl: 123.7 },
  { id: "e5", market: "Tech Earnings Beat", entryProbPct: 86, won: true, stake: 300, netPnl: 48.8 },
  { id: "e6", market: "Tariff Delay Before Feb", entryProbPct: 84, won: false, stake: 260, netPnl: -260 },
  { id: "e7", market: "CAD/USD < 1.44 EOM", entryProbPct: 52, won: true, stake: 180, netPnl: 166.1 },
  { id: "e8", market: "Oil > $80 EOM", entryProbPct: 48, won: false, stake: 150, netPnl: -150 },
  { id: "e9", market: "S&P Weekly Green", entryProbPct: 71, won: true, stake: 200, netPnl: 81.7 },
  { id: "e10", market: "BTC > $105k EOM", entryProbPct: 32, won: true, stake: 120, netPnl: 255 },
];

export interface SecondaryCurrencySleeve {
  currency: string;
  totalEquity: number;
  holdingsMark: number;
  uninvestedCash: number;
}

export function AlternativesNetWorthCard({
  coreLiquidEquity,
  coreBreakdown,
  secondaryCurrencySleeves = [],
  currency,
  items,
  onItemsChange,
  learnMode,
}: {
  coreLiquidEquity: number;
  coreBreakdown?: { holdingsMark: number; uninvestedCash: number };
  secondaryCurrencySleeves?: SecondaryCurrencySleeve[];
  currency: string;
  items: AlternativeAssetItem[];
  onItemsChange: (next: AlternativeAssetItem[]) => void;
  learnMode: boolean;
}) {
  const [includeIlliquid, setIncludeIlliquid] = useState<boolean>(true);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [removedAsset, setRemovedAsset] = useState<AlternativeAssetItem | null>(
    null,
  );
  const [focusLiquidity, setFocusLiquidity] = useState(true);
  const [focusCollectibles, setFocusCollectibles] = useState(true);
  const [focusCalibration, setFocusCalibration] = useState(true);

  // Add custom asset form
  const [name, setName] = useState("");
  const [venue, setVenue] = useState("");
  const [category, setCategory] = useState<AlternativeCategory>("collectibles");
  const [costBasis, setCostBasis] = useState(500);
  const [currentMark, setCurrentMark] = useState(650);
  const [liquid, setLiquid] = useState(false);

  const summary = useMemo(
    () => computeUnifiedNetWorth(coreLiquidEquity, items, includeIlliquid),
    [coreLiquidEquity, items, includeIlliquid],
  );

  const calibration = useMemo(
    () => computeEventCalibration(SAMPLE_EVENT_HISTORY),
    [],
  );

  // Customizable AI Net-Worth Briefing gated by validateNumericClaims
  const briefing = useMemo(() => {
    const highBand = calibration.find((b) => b.label.includes(">80%"));
    const favBand = calibration.find((b) => b.label.includes("60–80%"));
    const parts: string[] = [];
    const allowlist: number[] = [
      summary.totalNetWorth,
      summary.liquidTotal,
      summary.illiquidTotal,
      summary.illiquidPct,
      summary.altUnrealizedPnl,
      items.length,
    ];

    if (focusLiquidity) {
      parts.push(
        `Total tracked net worth is ${fmtCurrency(summary.totalNetWorth, currency)} (${fmtCurrency(summary.liquidTotal, currency)} liquid${
          includeIlliquid
            ? `, ${fmtCurrency(summary.illiquidTotal, currency)} or ${summary.illiquidPct.toFixed(1)}% in illiquid/manual-mark assets`
            : "; illiquid collectibles currently excluded from active totals"
        }).`,
      );
    }
    if (focusCollectibles) {
      parts.push(
        `Across ${items.length} tracked crypto & alternative positions, estimated unrealized gain vs. recorded cost basis is ${fmtCurrency(summary.altUnrealizedPnl, currency, { signed: true })}. Manual valuations remain isolated from your core brokerage XIRR and rebalance rules.`,
      );
    }
    if (focusCalibration && highBand && favBand) {
      allowlist.push(
        60,
        80,
        favBand.avgImpliedPct,
        favBand.actualWinPct,
        highBand.avgImpliedPct,
        highBand.actualWinPct,
      );
      parts.push(
        `Event-contract calibration: in the 60–80% band your implied odds averaged ${favBand.avgImpliedPct.toFixed(1)}% with a ${favBand.actualWinPct.toFixed(1)}% realized hit rate, whereas >80% bets averaged ${highBand.avgImpliedPct.toFixed(1)}% implied vs. ${highBand.actualWinPct.toFixed(1)}% realized — watch tail risk on heavy favorites.`,
      );
    }
    const text =
      parts.join(" ") ||
      "Select one or more focus areas above to generate a verified net-worth briefing.";
    const check = validateNumericClaims(text, allowlist);
    return { text, check };
  }, [
    summary,
    items.length,
    currency,
    includeIlliquid,
    focusLiquidity,
    focusCollectibles,
    focusCalibration,
    calibration,
  ]);

  function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onItemsChange([
      ...items,
      {
        id: `alt-${Date.now()}`,
        name: name.trim(),
        venue: venue.trim() || "Manual Entry",
        category,
        costBasis: Math.max(0, costBasis),
        currentMark: Math.max(0, currentMark),
        liquid,
        lastUpdated: "2026-01-20",
      },
    ]);
    setName("");
    setVenue("");
    setShowAddForm(false);
  }

  function handleRemoveAsset(target: AlternativeAssetItem) {
    setRemovedAsset(target);
    onItemsChange(items.filter((x) => x.id !== target.id));
  }

  function handleUndoRemove() {
    if (!removedAsset) return;
    onItemsChange([...items, removedAsset]);
    setRemovedAsset(null);
  }

  return (
    <div className="space-y-4">
      {/* Unified Net Worth Overview */}
      <div className="space-y-4 rounded border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">
                Complete Net Worth &amp; Alternative Assets Ledger
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Track spot crypto, Polymarket event contracts, physical metals,
              graded Pokémon cards, Steam items, or fractional alternatives
              alongside your core portfolio — without distorting brokerage
              metrics.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded border border-border bg-surface-raised px-3 py-1.5 font-mono text-xs text-foreground">
            <input
              type="checkbox"
              checked={includeIlliquid}
              onChange={(e) => setIncludeIlliquid(e.target.checked)}
              className="accent-primary"
            />
            <span>Include illiquid collectibles &amp; digital items</span>
          </label>
        </div>

        <LearnCallout
          show={learnMode}
          title="Keep complete net worth visible without polluting active stats"
          body="Seeing your ETFs, crypto, bullion, and graded collectibles in one view gives you the full picture — while the liquid/illiquid boundary ensures unpriced collectibles never distort your brokerage XIRR or trigger index dip-buying rules."
        />

        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded border border-primary/40 bg-primary/10 p-3">
            <div className="text-[11px] text-primary">
              Total Tracked ({currency} Basis)
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tnum">
              {fmtCurrency(summary.totalNetWorth, currency)}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {includeIlliquid ? "Liquid + Illiquid sleeves" : "Liquid sleeves only"}
            </div>
          </div>

          <div className="rounded border border-border bg-surface-raised p-3">
            <div className="text-[11px] text-muted-foreground">
              Liquid Capital ({currency})
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tnum">
              {fmtCurrency(summary.liquidTotal, currency)}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {coreBreakdown
                ? `Holdings ${fmtCurrency(coreBreakdown.holdingsMark, currency)} + cash ${fmtCurrency(coreBreakdown.uninvestedCash, currency)} + liquid alts`
                : "Core portfolio + crypto + contracts"}
            </div>
          </div>

          <div className="rounded border border-border bg-surface-raised p-3">
            <div className="text-[11px] text-muted-foreground">
              Illiquid / Manual Mark
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tnum">
              {fmtCurrency(summary.illiquidTotal, currency)}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {includeIlliquid
                ? `${summary.illiquidPct.toFixed(1)}% of net worth`
                : "Excluded from total"}
            </div>
          </div>

          <div className="rounded border border-border bg-surface-raised p-3">
            <div className="text-[11px] text-muted-foreground">
              Alts Unrealized vs Cost
            </div>
            <div
              className={`mt-1 font-mono text-lg font-semibold tnum ${
                summary.altUnrealizedPnl >= 0 ? "text-up" : "text-down"
              }`}
            >
              {fmtCurrency(summary.altUnrealizedPnl, currency, { signed: true })}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              Manual &amp; spot marks
            </div>
          </div>
        </div>

        {/* Secondary Currency Sleeves — Tracked Separately Without Assumed FX (SC-01) */}
        {secondaryCurrencySleeves.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-surface-raised px-3 py-2 font-mono text-[11px]">
            <span className="text-muted-foreground">
              Other Currency Sleeves (separate — no assumed FX rate):
            </span>
            <div className="flex flex-wrap gap-3 text-foreground">
              {secondaryCurrencySleeves.map((s) => (
                <span key={s.currency} className="tnum">
                  <strong>{s.currency}:</strong> {fmtCurrency(s.totalEquity, s.currency)}{" "}
                  <span className="text-muted-foreground">
                    (holdings {fmtCurrency(s.holdingsMark, s.currency)} + cash{" "}
                    {fmtCurrency(s.uninvestedCash, s.currency)})
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* Stacked Category Allocation Bar */}
        <div className="space-y-2 rounded border border-border bg-surface-raised p-3">
          <div className="flex h-3 w-full overflow-hidden rounded-sm bg-background">
            {summary.byCategory.map((cat, idx) => {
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
                  key={cat.key}
                  className={`h-full ${colors[idx % colors.length]}`}
                  style={{ width: `${cat.pct}%` }}
                  title={`${cat.label}: ${cat.pct.toFixed(1)}%`}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
            {summary.byCategory.map((cat) => (
              <span key={cat.key} className="text-muted-foreground">
                <strong className="text-foreground">{cat.label}:</strong>{" "}
                {cat.pct.toFixed(1)}% ({fmtCurrency(cat.value, currency, { decimals: 0 })})
              </span>
            ))}
          </div>
        </div>

        {/* Asset Ledger Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3">Asset / Collection</th>
                <th className="py-1.5 pr-3">Venue</th>
                <th className="py-1.5 pr-3">Liquidity</th>
                <th className="py-1.5 pr-3 text-right">Cost Basis</th>
                <th className="py-1.5 pr-3 text-right">Current Mark</th>
                <th className="py-1.5 pr-3 text-right">Est. Gain</th>
                <th className="py-1.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const pnl = item.currentMark - item.costBasis;
                const hidden = !item.liquid && !includeIlliquid;
                return (
                  <tr
                    key={item.id}
                    className={`border-t border-border font-mono ${
                      hidden ? "opacity-45" : ""
                    }`}
                  >
                    <td className="py-2 pr-3 font-sans font-medium text-foreground">
                      {item.name}
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">{item.venue}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          item.liquid
                            ? "bg-up/15 text-up"
                            : "bg-warning/15 text-warning"
                        }`}
                      >
                        {item.liquid ? "Liquid" : "Illiquid / Manual"}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right text-muted-foreground tnum">
                      {fmtCurrency(item.costBasis, currency)}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold tnum">
                      {fmtCurrency(item.currentMark, currency)}
                    </td>
                    <td
                      className={`py-2 pr-3 text-right font-semibold tnum ${
                        pnl >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {fmtCurrency(pnl, currency, { signed: true })}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveAsset(item)}
                        aria-label={`Remove ${item.name}`}
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:text-down"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Undo Removal Banner (UX-13) */}
        {removedAsset ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs"
          >
            <span>Removed &ldquo;{removedAsset.name}&rdquo; from session ledger.</span>
            <button
              type="button"
              onClick={handleUndoRemove}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-2.5 py-0.5 font-mono text-[11px] text-primary hover:border-primary"
            >
              <RotateCcw className="h-3 w-3" />
              Undo
            </button>
          </div>
        ) : null}

        {/* Progressive Disclosure for Add Asset Form (UX-10) */}
        <div className="flex justify-end">
          <button
            type="button"
            aria-expanded={showAddForm}
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-3 py-1 font-mono text-xs text-foreground hover:border-primary"
          >
            <Plus className="h-3.5 w-3.5 text-primary" />
            {showAddForm ? "Hide Add Form" : "Add Asset / Collection"}
          </button>
        </div>

        {showAddForm ? (
        <form
          onSubmit={handleAddAsset}
          className="grid grid-cols-1 gap-2 rounded border border-border bg-surface-raised p-3 sm:grid-cols-6 sm:items-end"
        >
          <label className="space-y-1 text-[11px] text-muted-foreground sm:col-span-2">
            <span className="block">Add Asset / Collection</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Charizard PSA 9, SOL Staking, Painting Share"
              className="w-full rounded border border-input bg-background px-2 py-1 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span className="block">Category</span>
            <select
              value={category}
              onChange={(e) => {
                const next = e.target.value as AlternativeCategory;
                setCategory(next);
                setLiquid(next === "crypto" || next === "event_contracts");
              }}
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
            >
              <option value="collectibles">Collectibles / Cards</option>
              <option value="digital_items">Steam / Digital Items</option>
              <option value="crypto">Crypto</option>
              <option value="event_contracts">Event Contracts</option>
              <option value="physical_metals">Physical Metals</option>
              <option value="fractional_alt">Fractional Art / Alt</option>
            </select>
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span className="block">Cost Basis</span>
            <input
              type="number"
              min={0}
              value={costBasis}
              onChange={(e) => setCostBasis(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
            />
          </label>
          <label className="space-y-1 text-[11px] text-muted-foreground">
            <span className="block">Current Mark</span>
            <input
              type="number"
              min={0}
              value={currentMark}
              onChange={(e) => setCurrentMark(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
            />
          </label>
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Asset
          </button>
        </form>
        ) : null}
      </div>

      {/* Bottom Grid: Event-Contract Calibration + Customizable Verified AI Net-Worth Briefing */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Polymarket / Event-Contract Probability Calibration */}
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold">
                Event-Contract Probability Calibration
              </h3>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              Polymarket / Kalshi lens · 10 sample contracts
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Compares your entry implied probability against actual realized win
            rate — catching overconfidence on &ldquo;85% sure&rdquo; contracts
            before a single tail loss wipes out 6 wins.
          </p>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-2">Odds Band</th>
                <th className="py-1.5 pr-2 text-right">N</th>
                <th className="py-1.5 pr-2 text-right">Implied</th>
                <th className="py-1.5 pr-2 text-right">Realized</th>
                <th className="py-1.5 text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              {calibration.map((b) => (
                <tr key={b.label} className="border-t border-border font-mono">
                  <td className="py-1.5 pr-2 font-sans text-foreground">
                    {b.label}
                  </td>
                  <td className="py-1.5 pr-2 text-right tnum">{b.count}</td>
                  <td className="py-1.5 pr-2 text-right text-muted-foreground tnum">
                    {b.avgImpliedPct.toFixed(0)}%
                  </td>
                  <td
                    className={`py-1.5 pr-2 text-right font-semibold tnum ${
                      b.edgePp >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {b.actualWinPct.toFixed(0)}%
                  </td>
                  <td
                    className={`py-1.5 text-right font-semibold tnum ${
                      b.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(b.netPnl, currency, { signed: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Customizable AI Net-Worth Briefing (Numeric-Claim Verified) */}
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold">
                Deterministic Net-Worth Summary
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded bg-up/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-up">
              <ShieldCheck className="h-3 w-3" />
              {briefing.check.valid
                ? `Template summary · ${briefing.check.checkedCount} numeric tokens matched`
                : "FLAGGED"}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              {
                label: "Liquidity Split",
                active: focusLiquidity,
                toggle: () => setFocusLiquidity((v) => !v),
              },
              {
                label: "Collectibles & Cost Basis",
                active: focusCollectibles,
                toggle: () => setFocusCollectibles((v) => !v),
              },
              {
                label: "Event Calibration",
                active: focusCalibration,
                toggle: () => setFocusCalibration((v) => !v),
              },
            ].map((pill) => (
              <button
                key={pill.label}
                type="button"
                onClick={pill.toggle}
                className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                  pill.active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-surface-raised text-muted-foreground"
                }`}
              >
                {pill.active ? <CheckCircle2 className="h-3 w-3" /> : null}
                {pill.label}
              </button>
            ))}
          </div>

          <div className="rounded border border-border bg-surface-raised p-3 text-xs leading-relaxed text-foreground">
            {briefing.text}
          </div>

          <p className="font-mono text-[10px] text-muted-foreground">
            Every figure above is cross-checked against deterministic ledger
            totals via validateNumericClaims() — descriptive analytics only,
            never buy/sell advice.
          </p>
        </div>
      </div>
    </div>
  );
}
