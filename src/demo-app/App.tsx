import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Calculator,
  Compass,
  FileUp,
  FlaskConical,
  LayoutDashboard,
  Lightbulb,
  PieChart,
  RotateCcw,
  Search,
  Shield,
  TableProperties,
} from "lucide-react";
import type { Fill } from "../domain/types.js";
import {
  buildInitialPersonaStates,
  computePersonaState,
  getPersonaBundles,
} from "./data-store.js";
import { fmtCurrency } from "./format-money.js";
import { GuidedTour, TOUR_STEPS } from "./components/GuidedTour.js";
import { MethodologyModal } from "./components/MethodologyModal.js";
import { PositionSizerModal } from "./components/PositionSizerModal.js";
import {
  defaultSessionRiskPlan,
  type SessionRiskPlan,
} from "./components/PreMarketCheckInCard.js";
import { ReceiptsDrawer } from "./components/ReceiptsDrawer.js";
import {
  buildDefaultCommands,
  CommandPalette,
} from "./components/CommandPalette.js";
import { DashboardView } from "./views/DashboardView.js";
import { PortfolioView } from "./views/PortfolioView.js";
import { TradesView } from "./views/TradesView.js";
import { JournalView } from "./views/JournalView.js";
import { HabitReportView } from "./views/HabitReportView.js";
import { ImportView } from "./views/ImportView.js";
import { BacktestView } from "./views/BacktestView.js";
import type {
  ComputedPersonaState,
  NavTab,
  PaletteId,
  RawJournalEntry,
  ReceiptsSelection,
} from "./types.js";

const NAV_ITEMS: readonly {
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "portfolio", label: "Portfolio", icon: PieChart },
  { id: "trades", label: "Trades", icon: TableProperties },
  { id: "journal", label: "Journal", icon: BookOpen },
  { id: "report", label: "Habit Report", icon: BarChart3 },
  { id: "import", label: "Import", icon: FileUp },
  { id: "backtest", label: "Strategy Lab", icon: FlaskConical },
];

const PALETTES: readonly {
  id: PaletteId;
  label: string;
  mode: "dark" | "light";
}[] = [
  { id: "carbon", label: "Carbon", mode: "dark" },
  { id: "tokyo-midnight", label: "Midnight", mode: "dark" },
  { id: "oled", label: "OLED", mode: "dark" },
  { id: "sterile-business", label: "Light", mode: "light" },
];

export function App() {
  const rawBundles = useMemo(() => getPersonaBundles(), []);
  const [personas, setPersonas] = useState<Record<string, ComputedPersonaState>>(() =>
    buildInitialPersonaStates(),
  );
  const [extraFillsByPersona, setExtraFillsByPersona] = useState<
    Record<string, Fill[]>
  >({});
  const [extraJournalByPersona, setExtraJournalByPersona] = useState<
    Record<string, RawJournalEntry[]>
  >({});

  const [activePersonaId, setActivePersonaId] = useState<string>(
    rawBundles[0]?.meta.id ?? "alex-futures",
  );
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [palette, setPalette] = useState<PaletteId>("carbon");
  const [receipts, setReceipts] = useState<ReceiptsSelection | null>(null);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [methodOpen, setMethodOpen] = useState<boolean>(false);
  const [sizerOpen, setSizerOpen] = useState<boolean>(false);
  const [learnMode, setLearnMode] = useState<boolean>(true);
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);
  const [sessionPlans, setSessionPlans] = useState<
    Record<string, SessionRiskPlan>
  >(() => {
    const map: Record<string, SessionRiskPlan> = {};
    for (const b of rawBundles) {
      map[b.meta.id] = defaultSessionRiskPlan(
        b.meta.account.kind,
        b.meta.account.startingBalance,
      );
    }
    return map;
  });

  const activePersona = personas[activePersonaId] ?? Object.values(personas)[0]!;
  const activeSessionPlan =
    sessionPlans[activePersona.meta.id] ??
    defaultSessionRiskPlan(
      activePersona.meta.account.kind,
      activePersona.meta.account.startingBalance,
    );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const pInfo = PALETTES.find((p) => p.id === palette) ?? PALETTES[0]!;
    html.setAttribute("data-palette", pInfo.id);
    html.setAttribute("data-mode", pInfo.mode);
  }, [palette]);

  const hasSessionEdits =
    Object.values(extraFillsByPersona).some((arr) => arr.length > 0) ||
    Object.values(extraJournalByPersona).some((arr) => arr.length > 0);

  const handleResetSession = useCallback(() => {
    setExtraFillsByPersona({});
    setExtraJournalByPersona({});
    setPersonas(buildInitialPersonaStates());
    setReceipts(null);
  }, []);

  const handleCommitFills = useCallback(
    (newFills: Fill[]): number => {
      if (newFills.length === 0) return 0;
      const raw = rawBundles.find((b) => b.meta.id === activePersonaId);
      if (!raw) return 0;
      const nextFills = [
        ...(extraFillsByPersona[activePersonaId] ?? []),
        ...newFills,
      ];
      const existingJournal = extraJournalByPersona[activePersonaId] ?? [];
      setExtraFillsByPersona((prev) => ({ ...prev, [activePersonaId]: nextFills }));
      setPersonas((prev) => ({
        ...prev,
        [activePersonaId]: computePersonaState(
          raw,
          nextFills,
          existingJournal,
          (prev[activePersonaId]?.importedBatchCount ?? 0) + 1,
        ),
      }));
      return newFills.length;
    },
    [activePersonaId, extraFillsByPersona, extraJournalByPersona, rawBundles],
  );

  const handleAddJournalNote = useCallback(
    (entry: RawJournalEntry) => {
      const raw = rawBundles.find((b) => b.meta.id === activePersonaId);
      if (!raw) return;
      const existingFills = extraFillsByPersona[activePersonaId] ?? [];
      const nextJournal = [
        ...(extraJournalByPersona[activePersonaId] ?? []),
        entry,
      ];
      setExtraJournalByPersona((prev) => ({
        ...prev,
        [activePersonaId]: nextJournal,
      }));
      setPersonas((prev) => ({
        ...prev,
        [activePersonaId]: computePersonaState(
          raw,
          existingFills,
          nextJournal,
          prev[activePersonaId]?.importedBatchCount ?? 0,
        ),
      }));
    },
    [activePersonaId, extraFillsByPersona, extraJournalByPersona, rawBundles],
  );

  const openStep = useCallback(
    (idx: number) => {
      const step = TOUR_STEPS[idx];
      if (!step) return;
      setTourStep(idx);
      const targetPersonaId = step.personaId ?? activePersonaId;
      if (step.personaId) {
        setActivePersonaId(step.personaId);
      }
      setActiveTab(step.tab);
      if (step.openReceipt) {
        const targetPersona = personas[targetPersonaId] ?? activePersona;
        const topMistake = targetPersona.behavioral.mistakes[0];
        if (topMistake) {
          const ids = targetPersona.trades
            .filter((t) =>
              (targetPersona.tradeTags.get(t.id) ?? []).includes(topMistake.tag),
            )
            .map((t) => t.id);
          setReceipts({
            title: `Mistake Tag: ${topMistake.tag}`,
            subtitle: `${topMistake.occurrences} source trades behind this finding`,
            tradeIds: ids,
          });
        }
      } else {
        setReceipts(null);
      }
    },
    [activePersona, activePersonaId, personas],
  );

  const activeEquity =
    activePersona.meta.account.startingBalance + activePersona.stats.netPnl;

  const unjournaledCount = useMemo(() => {
    const jIds = new Set(
      activePersona.journal
        .map((j) => j.tradeId)
        .filter((id): id is string => Boolean(id)),
    );
    return activePersona.trades.filter((t) => !jIds.has(t.id)).length;
  }, [activePersona.journal, activePersona.trades]);

  const commandItems = useMemo(
    () =>
      buildDefaultCommands({
        navigate: setActiveTab,
        selectPersona: (id) => {
          setActivePersonaId(id);
          setReceipts(null);
        },
        personas: rawBundles.map((b) => ({
          id: b.meta.id,
          name: b.meta.name,
          accountName: b.meta.account.name,
        })),
        openSizer: () => setSizerOpen(true),
        openMethodology: () => setMethodOpen(true),
        startTour: () => openStep(0),
        toggleLearn: () => setLearnMode((v) => !v),
        setPalette,
      }),
    [openStep, rawBundles],
  );

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Persistent Compliance Banner */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-raised px-4 py-2 text-xs">
        <div className="flex items-center gap-2 font-mono">
          <span className="h-2 w-2 rounded-full bg-up" aria-hidden="true" />
          <span className="font-medium text-foreground">
            Live demo · sample data · not investment advice · changes aren&apos;t saved
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            title="Quick jump (Ctrl+K)"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2 py-1 font-mono text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
          >
            <Search className="h-3 w-3" />
            <span>Jump</span>
            <kbd className="rounded bg-surface-raised px-1 text-[10px]">Ctrl+K</kbd>
          </button>
          <button
            type="button"
            onClick={() => setLearnMode((v) => !v)}
            aria-pressed={learnMode}
            title="Toggle plain-English learning callouts"
            className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
              learnMode
                ? "border-primary/60 bg-primary/15 text-primary"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            Learn {learnMode ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => setSizerOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-foreground hover:border-primary"
          >
            <Calculator className="h-3.5 w-3.5 text-primary" />
            Position Sizer
          </button>
          <button
            type="button"
            onClick={() => openStep(0)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-primary/60 bg-primary/15 px-2.5 py-1 font-mono text-[11px] font-medium text-primary hover:bg-primary/25"
          >
            <Compass className="h-3.5 w-3.5" />
            Product Tour
          </button>
          <button
            type="button"
            onClick={() => setMethodOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            Methodology
          </button>
          {hasSessionEdits ? (
            <button
              type="button"
              onClick={handleResetSession}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-2 py-1 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Session
            </button>
          ) : null}
          <label htmlFor="palette-select" className="sr-only">
            Color theme palette
          </label>
          <select
            id="palette-select"
            name="palette-select"
            value={palette}
            onChange={(e) => setPalette(e.target.value as PaletteId)}
            className="rounded border border-border bg-card px-2 py-1 font-mono text-[11px] text-foreground"
          >
            {PALETTES.map((p) => (
              <option key={p.id} value={p.id}>
                Theme: {p.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col md:flex-row">
        {/* Left Sidebar Shell */}
        <aside className="w-full shrink-0 border-b border-border bg-card p-4 md:w-64 md:border-b-0 md:border-r">
          <div className="mb-5 flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            <div>
              <div className="text-base font-semibold leading-none tracking-tight">
                DeltaBench
              </div>
              <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Trading &amp; Portfolio Terminal
              </div>
            </div>
          </div>

          {/* Account Workspace Switcher */}
          <div className="mb-5 space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Account Workspace
            </div>
            <div className="space-y-1.5">
              {rawBundles.map((b) => {
                const selected = b.meta.id === activePersonaId;
                return (
                  <button
                    key={b.meta.id}
                    type="button"
                    onClick={() => {
                      setActivePersonaId(b.meta.id);
                      setReceipts(null);
                    }}
                    className={`w-full cursor-pointer rounded border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? "border-primary bg-primary/10"
                        : "border-border bg-surface-raised hover:border-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-foreground">
                        {b.meta.account.name}
                      </span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {b.meta.account.currency}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {b.meta.name} · {b.meta.role}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Navigation */}
          <nav aria-label="Primary navigation" className="space-y-1">
            <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Workspace
            </div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm transition-colors ${
                    active
                      ? "bg-primary/15 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "journal" && unjournaledCount > 0 ? (
                    <span
                      title={`${unjournaledCount} unjournaled trades waiting for debrief`}
                      className="rounded-full bg-warning/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning tnum"
                    >
                      {unjournaledCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Active Account Summary & Local Privacy Status */}
          <div className="mt-6 space-y-2.5 rounded border border-border bg-surface-raised p-3">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase text-muted-foreground">
              <span>Account Equity</span>
              <span className="text-up">LIVE</span>
            </div>
            <div className="font-mono text-base font-semibold tnum">
              {fmtCurrency(activeEquity, activePersona.meta.account.currency)}
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
              <Shield className="h-3 w-3 shrink-0 text-primary" />
              <span>Local browser compute · Zero upload</span>
            </div>
            <button
              type="button"
              onClick={() => setSizerOpen(true)}
              className="w-full cursor-pointer rounded border border-border bg-card px-2 py-1.5 text-center font-mono text-[11px] text-foreground hover:border-primary"
            >
              Open Position Sizer
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 p-4 md:p-6">
          {activeTab === "dashboard" ? (
            <DashboardView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              sessionPlan={activeSessionPlan}
              onSessionPlanChange={(next) =>
                setSessionPlans((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: next,
                }))
              }
              onOpenSizer={() => setSizerOpen(true)}
              onNavigate={setActiveTab}
              onInspectReceipts={setReceipts}
            />
          ) : activeTab === "portfolio" ? (
            <PortfolioView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
            />
          ) : activeTab === "trades" ? (
            <TradesView
              persona={activePersona}
              onInspectReceipts={setReceipts}
            />
          ) : activeTab === "journal" ? (
            <JournalView
              key={activePersona.meta.id}
              persona={activePersona}
              learnMode={learnMode}
              onAddNote={handleAddJournalNote}
              onInspectReceipts={setReceipts}
              onNavigate={setActiveTab}
            />
          ) : activeTab === "report" ? (
            <HabitReportView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              onInspectReceipts={setReceipts}
            />
          ) : activeTab === "import" ? (
            <ImportView
              persona={activePersona}
              learnMode={learnMode}
              onCommitFills={handleCommitFills}
              onNavigate={setActiveTab}
            />
          ) : (
            <BacktestView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
            />
          )}
        </main>
      </div>

      <ReceiptsDrawer
        selection={receipts}
        persona={activePersona}
        onClose={() => setReceipts(null)}
      />

      <MethodologyModal
        open={methodOpen}
        onClose={() => setMethodOpen(false)}
      />

      <PositionSizerModal
        key={activePersona.meta.id}
        open={sizerOpen}
        persona={activePersona}
        sessionPlan={activeSessionPlan}
        onClose={() => setSizerOpen(false)}
      />

      <GuidedTour
        stepIndex={tourStep}
        onStepChange={openStep}
        onClose={() => setTourStep(null)}
      />

      <CommandPalette
        open={cmdOpen}
        items={commandItems}
        onClose={() => setCmdOpen(false)}
      />
    </div>
  );
}
