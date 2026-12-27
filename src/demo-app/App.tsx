import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Calculator,
  ChevronDown,
  CirclePlay,
  Compass,
  FileText,
  FileUp,
  FlaskConical,
  LayoutDashboard,
  Lightbulb,
  PieChart,
  RotateCcw,
  Scale,
  Search,
  Settings2,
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
import {
  defaultSetupsForPersona,
  type PlaybookSetup,
} from "./components/PlaybookPanel.js";
import { INITIAL_ALT_ASSETS } from "./components/AlternativesNetWorthCard.js";
import { ReceiptsDrawer } from "./components/ReceiptsDrawer.js";
import { FirstRunPath } from "./components/FirstRunPath.js";
import {
  buildDefaultCommands,
  CommandPalette,
} from "./components/CommandPalette.js";
import { DashboardView } from "./views/DashboardView.js";
import { PortfolioView } from "./views/PortfolioView.js";
import { TradesView } from "./views/TradesView.js";
import { TradeReviewView } from "./views/TradeReviewView.js";
import {
  initialTradesTableState,
  type TradesTableState,
} from "./trades/table-state.js";
import type { TradeGrades } from "./strategies/checklist.js";
import type { SessionScreenshot } from "./trade-review/screenshots.js";
import { JournalView } from "./views/JournalView.js";
import { HabitReportView } from "./views/HabitReportView.js";
import { ImportView } from "./views/ImportView.js";
import { BacktestView } from "./views/BacktestView.js";
import type { AlternativeAssetItem, WatchlistGroup } from "./investor-tools.js";
import type {
  BacktestBaselineSnapshot,
  ComputedPersonaState,
  JournalDraft,
  NavTab,
  PaletteId,
  PortfolioSubTab,
  RawJournalEntry,
  ReceiptsSelection,
  SessionToolDrafts,
} from "./types.js";

const NAV_GROUPS: readonly {
  id: string;
  title: string;
  items: readonly {
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
  }[];
}[] = [
  {
    id: "daily",
    title: "Daily loop",
    items: [
      { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
      { id: "import", label: "Import", icon: FileUp },
      { id: "journal", label: "Journal", icon: BookOpen },
      { id: "report", label: "Habit Report", icon: BarChart3 },
      { id: "trades", label: "Trades", icon: TableProperties },
    ],
  },
  {
    id: "investing",
    title: "Investing",
    items: [{ id: "portfolio", label: "Portfolio", icon: PieChart }],
  },
  {
    id: "research",
    title: "Research",
    items: [{ id: "backtest", label: "Strategy Lab", icon: FlaskConical }],
  },
];

const VALID_TABS = new Set<NavTab>([
  "dashboard",
  "portfolio",
  "trades",
  "journal",
  "report",
  "import",
  "backtest",
]);

const VALID_SUBS = new Set<PortfolioSubTab>([
  "overview",
  "rebalance",
  "watchlist",
  "tax",
  "alternatives",
]);

const PALETTES: readonly {
  id: PaletteId;
  label: string;
  mode: "dark" | "light";
}[] = [
  { id: "carbon", label: "Carbon (Dark)", mode: "dark" },
  { id: "tokyo-midnight", label: "Tokyo Midnight", mode: "dark" },
  { id: "oled", label: "OLED True Black", mode: "dark" },
  { id: "sterile-business", label: "Light", mode: "light" },
];

const DEFAULT_TRADES_TABLE_STATE: TradesTableState = initialTradesTableState();
const NO_GRADES: TradeGrades = {};
const NO_SCREENSHOTS: SessionScreenshot[] = [];

export interface CustomWatchSpec {
  symbol: string;
  name: string;
  group: WatchlistGroup;
}

function readUrlNav(
  validPersonaIds: string[],
  fallbackPersona: string,
): {
  personaId: string;
  tab: NavTab;
  portfolioSub: PortfolioSubTab;
  tradeId: string | null;
} {
  const params = new URLSearchParams(window.location.search);
  const acct = params.get("acct");
  const tab = params.get("tab") as NavTab | null;
  const sub = params.get("sub") as PortfolioSubTab | null;
  const trade = params.get("trade");
  const validTab = tab && VALID_TABS.has(tab) ? tab : "dashboard";
  return {
    personaId: acct && validPersonaIds.includes(acct) ? acct : fallbackPersona,
    tab: validTab,
    portfolioSub: sub && VALID_SUBS.has(sub) ? sub : "overview",
    tradeId: validTab === "trades" && trade ? trade : null,
  };
}

export function App() {
  const rawBundles = useMemo(() => getPersonaBundles(), []);
  const validPersonaIds = useMemo(
    () => rawBundles.map((b) => b.meta.id),
    [rawBundles],
  );
  const initialNav = useMemo(
    () => readUrlNav(validPersonaIds, rawBundles[0]?.meta.id ?? "alex-futures"),
    [validPersonaIds, rawBundles],
  );

  const [personas, setPersonas] = useState<Record<string, ComputedPersonaState>>(() =>
    buildInitialPersonaStates(),
  );
  const [extraFillsByPersona, setExtraFillsByPersona] = useState<
    Record<string, Fill[]>
  >({});
  const [extraJournalByPersona, setExtraJournalByPersona] = useState<
    Record<string, RawJournalEntry[]>
  >({});

  // Lifted session-scoped UX state (UX-05: survives tab switching; cleared on Reset Session)
  const [journalDrafts, setJournalDrafts] = useState<Record<string, JournalDraft>>(
    {},
  );
  const [playbookByPersona, setPlaybookByPersona] = useState<
    Record<string, PlaybookSetup[]>
  >(() => {
    const map: Record<string, PlaybookSetup[]> = {};
    for (const b of rawBundles) map[b.meta.id] = defaultSetupsForPersona(b.meta.id);
    return map;
  });
  const [customWatchlist, setCustomWatchlist] = useState<CustomWatchSpec[]>([]);
  const [altsByPersona, setAltsByPersona] = useState<
    Record<string, AlternativeAssetItem[]>
  >(() => {
    const map: Record<string, AlternativeAssetItem[]> = {};
    for (const b of rawBundles) map[b.meta.id] = INITIAL_ALT_ASSETS;
    return map;
  });
  const [backtestBaselines, setBacktestBaselines] = useState<
    Record<string, BacktestBaselineSnapshot | null>
  >({});
  const [toolDraftsByPersona, setToolDraftsByPersona] = useState<
    Record<string, SessionToolDrafts>
  >({});
  const [playbookEdited, setPlaybookEdited] = useState(false);
  const [altsEdited, setAltsEdited] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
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

  const [activePersonaId, setActivePersonaId] = useState<string>(
    initialNav.personaId,
  );
  const [activeTab, setActiveTab] = useState<NavTab>(initialNav.tab);
  const [portfolioSubTab, setPortfolioSubTab] = useState<PortfolioSubTab>(
    initialNav.portfolioSub,
  );
  const [reviewTradeId, setReviewTradeId] = useState<string | null>(
    initialNav.tradeId,
  );
  const [tradesTableByPersona, setTradesTableByPersona] = useState<
    Record<string, TradesTableState>
  >({});
  const [gradesByTrade, setGradesByTrade] = useState<Record<string, TradeGrades>>({});
  const [screenshotsByTrade, setScreenshotsByTrade] = useState<
    Record<string, SessionScreenshot[]>
  >({});
  const [palette, setPalette] = useState<PaletteId>("carbon");
  const [receipts, setReceipts] = useState<ReceiptsSelection | null>(null);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [methodOpen, setMethodOpen] = useState<boolean>(false);
  const [sizerOpen, setSizerOpen] = useState<boolean>(false);
  const [learnMode, setLearnMode] = useState<boolean>(true);
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<"bar" | "menu" | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [firstRunDismissed, setFirstRunDismissed] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const activePersona = personas[activePersonaId] ?? Object.values(personas)[0]!;
  const activeSetups =
    playbookByPersona[activePersona.meta.id] ??
    defaultSetupsForPersona(activePersona.meta.id);
  const reviewKey = `${activePersona.meta.id}:${reviewTradeId ?? ""}`;
  const activeSessionPlan =
    sessionPlans[activePersona.meta.id] ??
    defaultSessionRiskPlan(
      activePersona.meta.account.kind,
      activePersona.meta.account.startingBalance,
    );

  // Sync navigation state to URL so Back/Forward works cleanly (UX-05)
  const syncUrl = useCallback(
    (
      acct: string,
      tab: NavTab,
      sub: PortfolioSubTab,
      push = true,
      tradeId: string | null = null,
    ) => {
      const params = new URLSearchParams();
      params.set("acct", acct);
      params.set("tab", tab);
      if (tab === "portfolio") params.set("sub", sub);
      if (tab === "trades" && tradeId) params.set("trade", tradeId);
      const nextUrl = `${window.location.pathname}?${params.toString()}`;
      if (push) window.history.pushState(null, "", nextUrl);
      else window.history.replaceState(null, "", nextUrl);
    },
    [],
  );

  useEffect(() => {
    function onPopState() {
      const parsed = readUrlNav(
        validPersonaIds,
        rawBundles[0]?.meta.id ?? "alex-futures",
      );
      setActivePersonaId(parsed.personaId);
      setActiveTab(parsed.tab);
      setPortfolioSubTab(parsed.portfolioSub);
      setReviewTradeId(parsed.tradeId);
      setReceipts(null);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [rawBundles, validPersonaIds]);

  const navigate = useCallback(
    (tab: NavTab, sub?: PortfolioSubTab) => {
      const nextSub = sub ?? (tab === "portfolio" ? portfolioSubTab : "overview");
      setActiveTab(tab);
      if (sub) setPortfolioSubTab(sub);
      setReviewTradeId(null);
      setMobileNavOpen(false);
      syncUrl(activePersonaId, tab, nextSub, true);
    },
    [activePersonaId, portfolioSubTab, syncUrl],
  );

  const selectPersona = useCallback(
    (id: string) => {
      setActivePersonaId(id);
      setReviewTradeId(null);
      setReceipts(null);
      setMobileNavOpen(false);
      syncUrl(id, activeTab, portfolioSubTab, true);
    },
    [activeTab, portfolioSubTab, syncUrl],
  );

  const openTrade = useCallback(
    (tradeId: string) => {
      setActiveTab("trades");
      setReviewTradeId(tradeId);
      setReceipts(null);
      syncUrl(activePersonaId, "trades", portfolioSubTab, true, tradeId);
      window.scrollTo(0, 0);
    },
    [activePersonaId, portfolioSubTab, syncUrl],
  );

  useEffect(() => {
    const html = document.documentElement;
    const pInfo = PALETTES.find((p) => p.id === palette) ?? PALETTES[0]!;
    html.setAttribute("data-palette", pInfo.id);
    html.setAttribute("data-mode", pInfo.mode);
  }, [palette]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setMenuOpen(null);
      }
    }
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onDocClick);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onDocClick);
    };
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setMobileNavOpen(false);
      menuButtonRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  const hasSessionEdits =
    Object.values(extraFillsByPersona).some((arr) => arr.length > 0) ||
    Object.values(extraJournalByPersona).some((arr) => arr.length > 0) ||
    Object.keys(journalDrafts).length > 0 ||
    customWatchlist.length > 0 ||
    Object.values(sessionPlans).some((p) => p.checkedIn) ||
    Object.values(backtestBaselines).some(Boolean) ||
    Object.keys(toolDraftsByPersona).length > 0 ||
    Object.values(gradesByTrade).some((g) => Object.keys(g).length > 0) ||
    Object.values(screenshotsByTrade).some((s) => s.length > 0) ||
    playbookEdited ||
    altsEdited;

  const patchToolDraft = useCallback(
    (personaId: string, patch: Partial<SessionToolDrafts>) => {
      setToolDraftsByPersona((prev) => ({
        ...prev,
        [personaId]: { ...(prev[personaId] ?? {}), ...patch },
      }));
    },
    [],
  );

  const handleResetSession = useCallback(() => {
    setExtraFillsByPersona({});
    setExtraJournalByPersona({});
    setJournalDrafts({});
    setCustomWatchlist([]);
    setBacktestBaselines({});
    setToolDraftsByPersona({});
    setTradesTableByPersona({});
    setGradesByTrade({});
    for (const shots of Object.values(screenshotsByTrade)) {
      for (const s of shots) URL.revokeObjectURL(s.url);
    }
    setScreenshotsByTrade({});
    setPlaybookEdited(false);
    setAltsEdited(false);
    setConfirmReset(false);
    const resetPlans: Record<string, SessionRiskPlan> = {};
    const resetPlaybooks: Record<string, PlaybookSetup[]> = {};
    const resetAlts: Record<string, AlternativeAssetItem[]> = {};
    for (const b of rawBundles) {
      resetPlans[b.meta.id] = defaultSessionRiskPlan(
        b.meta.account.kind,
        b.meta.account.startingBalance,
      );
      resetPlaybooks[b.meta.id] = defaultSetupsForPersona(b.meta.id);
      resetAlts[b.meta.id] = INITIAL_ALT_ASSETS;
    }
    setSessionPlans(resetPlans);
    setPlaybookByPersona(resetPlaybooks);
    setAltsByPersona(resetAlts);
    setPersonas(buildInitialPersonaStates());
    setReceipts(null);
    setMenuOpen(null);
    setFirstRunDismissed(false);
  }, [rawBundles, screenshotsByTrade]);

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
      navigate(step.tab);
      if (step.openReceipt) {
        const topMistake = activePersona.behavioral.mistakes[0];
        if (topMistake) {
          const ids = activePersona.trades
            .filter((t) =>
              (activePersona.tradeTags.get(t.id) ?? []).includes(topMistake.tag),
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
    [activePersona, navigate],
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
        navigate,
        selectPersona,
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
    [navigate, openStep, rawBundles, selectPersona],
  );

  const renderSidebar = (mobile: boolean) => {
    const switcherId = mobile ? "account-switcher-mobile" : "account-switcher";
    return (
      <>
        <div className="mb-4 flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" aria-hidden="true" />
          <div>
            <div className="text-base font-semibold leading-none tracking-tight">
              DeltaBench
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Trading &amp; Portfolio
            </div>
          </div>
        </div>

        {/* Compact Account Switcher (replaces 3 tall stacked cards — UX-02) */}
        <div className="mb-5 space-y-1.5 rounded border border-border bg-surface-raised p-2.5">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            <label htmlFor={switcherId}>Account</label>
            <span className="rounded bg-card px-1.5 py-0.5 text-[9px] text-primary">
              SAMPLE · {activePersona.meta.account.currency}
            </span>
          </div>
          <select
            id={switcherId}
            value={activePersonaId}
            onChange={(e) => selectPersona(e.target.value)}
            className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs font-semibold text-foreground"
          >
            {rawBundles.map((b) => (
              <option key={b.meta.id} value={b.meta.id}>
                {b.meta.account.name} ({b.meta.name.split(" ")[0]})
              </option>
            ))}
          </select>
          <div className="flex items-baseline justify-between pt-0.5">
            <span className="text-[11px] text-muted-foreground">
              {activePersona.meta.role}
            </span>
            <span className="font-mono text-xs font-semibold tnum">
              {fmtCurrency(activeEquity, activePersona.meta.account.currency)}
            </span>
          </div>
        </div>

        {/* Task-Grouped Navigation (UX-02 & UX-14 aria-current) */}
        <nav aria-label={mobile ? "Main (menu)" : "Main"} className="space-y-4">
        {NAV_GROUPS.map((group) => {
          const titleId = `nav-group-${mobile ? "menu-" : ""}${group.id}`;
          return (
          <div
            key={group.id}
            role="group"
            aria-labelledby={titleId}
            className="space-y-1"
          >
            <div
              id={titleId}
              className="px-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
            >
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => navigate(item.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm transition-colors ${
                    mobile ? "min-h-11" : ""
                  } ${
                    active
                      ? "bg-primary/15 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "journal" && unjournaledCount > 0 ? (
                    <span
                      title={`${unjournaledCount} unjournaled trades waiting for review`}
                      className="rounded-full bg-warning/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning tnum"
                    >
                      {unjournaledCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          );
        })}
      </nav>

      {/* Subtle Local Privacy Note */}
      <div className="mt-6 flex items-center gap-1.5 border-t border-border pt-3 font-mono text-[10px] text-muted-foreground">
        <Shield className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>Local browser compute · Zero upload</span>
      </div>
    </>
    );
  };

  const activeLabel =
    NAV_GROUPS.flatMap((group) => group.items).find((item) => item.id === activeTab)
      ?.label ?? "";

  const renderActions = (where: "bar" | "menu") => {
    const inMenu = where === "menu";
    const open = menuOpen === where;
    const popupId = `display-help-${where}`;
    const actionSize = inMenu ? "min-h-11 px-3 py-2" : "px-2.5 py-1";
    const itemClass = `flex w-full cursor-pointer items-center gap-2 rounded px-2 text-left text-xs hover:bg-accent ${
      inMenu ? "min-h-11 py-2" : "py-1.5"
    }`;
    const closeMenus = () => {
      setMenuOpen(null);
      setMobileNavOpen(false);
    };
    return (
      <div
        className={
          inMenu ? "flex flex-wrap items-start gap-2" : "flex items-center gap-2"
        }
      >
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            setCmdOpen(true);
          }}
          title="Quick jump (Ctrl+K)"
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card font-mono text-[11px] text-muted-foreground hover:border-primary hover:text-foreground ${actionSize}`}
        >
          <Search className="h-3 w-3" aria-hidden="true" />
          <span>Jump</span>
          {inMenu ? null : (
            <kbd className="rounded bg-surface-raised px-1 text-[10px]">Ctrl+K</kbd>
          )}
        </button>

        <button
          type="button"
          aria-label="Position Sizer"
          onClick={() => {
            setMobileNavOpen(false);
            setSizerOpen(true);
          }}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card font-mono text-[11px] text-foreground hover:border-primary ${actionSize}`}
        >
          <Calculator className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Position Sizer</span>
        </button>

        <div ref={open ? menuRef : undefined} className={inMenu ? "w-full" : "relative"}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? popupId : undefined}
            onClick={() => setMenuOpen(open ? null : where)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card font-mono text-[11px] text-foreground hover:border-primary ${actionSize}`}
          >
            <Settings2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Display &amp; Help</span>
            <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
          </button>

          {open ? (
            <div
              id={popupId}
              role="group"
              aria-label="Display and help"
              className={
                inMenu
                  ? "mt-2 w-full space-y-2 rounded border border-border bg-popover p-2.5"
                  : "absolute right-0 mt-1.5 w-60 space-y-2 rounded border border-border bg-popover p-2.5 shadow-2xl"
              }
            >
              <button
                type="button"
                aria-pressed={learnMode}
                onClick={() => setLearnMode((v) => !v)}
                className={`${itemClass} justify-between`}
              >
                <span className="flex items-center gap-2">
                  <Lightbulb className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Learn hints
                </span>
                <span className="font-mono text-[10px] text-primary">
                  {learnMode ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  closeMenus();
                  openStep(0);
                }}
                className={itemClass}
              >
                <Compass className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                4-Step Workflow Tour
              </button>

              <button
                type="button"
                onClick={() => {
                  closeMenus();
                  setMethodOpen(true);
                }}
                className={itemClass}
              >
                <BookOpenCheck className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                Calculation Methodology
              </button>

              <a
                href="/walkthrough.mp4"
                target="_blank"
                rel="noopener noreferrer"
                onClick={closeMenus}
                className={itemClass}
              >
                <CirclePlay className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                90-Second Walkthrough Video
              </a>

              <a
                href="https://github.com/zdhoward/deltabench-demo/blob/main/docs/ENGINEERING.md"
                target="_blank"
                rel="noopener noreferrer"
                onClick={closeMenus}
                className={itemClass}
              >
                <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                How It&apos;s Built (Write-Up)
              </a>

              <a
                href="/compare"
                target="_blank"
                rel="noopener noreferrer"
                onClick={closeMenus}
                className={itemClass}
              >
                <Scale className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                Compare With Other Journals
              </a>

              <div className="border-t border-border pt-2">
                <label
                  htmlFor="palette-select"
                  className="mb-1 block px-2 font-mono text-[10px] uppercase text-muted-foreground"
                >
                  Theme Palette
                </label>
                <select
                  id="palette-select"
                  value={palette}
                  onChange={(e) => setPalette(e.target.value as PaletteId)}
                  className={`w-full rounded border border-input bg-background px-2 font-mono text-xs text-foreground ${
                    inMenu ? "min-h-11 py-2" : "py-1"
                  }`}
                >
                  {PALETTES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {hasSessionEdits ? (
                <div className="border-t border-border pt-2">
                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className={`${itemClass} text-warning hover:bg-warning/10`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Reset All Session Edits
                    </button>
                  ) : (
                    <div className="space-y-1.5 rounded border border-warning/40 bg-warning/10 p-2">
                      <div className="text-[11px] text-warning">
                        Clear imports, journal drafts, tool edits, watchlist, and alternatives?
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={handleResetSession}
                          className="flex-1 cursor-pointer rounded bg-warning px-2 py-1 font-mono text-[11px] font-semibold text-background hover:opacity-90"
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="cursor-pointer rounded border border-border bg-card px-2 py-1 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-surface-raised px-3 py-2 text-xs md:px-4">
        <span className="min-w-0 truncate text-sm font-medium md:hidden">
          DeltaBench
          {activeLabel ? (
            <span className="text-muted-foreground"> · {activeLabel}</span>
          ) : null}
        </span>
        <button
          ref={menuButtonRef}
          type="button"
          aria-expanded={mobileNavOpen}
          aria-controls="app-menu"
          onClick={() => setMobileNavOpen((v) => !v)}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-primary md:hidden"
        >
          Menu
        </button>

        <div className="hidden min-w-0 items-center gap-2 md:flex">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-primary"
            aria-hidden="true"
          />
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            Live demo · sample data · not investment advice · changes aren&apos;t saved
          </span>
        </div>

        <div className="hidden shrink-0 md:block">{renderActions("bar")}</div>
      </header>

      <p className="border-b border-border bg-surface-raised px-3 py-1 font-mono text-[11px] text-muted-foreground md:hidden">
        Live demo · sample data · not investment advice · changes aren&apos;t saved
      </p>

      <div
        id="app-menu"
        hidden={!mobileNavOpen}
        className="border-b border-border bg-card p-4 md:hidden"
      >
        {mobileNavOpen ? (
          <>
            {renderSidebar(true)}
            <div className="mt-4 border-t border-border pt-4">
              {renderActions("menu")}
            </div>
          </>
        ) : null}
      </div>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        {/* Desktop Left Sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-border bg-card p-4 md:block">
          {renderSidebar(false)}
        </aside>

        {/* Main Content */}
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="min-w-0 flex-1 p-4 outline-none md:p-6"
        >
          {activeTab === "dashboard" && !firstRunDismissed ? (
            <FirstRunPath
              onNavigate={navigate}
              onDismiss={() => setFirstRunDismissed(true)}
            />
          ) : null}
          {activeTab === "dashboard" ? (
            <DashboardView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              unjournaledCount={unjournaledCount}
              sessionPlan={activeSessionPlan}
              onSessionPlanChange={(next) =>
                setSessionPlans((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: next,
                }))
              }
              onOpenSizer={() => setSizerOpen(true)}
              onNavigate={navigate}
              onInspectReceipts={setReceipts}
            />
          ) : activeTab === "portfolio" ? (
            <PortfolioView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              activeTab={portfolioSubTab}
              onTabChange={(sub) => navigate("portfolio", sub)}
              customWatchlist={customWatchlist}
              onCustomWatchlistChange={setCustomWatchlist}
              altAssets={altsByPersona[activePersona.meta.id] ?? INITIAL_ALT_ASSETS}
              onAltAssetsChange={(next) => {
                setAltsEdited(true);
                setAltsByPersona((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: next,
                }));
              }}
              toolDrafts={toolDraftsByPersona[activePersona.meta.id]}
              onToolDraftsChange={(patch) =>
                patchToolDraft(activePersona.meta.id, patch)
              }
            />
          ) : activeTab === "trades" && reviewTradeId !== null ? (
            <TradeReviewView
              palette={palette}
              key={`${activePersona.meta.id}:${reviewTradeId}`}
              persona={activePersona}
              tradeId={reviewTradeId}
              onBack={() => navigate("trades")}
              onOpenTrade={openTrade}
              setups={activeSetups}
              grades={gradesByTrade[reviewKey] ?? NO_GRADES}
              onGrade={(itemKey, met) =>
                setGradesByTrade((prev) => {
                  const next = { ...(prev[reviewKey] ?? {}) };
                  if (met === null) delete next[itemKey];
                  else next[itemKey] = met;
                  return { ...prev, [reviewKey]: next };
                })
              }
              screenshots={screenshotsByTrade[reviewKey] ?? NO_SCREENSHOTS}
              onScreenshotsChange={(next) =>
                setScreenshotsByTrade((prev) => ({ ...prev, [reviewKey]: next }))
              }
            />
          ) : activeTab === "trades" ? (
            <TradesView
              persona={activePersona}
              onInspectReceipts={setReceipts}
              onOpenTrade={openTrade}
              tableState={
                tradesTableByPersona[activePersona.meta.id] ??
                DEFAULT_TRADES_TABLE_STATE
              }
              onTableStateChange={(next) =>
                setTradesTableByPersona((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: next,
                }))
              }
            />
          ) : activeTab === "journal" ? (
            <JournalView
              key={activePersona.meta.id}
              persona={activePersona}
              learnMode={learnMode}
              draftsByKey={journalDrafts}
              onDraftChange={(key, draft) =>
                setJournalDrafts((prev) => ({ ...prev, [key]: draft }))
              }
              onClearDraft={(key) =>
                setJournalDrafts((prev) => {
                  const next = { ...prev };
                  delete next[key];
                  return next;
                })
              }
              setups={
                playbookByPersona[activePersona.meta.id] ??
                defaultSetupsForPersona(activePersona.meta.id)
              }
              onAddSetup={(setup) => {
                setPlaybookEdited(true);
                setPlaybookByPersona((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: [
                    ...(prev[activePersona.meta.id] ??
                      defaultSetupsForPersona(activePersona.meta.id)),
                    setup,
                  ],
                }));
              }}
              onAddNote={handleAddJournalNote}
              onInspectReceipts={setReceipts}
              onNavigate={navigate}
            />
          ) : activeTab === "report" ? (
            <HabitReportView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              onInspectReceipts={setReceipts}
              setups={activeSetups}
            />
          ) : activeTab === "import" ? (
            <ImportView
              persona={activePersona}
              learnMode={learnMode}
              onCommitFills={handleCommitFills}
              onNavigate={navigate}
            />
          ) : (
            <BacktestView
              key={activePersona.meta.id}
              persona={activePersona}
              palette={palette}
              learnMode={learnMode}
              baseline={backtestBaselines[activePersona.meta.id] ?? null}
              onBaselineChange={(next) =>
                setBacktestBaselines((prev) => ({
                  ...prev,
                  [activePersona.meta.id]: next,
                }))
              }
              draft={toolDraftsByPersona[activePersona.meta.id]?.backtest}
              onDraftChange={(patch) =>
                patchToolDraft(activePersona.meta.id, {
                  backtest: {
                    ...(toolDraftsByPersona[activePersona.meta.id]?.backtest ?? {}),
                    ...patch,
                  },
                })
              }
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
