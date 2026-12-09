import { useMemo, useState } from "react";
import { BookMarked, CheckSquare, Plus } from "lucide-react";
import { computeStats } from "../../metrics/catalog.js";
import { fmtCurrency } from "../format-money.js";
import { LearnCallout } from "./LearnCallout.js";
import type { ComputedPersonaState, ReceiptsSelection } from "../types.js";

export interface PlaybookSetup {
  id: string;
  name: string;
  marketStyle: string;
  matchTag: string;
  checklist: string[];
}

export function defaultSetupsForPersona(personaId: string): PlaybookSetup[] {
  if (personaId === "jordan-investor") {
    return [
      {
        id: "setup-dca",
        name: "Scheduled Index DCA",
        marketStyle: "Core ETFs",
        matchTag: "followed-plan",
        checklist: [
          "Broad index ETF (no single-company idiosyncratic risk)",
          "Funded from new cash / dividends without selling winners",
          "Logged ACB & currency sleeve cleanly",
        ],
      },
      {
        id: "setup-dip",
        name: "Discounted Sleeve Add",
        marketStyle: "Rebalance",
        matchTag: "patience",
        checklist: [
          "Index sleeve trading below 50-day SMA or underweight",
          "Verified dry powder or reserve buffer available",
          "Zero panic selling of core holdings",
        ],
      },
      {
        id: "setup-cc",
        name: "Covered Call Income",
        marketStyle: "Options Overlay",
        matchTag: "good-process",
        checklist: [
          "Strike selected above cost basis / ACB",
          "30–45 DTE with clear roll or assignment plan",
          "Collateral shares 100% covered",
        ],
      },
    ];
  }
  if (personaId === "maya-swing") {
    return [
      {
        id: "setup-breakout",
        name: "Daily Base Breakout",
        marketStyle: "US Equities",
        matchTag: "followed-plan",
        checklist: [
          "Multi-week consolidation with tight range",
          "Stop defined below pivot low before entry",
          "Position sized ≤ 1% equity risk",
        ],
      },
      {
        id: "setup-pullback",
        name: "Trend Pullback to 20 EMA",
        marketStyle: "Multi-Asset",
        matchTag: "patience",
        checklist: [
          "Higher-timeframe trend clearly intact",
          "Entered on confirmation candle, not catching knife",
          "Target ≥ 2R to prior swing high",
        ],
      },
      {
        id: "setup-fx",
        name: "FX Support Reclaim",
        marketStyle: "Forex",
        matchTag: "good-process",
        checklist: [
          "No Tier-1 central bank release within 30 mins",
          "Pip distance converted via Position Sizer",
          "Risk capped in account currency",
        ],
      },
    ];
  }
  return [
    {
      id: "setup-orb",
      name: "Opening Range Breakout",
      marketStyle: "Index Futures",
      matchTag: "followed-plan",
      checklist: [
        "Wait for 15-min opening range to establish",
        "Enter on retest with defined tick stop",
        "Respect prop daily loss guardrail",
      ],
    },
    {
      id: "setup-vwap",
      name: "VWAP Trend Pullback",
      marketStyle: "ES / MES / NQ",
      matchTag: "patience",
      checklist: [
        "Price holding above/below session VWAP cleanly",
        "No prior loss within last 10 minutes (cooldown check)",
        "Size matches standard contract unit (no tilt scaling)",
      ],
    },
    {
      id: "setup-cut",
      name: "Clean Stop Defense",
      marketStyle: "Risk Management",
      matchTag: "cut-loss-fast",
      checklist: [
        "Hard stop placed immediately on fill",
        "Never widened stop after entry",
        "Logged debrief before taking next setup",
      ],
    },
  ];
}

export function PlaybookPanel({
  persona,
  setups,
  learnMode,
  onAddSetup,
  onInspectReceipts,
}: {
  persona: ComputedPersonaState;
  setups: PlaybookSetup[];
  learnMode: boolean;
  onAddSetup: (setup: PlaybookSetup) => void;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const currency = persona.meta.account.currency;
  const [name, setName] = useState("");
  const [style, setStyle] = useState("Core Setup");
  const [rule1, setRule1] = useState("");
  const [rule2, setRule2] = useState("");
  const [rule3, setRule3] = useState("");

  const setupMetrics = useMemo(() => {
    return setups.map((setup) => {
      const marker = `[Setup: ${setup.name}]`.toLowerCase();
      const journalTradeIds = new Set(
        persona.journal
          .filter(
            (j) =>
              j.tradeId &&
              (j.body.toLowerCase().includes(marker) ||
                j.tags.includes(setup.matchTag)),
          )
          .map((j) => j.tradeId!),
      );
      const matched = persona.trades.filter((t) => journalTradeIds.has(t.id));
      const stats = computeStats(matched);
      return { setup, matched, stats };
    });
  }, [setups, persona.journal, persona.trades]);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const checklist = [rule1.trim(), rule2.trim(), rule3.trim()].filter(Boolean);
    onAddSetup({
      id: `custom-${Date.now()}`,
      name: name.trim(),
      marketStyle: style.trim() || "Custom",
      matchTag: "followed-plan",
      checklist:
        checklist.length > 0
          ? checklist
          : ["Setup matches my entry trigger", "Stop defined before entry"],
    });
    setName("");
    setRule1("");
    setRule2("");
    setRule3("");
  }

  return (
    <div className="space-y-4">
      <LearnCallout
        show={learnMode}
        title="Why an A+ Playbook speeds up learning"
        body="New traders often take 15 random patterns and never know which one actually works. Define 2–3 clear setups with a 3-point checklist here, tag them during your post-trade debrief, and let the numbers tell you which setups earn your profit."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {setupMetrics.map(({ setup, matched, stats }) => (
          <div
            key={setup.id}
            className="flex flex-col justify-between space-y-3 rounded border border-border bg-card p-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <BookMarked className="h-4 w-4 text-primary" />
                    {setup.name}
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {setup.marketStyle} · tag `{setup.matchTag}`
                  </div>
                </div>
                <span className="rounded bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-muted-foreground tnum">
                  N={stats.count}
                </span>
              </div>

              <ul className="space-y-1.5 text-xs text-muted-foreground">
                {setup.checklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="grid grid-cols-3 gap-2 font-mono text-xs tnum">
                <div>
                  <div className="text-[10px] text-muted-foreground">Win Rate</div>
                  <div className="font-semibold">
                    {stats.winRate !== null
                      ? `${(stats.winRate * 100).toFixed(0)}%`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Expectancy</div>
                  <div
                    className={`font-semibold ${
                      (stats.expectancyDollars ?? 0) >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {stats.expectancyDollars !== null
                      ? fmtCurrency(stats.expectancyDollars, currency, { signed: true })
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Net P&amp;L</div>
                  <div
                    className={`font-semibold ${
                      stats.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(stats.netPnl, currency, { signed: true })}
                  </div>
                </div>
              </div>

              {matched.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    onInspectReceipts({
                      title: `Playbook Setup: ${setup.name}`,
                      subtitle: `${matched.length} trades matched via journal setup / tag`,
                      tradeIds: matched.map((t) => t.id),
                    })
                  }
                  className="w-full cursor-pointer rounded border border-border bg-surface-raised py-1 font-mono text-[11px] text-primary hover:border-primary"
                >
                  Inspect {matched.length} Trades →
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {/* Add Custom Setup Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-3 rounded border border-border bg-card p-4"
      >
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Plus className="h-4 w-4 text-primary" />
          Add Custom Playbook Setup
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Setup name (e.g., First Pullback After Gap)"
            className="rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            placeholder="Market / timeframe (e.g., 5m Futures, Daily ETF)"
            className="rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            value={rule1}
            onChange={(e) => setRule1(e.target.value)}
            placeholder="Checklist #1 (Entry trigger)"
            className="rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={rule2}
            onChange={(e) => setRule2(e.target.value)}
            placeholder="Checklist #2 (Risk / Stop rule)"
            className="rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={rule3}
            onChange={(e) => setRule3(e.target.value)}
            placeholder="Checklist #3 (Invalidation / Exit)"
            className="rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
        </div>
        <button
          type="submit"
          disabled={!name.trim()}
          className="cursor-pointer rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          Save Setup to Playbook
        </button>
      </form>
    </div>
  );
}
