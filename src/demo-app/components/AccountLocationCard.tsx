import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Landmark, Sparkles } from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import {
  auditAccountLocations,
  type AccountBucket,
  type AccountLocationHolding,
} from "../investor-tools.js";
import { LearnCallout } from "./LearnCallout.js";

const DEFAULT_HOLDINGS: AccountLocationHolding[] = [
  {
    id: "loc-xeqt",
    symbol: "XEQT@TSX",
    name: "iShares Core All-Equity ETF",
    value: 44000,
    profile: "canadian_equity_etf",
    account: "TFSA",
  },
  {
    id: "loc-voo",
    symbol: "VOO@NYSE",
    name: "Vanguard S&P 500 ETF (US-listed)",
    value: 22500,
    profile: "us_listed_etf",
    account: "TFSA",
  },
  {
    id: "loc-zag",
    symbol: "ZAG@TSX",
    name: "BMO Aggregate Bond Index ETF",
    value: 14000,
    profile: "fixed_income_bond",
    account: "MARGIN",
  },
  {
    id: "loc-ry",
    symbol: "RY@TSX",
    name: "Royal Bank of Canada (Eligible Divs)",
    value: 11500,
    profile: "canadian_dividend_stock",
    account: "MARGIN",
  },
  {
    id: "loc-gld",
    symbol: "GLD@NYSE",
    name: "SPDR Gold Trust (Reserve Buffer)",
    value: 13500,
    profile: "precious_metals_etf",
    account: "TFSA",
  },
];

export function AccountLocationCard({
  currency,
  learnMode,
  holdings: controlledHoldings,
  onHoldingsChange,
}: {
  currency: string;
  learnMode: boolean;
  holdings?: AccountLocationHolding[] | undefined;
  onHoldingsChange?: ((next: AccountLocationHolding[]) => void) | undefined;
}) {
  const [localHoldings, setLocalHoldings] =
    useState<AccountLocationHolding[]>(DEFAULT_HOLDINGS);
  const holdings = controlledHoldings ?? localHoldings;
  const setHoldings = (
    updater:
      | AccountLocationHolding[]
      | ((prev: AccountLocationHolding[]) => AccountLocationHolding[]),
  ) => {
    const next = typeof updater === "function" ? updater(holdings) : updater;
    if (onHoldingsChange) onHoldingsChange(next);
    else setLocalHoldings(next);
  };

  const audit = useMemo(() => auditAccountLocations(holdings), [holdings]);

  function moveHolding(id: string, nextAccount: AccountBucket) {
    setHoldings((prev) =>
      prev.map((h) => (h.id === id ? { ...h, account: nextAccount } : h)),
    );
  }

  function applySuggestedAll() {
    const suggestedById = new Map(
      audit.findings.map((f) => [f.holdingId, f.suggestedBucket]),
    );
    setHoldings((prev) =>
      prev.map((h) => ({
        ...h,
        account: suggestedById.get(h.id) ?? h.account,
      })),
    );
  }

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              TFSA / RRSP / Margin Account-Location Rules Explorer
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Inspect how general Canadian account-location rules apply to sample ETF
            and reserve buckets (withholding treaty, bond interest sheltering, and
            taxable loss-harvesting eligibility).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded border px-2.5 py-1 font-mono text-xs font-semibold tnum ${
              audit.score >= 85
                ? "border-up/40 bg-up/15 text-up"
                : audit.score >= 60
                  ? "border-warning/40 bg-warning/15 text-warning"
                  : "border-down/40 bg-down/15 text-down"
            }`}
          >
            Rule Alignment: {audit.score}/100
          </span>
          {audit.inefficientCount > 0 ? (
            <button
              type="button"
              onClick={applySuggestedAll}
              className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-2.5 py-1 font-mono text-[11px] font-medium text-primary-foreground hover:opacity-90"
            >
              <Sparkles className="h-3 w-3" />
              Apply Sample Tax-Rule Mapping
            </button>
          ) : null}
        </div>
      </div>

      <LearnCallout
        show={learnMode}
        title="How Canadian account-location tax rules differ by asset type"
        body="General Canadian tax-rule mechanics: US-listed ETFs held in a TFSA are typically subject to 15% US dividend withholding, whereas RRSPs have treaty exemption; bond interest is sheltered in registered accounts; and capital losses can only be claimed in taxable Margin accounts (subject to 30-day superficial-loss rules across accounts). Illustrative rules only — does not model contribution room, income brackets, or personal tax advice."
      />

      <div className="space-y-2">
        {holdings.map((h) => {
          const finding = audit.findings.find((f) => f.holdingId === h.id)!;
          return (
            <div
              key={h.id}
              className={`rounded border p-3 ${
                finding.status === "inefficient"
                  ? "border-warning/45 bg-warning/5"
                  : finding.status === "caution"
                    ? "border-border bg-surface-raised"
                    : "border-up/30 bg-up/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {finding.status === "optimal" ? (
                    <CheckCircle2 className="h-4 w-4 text-up" />
                  ) : finding.status === "inefficient" ? (
                    <AlertTriangle className="h-4 w-4 text-warning" />
                  ) : (
                    <Info className="h-4 w-4 text-primary" />
                  )}
                  <span className="font-mono text-xs font-semibold text-foreground">
                    {h.symbol}
                  </span>
                  <span className="text-xs text-muted-foreground">{h.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground tnum">
                    ({fmtCurrency(h.value, currency, { decimals: 0 })})
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      finding.harvestEligible
                        ? "bg-primary/15 text-primary"
                        : "bg-surface-raised text-muted-foreground"
                    }`}
                  >
                    {finding.harvestEligible
                      ? "Loss-Harvest Eligible"
                      : "Registered (No Loss Write-Off)"}
                  </span>
                  <label htmlFor={`acct-${h.id}`} className="sr-only">
                    Account bucket for {h.symbol}
                  </label>
                  <select
                    id={`acct-${h.id}`}
                    value={h.account}
                    onChange={(e) =>
                      moveHolding(h.id, e.target.value as AccountBucket)
                    }
                    className="rounded border border-input bg-background px-2 py-1 font-mono text-xs font-semibold text-foreground"
                  >
                    <option value="TFSA">TFSA</option>
                    <option value="RRSP">RRSP</option>
                    <option value="MARGIN">Taxable Margin</option>
                  </select>
                </div>
              </div>

              <div className="mt-1.5 pl-6 text-xs">
                <span className="font-semibold text-foreground">
                  {finding.headline}:{" "}
                </span>
                <span className="text-muted-foreground">{finding.detail}</span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="font-mono text-[10px] text-muted-foreground">
        Canada–US treaty and CRA superficial-loss notes shown for educational
        planning only — not tax or investment advice. Confirm rules with a CPA
        or tax advisor before transferring assets.
      </p>
    </div>
  );
}
