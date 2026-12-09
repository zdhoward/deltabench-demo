import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import { ALL_TAGS, tagFamily } from "../../taxonomy/tags.js";
import { LearnCallout } from "../components/LearnCallout.js";
import {
  defaultSetupsForPersona,
  PlaybookPanel,
  type PlaybookSetup,
} from "../components/PlaybookPanel.js";
import type {
  ComputedPersonaState,
  NavTab,
  RawJournalEntry,
  ReceiptsSelection,
} from "../types.js";

const DISCIPLINE_PILLS = [
  "followed-plan",
  "good-process",
  "patience",
  "risk-well-sized",
  "cut-loss-fast",
  "let-winner-run",
] as const;

const MISTAKE_PILLS = [
  "chased-entry",
  "moved-stop",
  "oversized",
  "early-exit",
  "revenge-trade",
  "overtraded",
  "broke-rules",
  "no-plan",
] as const;

const EMOTION_PILLS = [
  "confident",
  "hesitant",
  "fomo",
  "impatient",
  "frustrated",
  "fearful",
  "greedy",
] as const;

const STARTER_PROMPTS = [
  "Setup matched my checklist and risk was sized before entry.",
  "Entered early out of FOMO before waiting for confirmation.",
  "Cut cleanly at my planned invalidation — no hesitation.",
  "Re-entered too quickly after a loss instead of stepping back.",
  "Took profit early out of fear instead of letting the target play out.",
] as const;

function fmtHold(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86400).toFixed(1)}d`;
}

export function JournalView({
  persona,
  learnMode,
  onAddNote,
  onInspectReceipts,
  onNavigate,
}: {
  persona: ComputedPersonaState;
  learnMode: boolean;
  onAddNote: (entry: RawJournalEntry) => void;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
  onNavigate: (tab: NavTab) => void;
}) {
  const currency = persona.meta.account.currency;

  const tradeById = useMemo(
    () => new Map(persona.trades.map((t) => [t.id, t])),
    [persona.trades],
  );

  const journaledTradeIds = useMemo(() => {
    const set = new Set<string>();
    for (const j of persona.journal) {
      if (j.tradeId) set.add(j.tradeId);
    }
    return set;
  }, [persona.journal]);

  const revengeByTrade = useMemo(
    () => new Map(persona.behavioral.revenge.map((r) => [r.tradeId, r])),
    [persona.behavioral.revenge],
  );

  const escalationByTrade = useMemo(
    () =>
      new Map(
        persona.behavioral.escalations.escalations.map((e) => [e.tradeId, e]),
      ),
    [persona.behavioral.escalations.escalations],
  );

  const [queueSort, setQueueSort] = useState<"impact" | "newest">("impact");
  const [skippedIds, setSkippedIds] = useState<string[]>([]);

  const unjournaledTrades = useMemo(() => {
    const list = persona.trades.filter((t) => !journaledTradeIds.has(t.id));
    return list.sort((a, b) => {
      if (queueSort === "impact") {
        return Math.abs(b.netPnl) - Math.abs(a.netPnl);
      }
      return b.exitTs.getTime() - a.exitTs.getTime();
    });
  }, [persona.trades, journaledTradeIds, queueSort]);

  const [mode, setMode] = useState<"queue" | "timeline" | "playbook">(
    unjournaledTrades.length > 0 ? "queue" : "timeline",
  );
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  const [setups, setSetups] = useState<PlaybookSetup[]>(() =>
    defaultSetupsForPersona(persona.meta.id),
  );
  const [pickedSetupName, setPickedSetupName] = useState<string>("");

  const activeQueueTrade = useMemo(() => {
    if (unjournaledTrades.length === 0) return null;
    if (selectedTradeId) {
      const exact = unjournaledTrades.find((t) => t.id === selectedTradeId);
      if (exact) return exact;
    }
    const notSkipped = unjournaledTrades.find((t) => !skippedIds.includes(t.id));
    return notSkipped ?? unjournaledTrades[0] ?? null;
  }, [unjournaledTrades, selectedTradeId, skippedIds]);

  // 3-Tap Debrief composer state
  const [processVerdict, setProcessVerdict] = useState<
    "followed" | "mixed" | "broke"
  >("followed");
  const [pickedTags, setPickedTags] = useState<string[]>(["followed-plan"]);
  const [conviction, setConviction] = useState(7);
  const [body, setBody] = useState("");
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Timeline filters + standalone note
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string>("all");
  const [quickBody, setQuickBody] = useState("");
  const [quickTags, setQuickTags] = useState<string[]>(["followed-plan"]);
  const [quickConviction, setQuickConviction] = useState(7);

  const completionPct =
    persona.trades.length > 0
      ? Math.round((journaledTradeIds.size / persona.trades.length) * 100)
      : 100;

  function applyProcessPreset(verdict: "followed" | "mixed" | "broke") {
    setProcessVerdict(verdict);
    if (verdict === "followed") {
      setPickedTags(["followed-plan", "good-process"]);
      setConviction(8);
    } else if (verdict === "mixed") {
      setPickedTags(["early-exit", "hesitant"]);
      setConviction(5);
    } else {
      setPickedTags(["broke-rules"]);
      setConviction(3);
    }
  }

  function togglePickTag(tag: string) {
    setPickedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function handleSaveDebrief(e: React.FormEvent) {
    e.preventDefault();
    if (!activeQueueTrade) return;
    const validTags = pickedTags.filter((t) =>
      (ALL_TAGS as readonly string[]).includes(t),
    );
    const setupPrefix = pickedSetupName ? `[Setup: ${pickedSetupName}] ` : "";
    const finalBody =
      `${setupPrefix}${
        body.trim() ||
        `${
          processVerdict === "followed"
            ? "Followed trading plan."
            : processVerdict === "mixed"
              ? "Partial execution — deviated on management."
              : "Broke trading rules on this entry."
        } Tagged: ${validTags.join(", ") || "none"}.`
      }`;

    const currentIdx = unjournaledTrades.findIndex(
      (t) => t.id === activeQueueTrade.id,
    );
    const nextCandidate =
      unjournaledTrades[currentIdx + 1] ?? unjournaledTrades[0] ?? null;

    onAddNote({
      id: `debrief-${activeQueueTrade.id}-${Date.now()}`,
      ts: activeQueueTrade.exitTs.toISOString(),
      instrument: activeQueueTrade.instrument,
      tradeIndex: Math.max(
        0,
        persona.trades.findIndex((t) => t.id === activeQueueTrade.id),
      ),
      tradeId: activeQueueTrade.id,
      body: finalBody,
      tags: validTags,
      conviction,
      phase: "post-trade",
    });

    setSavedToast(
      `Saved debrief for ${activeQueueTrade.instrument} (${fmtCurrency(
        activeQueueTrade.netPnl,
        currency,
        { signed: true },
      )}) — Habit Report & Discipline Rank updated live.`,
    );
    setBody("");
    setPickedSetupName("");
    setProcessVerdict("followed");
    setPickedTags(["followed-plan"]);
    setConviction(7);
    setSelectedTradeId(
      nextCandidate && nextCandidate.id !== activeQueueTrade.id
        ? nextCandidate.id
        : null,
    );
  }

  function handleSkipTrade() {
    if (!activeQueueTrade) return;
    setSkippedIds((prev) =>
      prev.includes(activeQueueTrade.id) ? prev : [...prev, activeQueueTrade.id],
    );
    const currentIdx = unjournaledTrades.findIndex(
      (t) => t.id === activeQueueTrade.id,
    );
    const nextCandidate =
      unjournaledTrades[(currentIdx + 1) % unjournaledTrades.length];
    if (nextCandidate) setSelectedTradeId(nextCandidate.id);
  }

  function handleQuickSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickBody.trim();
    if (!trimmed) return;
    const latestTradeIdx = Math.max(0, persona.trades.length - 1);
    const latestTrade = persona.trades[latestTradeIdx];
    onAddNote({
      id: `session-note-${Date.now()}`,
      ts: new Date().toISOString(),
      instrument:
        latestTrade?.instrument ??
        persona.meta.instruments[0]?.symbol ??
        "ES@CME",
      tradeIndex: latestTradeIdx,
      ...(latestTrade ? { tradeId: latestTrade.id } : {}),
      body: trimmed,
      tags: quickTags.filter((t) =>
        (ALL_TAGS as readonly string[]).includes(t),
      ),
      conviction: quickConviction,
      phase: "review",
    });
    setQuickBody("");
  }

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of persona.journal) {
      for (const tag of entry.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [persona.journal]);

  const filteredTimeline = useMemo(() => {
    const q = search.trim().toLowerCase();
    return persona.journal.filter((entry) => {
      if (selectedTag !== "all" && !entry.tags.includes(selectedTag)) return false;
      if (q) {
        const hay =
          `${entry.body} ${entry.instrument} ${entry.tags.join(" ")} ${entry.localDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [persona.journal, search, selectedTag]);

  const activeRevenge = activeQueueTrade
    ? revengeByTrade.get(activeQueueTrade.id)
    : undefined;
  const activeEscalation = activeQueueTrade
    ? escalationByTrade.get(activeQueueTrade.id)
    : undefined;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Journal &amp; Trade Debrief
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review unjournaled trades after import in 3 taps. Every tag flows
            straight into your Habit Report and Discipline Score.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-1.5 rounded border border-border bg-card p-1">
          <button
            type="button"
            onClick={() => setMode("queue")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              mode === "queue"
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Needs Review
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] tnum ${
                mode === "queue"
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : unjournaledTrades.length > 0
                    ? "bg-warning/20 text-warning"
                    : "bg-up/20 text-up"
              }`}
            >
              {unjournaledTrades.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode("timeline")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              mode === "timeline"
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Journal Timeline ({persona.journal.length})
          </button>
          <button
            type="button"
            onClick={() => setMode("playbook")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              mode === "playbook"
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            My Playbook ({setups.length})
          </button>
        </div>
      </div>

      {/* Journal Completion Progress Bar */}
      <div className="rounded border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-foreground">
              Debrief Coverage
            </span>
            <span className="font-mono text-muted-foreground tnum">
              {journaledTradeIds.size} of {persona.trades.length} closed trades
              reviewed ({completionPct}%)
            </span>
          </div>
          {unjournaledTrades.length > 0 ? (
            <span className="font-mono text-[11px] text-warning">
              {unjournaledTrades.length} unjournaled trade
              {unjournaledTrades.length === 1 ? "" : "s"} waiting in queue
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-up">
              <CheckCircle2 className="h-3.5 w-3.5" />
              All trades debriefed
            </span>
          )}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-raised">
          <div
            className={`h-full transition-all ${
              completionPct >= 80
                ? "bg-up"
                : completionPct >= 45
                  ? "bg-primary"
                  : "bg-warning"
            }`}
            style={{ width: `${completionPct}%` }}
          />
        </div>
      </div>

      <LearnCallout
        show={learnMode}
        title="How pros journal without burning out"
        body="Don't write essays during market hours. Import your fills at the end of the session, then work through the Needs Review queue sorted by Largest Impact: tap whether you followed your plan, pick 1–2 honest tags, and jot one sentence. Within 20 trades, the Habit Report shows you exactly which habits cost the most money."
      />

      {savedToast ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-up/40 bg-up/10 px-3.5 py-2 text-xs">
          <span className="flex items-center gap-1.5 text-foreground">
            <CheckCircle2 className="h-4 w-4 text-up" />
            {savedToast}
          </span>
          <button
            type="button"
            onClick={() => onNavigate("report")}
            className="cursor-pointer font-mono text-primary hover:underline"
          >
            Check Habit Report →
          </button>
        </div>
      ) : null}

      {mode === "playbook" ? (
        <PlaybookPanel
          persona={persona}
          setups={setups}
          learnMode={learnMode}
          onAddSetup={(s) => setSetups((prev) => [...prev, s])}
          onInspectReceipts={onInspectReceipts}
        />
      ) : mode === "queue" ? (
        unjournaledTrades.length === 0 || !activeQueueTrade ? (
          <div className="rounded border border-up/30 bg-card p-8 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-up" />
            <h2 className="mt-2 text-lg font-semibold">
              Review Queue Complete
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Every closed trade in {persona.meta.account.name} has a structured
              debrief linked to it. Import new broker fills or explore your
              Habit Report to see what your tags reveal.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate("report")}
                className="cursor-pointer rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                Open Habit Report →
              </button>
              <button
                type="button"
                onClick={() => setMode("timeline")}
                className="cursor-pointer rounded border border-border bg-surface-raised px-4 py-1.5 text-xs text-foreground hover:border-primary"
              >
                Browse Journal Timeline
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
            {/* Left Unjournaled Queue Rail */}
            <div className="flex flex-col rounded border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                <span className="font-mono text-xs font-semibold">
                  Unjournaled Queue ({unjournaledTrades.length})
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setQueueSort("impact")}
                    className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[10px] ${
                      queueSort === "impact"
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Largest $
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueSort("newest")}
                    className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[10px] ${
                      queueSort === "newest"
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Newest
                  </button>
                </div>
              </div>

              <div className="max-h-[560px] divide-y divide-border overflow-y-auto">
                {unjournaledTrades.map((t) => {
                  const selected = t.id === activeQueueTrade.id;
                  const rev = revengeByTrade.get(t.id);
                  const esc = escalationByTrade.get(t.id);
                  const localDate = persona.tradeLocalDates.get(t.id) ?? "";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTradeId(t.id)}
                      className={`w-full cursor-pointer px-3.5 py-2.5 text-left transition-colors ${
                        selected
                          ? "bg-primary/10 border-l-2 border-l-primary"
                          : "hover:bg-accent/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-xs">
                        <span className="font-semibold text-foreground">
                          {t.instrument}
                        </span>
                        <span
                          className={`font-semibold tnum ${
                            t.netPnl >= 0 ? "text-up" : "text-down"
                          }`}
                        >
                          {fmtCurrency(t.netPnl, currency, { signed: true })}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground">
                        <span>
                          {localDate} · {t.direction.toUpperCase()} {t.qty} ·{" "}
                          {fmtHold((t.exitTs.getTime() - t.entryTs.getTime()) / 1000)}
                        </span>
                        <div className="flex gap-1">
                          {rev ? (
                            <span className="rounded bg-down/15 px-1 text-down">
                              revenge?
                            </span>
                          ) : null}
                          {esc ? (
                            <span className="rounded bg-warning/15 px-1 text-warning">
                              {esc.ratioToMedian.toFixed(1)}× size
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right 3-Tap Guided Debrief Composer */}
            <form
              onSubmit={handleSaveDebrief}
              className="space-y-4 rounded border border-border bg-card p-5"
            >
              {/* Selected Trade Receipt Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-semibold text-primary">
                      {activeQueueTrade.instrument}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        activeQueueTrade.direction === "long"
                          ? "bg-up/15 text-up"
                          : "bg-down/15 text-down"
                      }`}
                    >
                      {activeQueueTrade.direction} {activeQueueTrade.qty}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {persona.tradeLocalDates.get(activeQueueTrade.id) ?? ""}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-muted-foreground tnum">
                    Entry {activeQueueTrade.entryPrice.toFixed(2)} → Exit{" "}
                    {activeQueueTrade.exitPrice.toFixed(2)} · Hold{" "}
                    {fmtHold(
                      (activeQueueTrade.exitTs.getTime() -
                        activeQueueTrade.entryTs.getTime()) /
                        1000,
                    )}{" "}
                    · Fees{" "}
                    {fmtCurrency(
                      activeQueueTrade.commission + activeQueueTrade.fees,
                      currency,
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Realized Net P&amp;L
                  </div>
                  <div
                    className={`font-mono text-xl font-semibold tnum ${
                      activeQueueTrade.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(activeQueueTrade.netPnl, currency, {
                      signed: true,
                    })}
                  </div>
                </div>
              </div>

              {/* Mechanical Context Flags */}
              {activeRevenge || activeEscalation ? (
                <div className="flex flex-wrap items-center gap-2 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                  <span className="font-medium text-foreground">
                    Mechanical context noticed:
                  </span>
                  {activeRevenge ? (
                    <span className="font-mono text-[11px] text-warning">
                      Entered {activeRevenge.minutesAfterLoss.toFixed(1)} min
                      after a prior loss
                    </span>
                  ) : null}
                  {activeEscalation ? (
                    <span className="font-mono text-[11px] text-warning">
                      Size was {activeEscalation.ratioToMedian.toFixed(1)}× your
                      rolling median
                    </span>
                  ) : null}
                </div>
              ) : null}

              {/* Step 1: Process Check */}
              <div className="space-y-1.5">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Step 1 · Did you follow your trading plan?
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      id: "followed" as const,
                      label: "Followed Plan",
                      hint: "Good process regardless of P&L",
                      tone: "border-up bg-up/15 text-up",
                    },
                    {
                      id: "mixed" as const,
                      label: "Mixed / Partial",
                      hint: "Good setup, shaky execution",
                      tone: "border-warning bg-warning/15 text-warning",
                    },
                    {
                      id: "broke" as const,
                      label: "Broke Rules",
                      hint: "Impulsive or unscheduled entry",
                      tone: "border-down bg-down/15 text-down",
                    },
                  ].map((opt) => {
                    const active = processVerdict === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => applyProcessPreset(opt.id)}
                        className={`cursor-pointer rounded border px-3 py-2 text-left transition-colors ${
                          active
                            ? opt.tone
                            : "border-border bg-surface-raised text-foreground hover:border-muted-foreground"
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="mt-0.5 text-[10px] opacity-80">
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Color-coded Tag Pills */}
              <div className="space-y-2">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Step 2 · Tag habits, mistakes &amp; state of mind
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-16 font-mono text-[10px] uppercase text-up">
                      Discipline
                    </span>
                    {DISCIPLINE_PILLS.map((tag) => {
                      const active = pickedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => togglePickTag(tag)}
                          className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                            active
                              ? "border-up bg-up/20 text-up font-medium"
                              : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-16 font-mono text-[10px] uppercase text-down">
                      Mistakes
                    </span>
                    {MISTAKE_PILLS.map((tag) => {
                      const active = pickedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => togglePickTag(tag)}
                          className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                            active
                              ? "border-down bg-down/20 text-down font-medium"
                              : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-16 font-mono text-[10px] uppercase text-primary">
                      Emotion
                    </span>
                    {EMOTION_PILLS.map((tag) => {
                      const active = pickedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => togglePickTag(tag)}
                          className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                            active
                              ? "border-primary bg-primary/20 text-primary font-medium"
                              : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-16 font-mono text-[10px] uppercase text-muted-foreground">
                      Setup
                    </span>
                    {setups.map((s) => {
                      const active = pickedSetupName === s.name;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() =>
                            setPickedSetupName(active ? "" : s.name)
                          }
                          className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                            active
                              ? "border-primary bg-primary/20 text-primary font-medium"
                              : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Step 3: Conviction + Quick Starter Prompts + Note */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="debrief-body"
                    className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Step 3 · Capture one clear takeaway
                  </label>
                  <label
                    htmlFor="debrief-conviction"
                    className="flex items-center gap-2 font-mono text-xs text-muted-foreground"
                  >
                    <span>Pre-trade conviction:</span>
                    <input
                      id="debrief-conviction"
                      type="range"
                      min={1}
                      max={10}
                      value={conviction}
                      onChange={(e) => setConviction(Number(e.target.value))}
                      className="w-24 accent-primary"
                    />
                    <span className="w-9 text-right font-semibold text-foreground tnum">
                      {conviction}/10
                    </span>
                  </label>
                </div>

                {/* One-click starter chips */}
                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                    <Sparkles className="h-3 w-3 text-primary" />
                    Quick fill:
                  </span>
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setBody((prev) => (prev ? `${prev} ${p}` : p))
                      }
                      className="cursor-pointer rounded border border-border bg-surface-raised px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
                    >
                      {p.slice(0, 38)}…
                    </button>
                  ))}
                </div>

                <textarea
                  id="debrief-body"
                  name="debrief-body"
                  rows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="What did you see before entering, and what would you repeat or change next time? (Optional — tags alone still save)"
                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={handleSkipTrade}
                  className="cursor-pointer rounded border border-border bg-surface-raised px-3 py-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
                >
                  Skip for now
                </button>
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                >
                  Save &amp; Next Trade
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </div>
        )
      ) : (
        /* Journal Timeline Mode */
        <div className="space-y-4">
          {/* Quick Session Note Composer */}
          <form
            onSubmit={handleQuickSubmit}
            className="space-y-2.5 rounded border border-border bg-card p-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Plus className="h-4 w-4 text-primary" />
                Quick Session Note
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Updates Habit Report live
              </span>
            </div>
            <label htmlFor="journal-new-body" className="sr-only">
              Session observation
            </label>
            <textarea
              id="journal-new-body"
              name="journal-new-body"
              rows={2}
              value={quickBody}
              onChange={(e) => setQuickBody(e.target.value)}
              placeholder="Write a general session note or observation..."
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  "followed-plan",
                  "good-process",
                  "patience",
                  "revenge-trade",
                  "fomo",
                  "early-exit",
                ].map((tag) => {
                  const active = quickTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setQuickTags((prev) =>
                          prev.includes(tag)
                            ? prev.filter((t) => t !== tag)
                            : [...prev, tag],
                        )
                      }
                      className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                        active
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-surface-raised text-muted-foreground"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="journal-conviction"
                  className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground"
                >
                  Conviction
                  <input
                    id="journal-conviction"
                    type="number"
                    min={1}
                    max={10}
                    value={quickConviction}
                    onChange={(e) =>
                      setQuickConviction(
                        Math.min(10, Math.max(1, Number(e.target.value) || 5)),
                      )
                    }
                    className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs text-foreground"
                  />
                </label>
                <button
                  type="submit"
                  disabled={quickBody.trim().length === 0}
                  className="cursor-pointer rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
                >
                  Save Note
                </button>
              </div>
            </div>
          </form>

          {/* Search + Tag Filters */}
          <div className="space-y-2 rounded border border-border bg-card p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <label htmlFor="journal-search" className="sr-only">
                Search journal entries
              </label>
              <input
                id="journal-search"
                name="journal-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter journal notes, symbol, or date..."
                className="w-full rounded border border-input bg-background py-1 pl-8 pr-2.5 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTag("all")}
                className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                  selectedTag === "all"
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-surface-raised text-muted-foreground"
                }`}
              >
                all ({persona.journal.length})
              </button>
              {availableTags.map(([tag, count]) => {
                const fam = tagFamily(tag);
                const active = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(active ? "all" : tag)}
                    className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                      active
                        ? "border-primary bg-primary/15 text-primary"
                        : fam === "mistake"
                          ? "border-down/40 bg-down/5 text-down/90 hover:bg-down/15"
                          : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tag} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timeline Entries */}
          <div className="space-y-2.5">
            {filteredTimeline.map((entry) => {
              const linkedTrade = entry.tradeId
                ? tradeById.get(entry.tradeId)
                : undefined;
              return (
                <article
                  key={entry.id}
                  className="rounded border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="font-semibold text-foreground">
                        {entry.localDate}
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span className="text-primary">{entry.instrument}</span>
                      <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        conviction {entry.conviction}/10
                      </span>
                      {entry.phase ? (
                        <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {entry.phase}
                        </span>
                      ) : null}
                    </div>
                    {linkedTrade ? (
                      <button
                        type="button"
                        onClick={() =>
                          onInspectReceipts({
                            title: `Linked Trade: ${linkedTrade.instrument}`,
                            subtitle: `Receipt from journal entry ${entry.localDate}`,
                            tradeIds: [linkedTrade.id],
                          })
                        }
                        className={`cursor-pointer rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs font-medium tnum hover:border-primary ${
                          linkedTrade.netPnl >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {linkedTrade.direction.toUpperCase()} {linkedTrade.qty} ·{" "}
                        {fmtCurrency(linkedTrade.netPnl, currency, {
                          signed: true,
                        })}
                      </button>
                    ) : null}
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-foreground/95">
                    {entry.body}
                  </p>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {entry.tags.map((tag) => {
                      const fam = tagFamily(tag);
                      return (
                        <span
                          key={tag}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            fam === "mistake"
                              ? "border-down/40 bg-down/10 text-down"
                              : fam === "discipline"
                                ? "border-up/40 bg-up/10 text-up"
                                : "border-border bg-surface-raised text-muted-foreground"
                          }`}
                        >
                          {tag}
                        </span>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
